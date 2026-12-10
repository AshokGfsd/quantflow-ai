"""Strict encrypted AI pairing backup payload validation; no extraction by tar."""
import argparse
import os
import re
import sqlite3
import tarfile
from pathlib import Path

MAX_DB=16*1024*1024
MAX_TAR=MAX_DB+128*1024

def validate_config(raw):
    if len(raw)>16384:raise ValueError("Oversized config")
    result={}
    for line in raw.decode("ascii").splitlines():
        k,sep,v=line.partition("=")
        if not sep or k in result or k not in {"QF_AI_MODELS","QF_AI_PORT"}:raise ValueError("Unexpected AI configuration")
        result[k]=v
    tags=result.get("QF_AI_MODELS","").split(",")
    port=result.get("QF_AI_PORT","")
    if not 1<=len(tags)<=32 or len(set(tags))!=len(tags) or any(not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_./:-]{0,127}",t) for t in tags):raise ValueError("Invalid model allowlist")
    if not re.fullmatch(r"[0-9]{1,5}",port) or not 1<=int(port)<=65535:raise ValueError("Invalid port")
    return result

def validate_pairing(path,reset=False):
    with sqlite3.connect(path) as db:
        if db.execute("PRAGMA integrity_check").fetchone()!=("ok",):raise ValueError("Pairing database integrity failed")
        tables=db.execute("SELECT name,type FROM sqlite_master WHERE name NOT LIKE 'sqlite_%'").fetchall()
        if set(tables)!={("pairing","table"),("nonces","table")}:raise ValueError("Unexpected pairing schema")
        if [r[1] for r in db.execute("PRAGMA table_info(pairing)")]!=["id","code_hash","expiry","attempts","key"]:raise ValueError("Unexpected pairing columns")
        if [r[1] for r in db.execute("PRAGMA table_info(nonces)")]!=["nonce","expiry"]:raise ValueError("Unexpected nonce columns")
        records=db.execute("SELECT id,key FROM pairing").fetchall()
        if len(records)!=1 or records[0][0]!=1 or records[0][1] is not None and not re.fullmatch(r"[a-f0-9]{64}",records[0][1]):raise ValueError("Invalid pairing record")
        if reset:
            db.execute("UPDATE pairing SET key=NULL,code_hash=NULL,expiry=NULL,attempts=0")
            db.execute("DELETE FROM nonces")
            db.commit()

def validate(archive,output,reset=False):
    archive=Path(archive);output=Path(output)
    if archive.stat().st_size>MAX_TAR:raise ValueError("Oversized backup")
    if not output.is_dir() or any(output.iterdir()):raise ValueError("Require empty private staging directory")
    with tarfile.open(archive,"r:") as tar:
        members=tar.getmembers()
        if len(members)!=2 or {m.name for m in members}!={"config.env","pairing.sqlite"}:raise ValueError("Unexpected archive members")
        for member in members:
            cap=16384 if member.name=="config.env" else MAX_DB
            if not member.isfile() or not 0<member.size<=cap:raise ValueError("Invalid archive member")
            raw=tar.extractfile(member).read(cap+1)
            if len(raw)!=member.size:raise ValueError("Truncated archive member")
            with (output/member.name).open("xb") as f:f.write(raw)
            (output/member.name).chmod(0o600)
    validate_config((output/"config.env").read_bytes())
    validate_pairing(output/"pairing.sqlite",reset=reset)

if __name__=="__main__":
    os.umask(0o077)
    p=argparse.ArgumentParser()
    p.add_argument("archive")
    p.add_argument("output")
    p.add_argument("--reset-pairing",action="store_true")
    args=p.parse_args()
    validate(args.archive,args.output,args.reset_pairing)
