"""Validate and copy only expected regular members from a trusted Core backup."""
import argparse
import os
import re
import tarfile
from pathlib import Path

CAPS={"config.env":16384,"ca.pem":65536,"server-cert.pem":65536,"server-key.pem":65536,"database.sql":1024*1024*1024}
MAX_ARCHIVE=sum(CAPS.values())+1024*1024

def validate_config(raw):
    if len(raw)>CAPS["config.env"]:raise ValueError("Oversized configuration")
    keys={"QF_ORIGIN","QF_AI_ORIGIN","QF_PASSWORD_HASH","QF_DB_ROOT_PASSWORD","QF_DB_PASSWORD","QF_DB_RUNTIME_PASSWORD","QF_REDIS_PASSWORD","QF_AI_ENCRYPTION_KEY","QF_BROKER_ENCRYPTION_KEY","QF_CORE_PORT"}
    optional={"QF_TELEGRAM_TOKEN","QF_TELEGRAM_CHAT_ID","QF_TOTP_SECRET"}
    values={}
    for line in raw.decode("ascii").splitlines():
        k,sep,v=line.partition("=")
        if not sep or k not in keys|optional or k in values:raise ValueError("Invalid backup configuration")
        values[k]=v
    if not keys.issubset(values):raise ValueError("Missing backup configuration")
    for k,v in values.items():
        if k in ("QF_ORIGIN","QF_AI_ORIGIN"):
            match=re.fullmatch(r"https://[A-Za-z0-9.-]+(?::([0-9]{1,5}))?",v)
            good=bool(match and (match[1] is None or 1<=int(match[1])<=65535))
            if not (good or k=="QF_ORIGIN" and v=="http://127.0.0.1:4000" or k=="QF_AI_ORIGIN" and not v):raise ValueError("Invalid origin")
        elif k=="QF_TOTP_SECRET":
            if v and not re.fullmatch(r"[A-Z2-7]{32}",v):raise ValueError("Invalid TOTP secret")
        elif k=="QF_TELEGRAM_TOKEN":
            if v and not re.fullmatch(r"[0-9]{5,20}:[A-Za-z0-9_-]{20,100}",v):raise ValueError("Invalid Telegram token")
        elif k=="QF_TELEGRAM_CHAT_ID":
            if v and not re.fullmatch(r"-?[1-9][0-9]{0,19}",v):raise ValueError("Invalid Telegram destination")
        elif k=="QF_PASSWORD_HASH":
            if not re.fullmatch(r"[a-f0-9]{32}:[a-f0-9]{128}",v):raise ValueError("Invalid password hash")
        elif k=="QF_CORE_PORT":
            if not re.fullmatch(r"[0-9]{1,5}",v) or not 1<=int(v)<=65535:raise ValueError("Invalid port")
        elif not re.fullmatch(r"[a-f0-9]{64}",v):raise ValueError("Invalid key")
    if bool(values.get("QF_TELEGRAM_TOKEN"))!=bool(values.get("QF_TELEGRAM_CHAT_ID")):raise ValueError("Incomplete Telegram configuration")
    return values

def unpack(archive,output):
    archive,output=Path(archive),Path(output)
    if archive.stat().st_size>MAX_ARCHIVE:raise ValueError("Oversized backup")
    if not output.is_dir() or any(output.iterdir()):raise ValueError("Require empty private staging directory")
    with tarfile.open(archive,"r:") as tar:
        seen=set()
        for member in tar:
            name=member.name
            if name not in CAPS or name in seen or not member.isfile() or getattr(member,"sparse",None) or not 0<member.size<=CAPS[name]:raise ValueError("Unexpected archive member")
            seen.add(name)
            source=tar.extractfile(member)
            remaining=member.size
            with (output/name).open("xb") as dest:
                while remaining:
                    chunk=source.read(min(1024*1024,remaining))
                    if not chunk:raise ValueError("Truncated archive member")
                    dest.write(chunk);remaining-=len(chunk)
            (output/name).chmod(0o600)
        if seen!=set(CAPS):raise ValueError("Missing backup member")
    validate_config((output/"config.env").read_bytes())

if __name__=="__main__":
    os.umask(0o077)
    p=argparse.ArgumentParser();p.add_argument("archive");p.add_argument("output");a=p.parse_args()
    try:unpack(a.archive,a.output)
    except (ValueError,OSError,tarfile.TarError,UnicodeError):
        p.exit(1,"Invalid core backup payload; restore refused.\n")
