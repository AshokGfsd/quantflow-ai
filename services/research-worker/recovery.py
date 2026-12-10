"""Offline research-volume archive. Explicit recovery only, no approval restoration."""
import argparse
import hashlib
import io
import json
import os
import re
import shutil
import sys
import tarfile
import tempfile
from pathlib import Path

UUID=r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"
MAX_TOTAL=1024*1024*1024
MAX_FILES=100
MAX_MANIFEST=65536

def limit(name):
    if name=="archive.duckdb":return 768*1024*1024
    if name=="latest-monitor.json" or re.fullmatch(r"jobs/"+UUID+r"\.json",name) or re.fullmatch(r"models/"+UUID+r"/report\.json",name):return 1024*1024
    if re.fullmatch(r"models/"+UUID+r"/model\.txt",name):return 32*1024*1024
    raise ValueError("Unexpected research archive path")

def hash_file(path):
    h=hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda:f.read(1024*1024),b""):h.update(chunk)
    return h.hexdigest()

def verify_data(root):
    from research import inspect_run
    import duckdb
    db=root/"archive.duckdb"
    if db.exists():
        c=duckdb.connect(str(db),read_only=True,config={"threads":"1","memory_limit":"256MB","autoload_known_extensions":"false","autoinstall_known_extensions":"false","enable_external_access":"false"})
        try:
            if {r[0] for r in c.execute("SHOW TABLES").fetchall()}!={"candles","import_batches"}:raise ValueError("Unexpected archive schema")
            c.execute("SELECT COUNT(*) FROM candles").fetchone()
            c.execute("SELECT COUNT(*) FROM import_batches").fetchone()
        finally:c.close()
    for directory in (root/"models").glob("*"):
        if directory.is_dir() and not directory.name.startswith('.'):
            inspect_run(root/"models",directory.name)
    for path in (root/"jobs").glob("*.json"):
        job=json.loads(path.read_text())
        if job.get("id")!=path.stem or job.get("executionAllowed") is not False:raise ValueError("Invalid training record")
        if job.get("state")=="SUCCEEDED":
            report=inspect_run(root/"models",job["runId"])
            if report!=job["report"]:raise ValueError("Training report mismatch")

def export(root,stream):
    root=Path(root)
    if not root.is_dir():raise ValueError("Research volume missing")
    # Closing DuckDB checkpoints outstanding committed data while the service is stopped.
    if (root/"archive.duckdb").exists():
        from archive import Archive
        db=Archive(root/"archive.duckdb")
        try:db.db.execute("CHECKPOINT")
        finally:db.close()
    if (root/"archive.duckdb.wal").exists():raise ValueError("Outstanding WAL; resolve before backup")
    files=[]
    for path in sorted(root.rglob("*")):
        if path.is_symlink():raise ValueError("Symlink in research volume")
        if not path.is_file():continue
        name=path.relative_to(root).as_posix()
        if name=="models/active-research.json" or any(part.startswith(".") for part in Path(name).parts):continue
        cap=limit(name);size=path.stat().st_size
        if not 0<size<=cap:raise ValueError("Invalid research file size")
        files.append({"path":name,"size":size,"sha256":hash_file(path)})
    if not files or len(files)>MAX_FILES or sum(f["size"] for f in files)>MAX_TOTAL:raise ValueError("Research backup quota or empty volume")
    verify_data(root)
    raw=json.dumps({"format":"quantflow-research-v1","files":files},separators=(",",":")).encode()
    with tarfile.open(fileobj=stream,mode="w|") as tar:
        header=tarfile.TarInfo("manifest.json");header.size=len(raw);header.mode=0o600
        tar.addfile(header,io.BytesIO(raw))
        for f in files:
            header=tarfile.TarInfo(f["path"]);header.size=f["size"];header.mode=0o600
            with (root/f["path"]).open("rb") as file:tar.addfile(header,file)

def unpack(stream,root):
    root=Path(root)
    with tarfile.open(fileobj=stream,mode="r|") as tar:
        first=tar.next()
        if first is None or first.name!="manifest.json" or not first.isfile() or not 0<first.size<=MAX_MANIFEST:raise ValueError("Invalid manifest")
        manifest=json.load(tar.extractfile(first))
        if not isinstance(manifest,dict) or set(manifest)!={"format","files"} or manifest["format"]!="quantflow-research-v1" or not isinstance(manifest["files"],list) or not 1<=len(manifest["files"])<=MAX_FILES:raise ValueError("Invalid manifest format")
        expected={};total=0
        for f in manifest["files"]:
            if not isinstance(f,dict) or set(f)!={"path","size","sha256"} or not isinstance(f["path"],str) or f["path"] in expected or type(f["size"]) is not int or not 0<f["size"]<=limit(f["path"]) or not isinstance(f["sha256"],str) or not re.fullmatch(r"[0-9a-f]{64}",f["sha256"]):raise ValueError("Invalid manifest entry")
            total+=f["size"];expected[f["path"]]=f
        if total>MAX_TOTAL:raise ValueError("Backup too large")
        seen=set()
        while True:
            member=tar.next()
            if member is None:break
            if member.name not in expected or member.name in seen or not member.isfile() or member.size!=expected[member.name]["size"]:raise ValueError("Unexpected archive entry")
            seen.add(member.name);target=root/member.name
            target.parent.mkdir(mode=0o700,parents=True,exist_ok=True)
            src=tar.extractfile(member);remaining=member.size;h=hashlib.sha256()
            with target.open("xb") as out:
                while remaining:
                    chunk=src.read(min(1024*1024,remaining))
                    if not chunk:raise ValueError("Truncated entry")
                    out.write(chunk);h.update(chunk);remaining-=len(chunk)
            if h.hexdigest()!=expected[member.name]["sha256"]:raise ValueError("Research backup hash mismatch")
        if seen!=set(expected):raise ValueError("Missing research archive entries")
    verify_data(root)

def restore(stream,root):
    root=Path(root)
    if not root.is_dir() or any(root.iterdir()):raise ValueError("Restore requires an empty research volume")
    with tempfile.TemporaryDirectory(prefix=".restore-",dir=root) as stage:
        unpack(stream,stage)
        for path in Path(stage).iterdir():path.rename(root/path.name)

if __name__=="__main__":
    os.umask(0o077)
    parser=argparse.ArgumentParser();parser.add_argument("action",choices=["export","verify","restore"]);parser.add_argument("--root",default="/research");args=parser.parse_args()
    if args.action=="export":export(args.root,sys.stdout.buffer)
    elif args.action=="restore":restore(sys.stdin.buffer,args.root)
    else:
        with tempfile.TemporaryDirectory() as stage:unpack(sys.stdin.buffer,stage)
