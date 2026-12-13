"""Private local historical candle archive. No broker tokens, network or execution."""
import argparse
import hashlib
import json
import os
import re
import tempfile
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import duckdb

FIELDS=("timestamp","open","high","low","close","volume")
MAX_BATCH=20000
MAX_ROWS=2000000
MAX_EXPORT=100000
IST=timezone(timedelta(hours=5,minutes=30))
INTERVALS={"1m","5m","1d"}
SCHEMA="""
CREATE TABLE IF NOT EXISTS candles (
 provider VARCHAR NOT NULL, instrument VARCHAR NOT NULL, bar_interval VARCHAR NOT NULL,
 ts BIGINT NOT NULL, o BIGINT NOT NULL, h BIGINT NOT NULL, l BIGINT NOT NULL,
 c BIGINT NOT NULL, v BIGINT NOT NULL,
 PRIMARY KEY(provider,instrument,bar_interval,ts)
);
CREATE TABLE IF NOT EXISTS import_batches (
 digest VARCHAR PRIMARY KEY, provider VARCHAR NOT NULL, instrument VARCHAR NOT NULL,
 bar_interval VARCHAR NOT NULL, from_day VARCHAR NOT NULL, to_day VARCHAR NOT NULL,
 declared_retrieved_at VARCHAR NOT NULL, rows_received INTEGER NOT NULL, rows_added INTEGER NOT NULL,
 imported_at TIMESTAMPTZ DEFAULT current_timestamp
);
"""

def canonical(value):
    return json.dumps(value,sort_keys=True,separators=(",",":"),ensure_ascii=False,allow_nan=False).encode("utf8")

def digest(value):
    return hashlib.sha256(canonical(value)).hexdigest()

def validate_series(provider,instrument,interval):
    if provider not in ("upstox","zerodha") or interval not in INTERVALS:
        raise ValueError("Unsupported archive series")
    pattern=r"NSE_EQ\|[A-Z0-9]{12}" if provider=="upstox" else r"[1-9][0-9]{0,11}"
    if not isinstance(instrument,str) or not re.fullmatch(pattern,instrument):
        raise ValueError("Unsupported instrument identifier")

def day_range(first,last,max_days):
    if not all(isinstance(x,str) and re.fullmatch(r"\d{4}-\d{2}-\d{2}",x) for x in (first,last)):
        raise ValueError("ISO dates required")
    a,b=date.fromisoformat(first),date.fromisoformat(last)
    if a<date(1970,1,2) or b>=date(9999,12,31) or b<a or (b-a).days>max_days:
        raise ValueError("Invalid date range")
    return int(datetime.combine(a,datetime.min.time(),tzinfo=IST).timestamp()*1000),int(datetime.combine(b+timedelta(days=1),datetime.min.time(),tzinfo=IST).timestamp()*1000)

def validate_batch(batch):
    keys={"provider","instrument","interval","from","to","candles","dataSource","retrievedAt"}
    if not isinstance(batch,dict) or set(batch)!=keys or batch["dataSource"]!="AUTHORIZED_HISTORICAL":
        raise ValueError("Expected exported historical response")
    validate_series(batch["provider"],batch["instrument"],batch["interval"])
    start,end=day_range(batch["from"],batch["to"],30)
    received=batch["retrievedAt"]
    if not isinstance(received,str) or len(received)>40:
        raise ValueError("Invalid declared retrieval timestamp")
    stamp=datetime.fromisoformat(received.replace("Z","+00:00"))
    if stamp.tzinfo is None:
        raise ValueError("Retrieval timestamp requires offset")
    rows=batch["candles"]
    if not isinstance(rows,list) or not 1<=len(rows)<=MAX_BATCH:
        raise ValueError("Need 1–20,000 candles per import")
    previous=-1
    result=[]
    for row in rows:
        if not isinstance(row,dict) or set(row)!=set(FIELDS) or any(type(x) is not int for x in row.values()):
            raise ValueError("Exact integer OHLCV schema required")
        t,o,h,l,c,v=(row[k] for k in FIELDS)
        if not start<=t<end or t<=previous or not 1<=l<=min(o,c)<=max(o,c)<=h<=1000000000 or not 0<=v<=9007199254740991:
            raise ValueError("Invalid chronological OHLCV")
        previous=t
        result.append((batch["provider"],batch["instrument"],batch["interval"],t,o,h,l,c,v))
    return result

class Archive:
    def __init__(self,path):
        self.db=duckdb.connect(str(path),config={"threads":"2","memory_limit":"512MB","autoload_known_extensions":"false","autoinstall_known_extensions":"false"})
        self.db.execute(SCHEMA)
    def close(self):
        self.db.close()
    def import_batch(self,batch):
        rows=validate_batch(batch);key=digest(batch)
        self.db.execute("BEGIN")
        try:
            old=self.db.execute("SELECT rows_received,rows_added FROM import_batches WHERE digest=?",[key]).fetchone()
            if old:
                self.db.execute("COMMIT")
                return {"digest":key,"received":old[0],"added":old[1],"replayed":True,"provenance":"OWNER_IMPORTED_UNVERIFIED"}
            self.db.execute("CREATE TEMP TABLE incoming AS SELECT * FROM candles WHERE false")
            self.db.executemany("INSERT INTO incoming VALUES (?,?,?,?,?,?,?,?,?)",rows)
            join="c.provider=i.provider AND c.instrument=i.instrument AND c.bar_interval=i.bar_interval AND c.ts=i.ts"
            conflicts=self.db.execute("SELECT COUNT(*) FROM incoming i JOIN candles c ON "+join+" WHERE (c.o,c.h,c.l,c.c,c.v) IS DISTINCT FROM (i.o,i.h,i.l,i.c,i.v)").fetchone()[0]
            if conflicts:
                raise ValueError("Conflicting existing candles; no rows overwritten")
            added=self.db.execute("SELECT COUNT(*) FROM incoming i LEFT JOIN candles c ON "+join+" WHERE c.ts IS NULL").fetchone()[0]
            count=self.db.execute("SELECT COUNT(*) FROM candles").fetchone()[0]
            if count+added>MAX_ROWS or self.db.execute("SELECT COUNT(*) FROM import_batches").fetchone()[0]>=10000:
                raise ValueError("Archive quota reached; export and use a new archive")
            self.db.execute("INSERT OR IGNORE INTO candles SELECT * FROM incoming")
            self.db.execute("INSERT INTO import_batches(digest,provider,instrument,bar_interval,from_day,to_day,declared_retrieved_at,rows_received,rows_added) VALUES (?,?,?,?,?,?,?,?,?)",[key,batch["provider"],batch["instrument"],batch["interval"],batch["from"],batch["to"],batch["retrievedAt"],len(rows),added])
            self.db.execute("DROP TABLE incoming")
            self.db.execute("COMMIT")
            return {"digest":key,"received":len(rows),"added":added,"replayed":False,"provenance":"OWNER_IMPORTED_UNVERIFIED"}
        except Exception:
            self.db.execute("ROLLBACK")
            raise
    def latest(self,provider,instrument,interval,limit):
        validate_series(provider,instrument,interval)
        if type(limit) is not int or not 500<=limit<=10000:
            raise ValueError("Invalid candidate window")
        rows=self.db.execute("SELECT ts,o,h,l,c,v FROM candles WHERE provider=? AND instrument=? AND bar_interval=? ORDER BY ts DESC LIMIT ?",[provider,instrument,interval,limit]).fetchall()
        return [dict(zip(FIELDS,r)) for r in reversed(rows)]
    def inventory(self):
        rows=self.db.execute("SELECT provider,instrument,bar_interval,COUNT(*),MIN(ts),MAX(ts) FROM candles GROUP BY ALL ORDER BY provider,instrument,bar_interval").fetchall()
        return [{"provider":p,"instrument":i,"interval":iv,"rows":n,"firstTimestamp":a,"lastTimestamp":b,"provenance":"OWNER_IMPORTED_UNVERIFIED"} for p,i,iv,n,a,b in rows]
    def candles(self,provider,instrument,interval,first,last,limit=MAX_EXPORT):
        validate_series(provider,instrument,interval)
        a,b=day_range(first,last,3660)
        result=self.db.execute("SELECT ts,o,h,l,c,v FROM candles WHERE provider=? AND instrument=? AND bar_interval=? AND ts>=? AND ts<? ORDER BY ts LIMIT ?",[provider,instrument,interval,a,b,limit+1]).fetchall()
        if not result:
            raise ValueError("Empty range")
        if len(result)>limit:
            raise ValueError("Export exceeds %d rows"%limit)
        return [dict(zip(FIELDS,r)) for r in result]
    def export(self,provider,instrument,interval,first,last,output,kind):
        if kind not in ("json","parquet"):
            raise ValueError("Invalid export format")
        output=Path(output).absolute()
        if output.exists() or output.is_symlink() or not output.parent.is_dir():
            raise ValueError("Export destination already exists or directory missing")
        rows=self.candles(provider,instrument,interval,first,last)
        with tempfile.TemporaryDirectory(prefix=".qf-export-",dir=output.parent) as tmp:
            target=Path(tmp)/("data."+kind)
            if kind=="json":
                target.write_bytes(canonical(rows))
            else:
                # Query is static; user-selected paths are local and SQL-escaped.
                self.db.execute('CREATE TEMP TABLE export_rows ("timestamp" BIGINT,"open" BIGINT,"high" BIGINT,"low" BIGINT,"close" BIGINT,"volume" BIGINT)')
                try:
                    self.db.executemany("INSERT INTO export_rows VALUES (?,?,?,?,?,?)",[tuple(r[k] for k in FIELDS) for r in rows])
                    literal="'"+str(target).replace("'","''")+"'"
                    self.db.execute('COPY (SELECT * FROM export_rows ORDER BY "timestamp") TO '+literal+' (FORMAT PARQUET, COMPRESSION ZSTD)')
                finally:
                    self.db.execute("DROP TABLE export_rows")
            target.chmod(0o600)
            file_hash=hashlib.sha256(target.read_bytes()).hexdigest()
            os.link(target,output)
        return {"provider":provider,"instrument":instrument,"interval":interval,"from":first,"to":last,"rows":len(rows),"datasetSha256":digest(rows),"fileSha256":file_hash,"format":kind,"provenance":"OWNER_IMPORTED_UNVERIFIED","executionAllowed":False}

def main():
    os.umask(0o077)
    parser=argparse.ArgumentParser()
    parser.add_argument("--db",required=True)
    sub=parser.add_subparsers(dest="action",required=True)
    p=sub.add_parser("import");p.add_argument("input")
    sub.add_parser("inventory")
    p=sub.add_parser("export");p.add_argument("provider");p.add_argument("instrument");p.add_argument("interval");p.add_argument("first");p.add_argument("last");p.add_argument("output");p.add_argument("--format",choices=("json","parquet"),default="json")
    args=parser.parse_args()
    archive=Archive(args.db)
    try:
        if args.action=="import":
            source=Path(args.input)
            if source.stat().st_size>8*1024*1024:
                raise ValueError("Import exceeds 8 MiB")
            result=archive.import_batch(json.loads(source.read_text(encoding="utf8")))
        elif args.action=="inventory":
            result=archive.inventory()
        else:
            result=archive.export(args.provider,args.instrument,args.interval,args.first,args.last,args.output,args.format)
        print(json.dumps(result,indent=2,allow_nan=False))
    finally:
        archive.close()

if __name__=="__main__":
    main()
