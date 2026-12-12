"""Local operator-controlled pairing and persistent replay prevention."""
import hashlib
import hmac
import os
import secrets
import sqlite3
import time
from pathlib import Path
from contextlib import contextmanager

class PairingState:
    def __init__(self, path, clock=time.time):
        self.path = Path(path)
        self.clock = clock
        self.path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        if self.path.parent.stat().st_mode & 0o077:
            raise ValueError("Pairing database directory must be private (0700)")
        fd = os.open(self.path, os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600)
        os.close(fd)
        if self.path.stat().st_mode & 0o077:
            raise ValueError("Pairing database must be private (0600)")
        with self.tx() as c:
            c.execute("CREATE TABLE IF NOT EXISTS pairing (id INTEGER PRIMARY KEY CHECK(id=1), code_hash TEXT, expiry INTEGER, attempts INTEGER NOT NULL DEFAULT 0, key TEXT)")
            c.execute("INSERT OR IGNORE INTO pairing(id) VALUES (1)")
            c.execute("CREATE TABLE IF NOT EXISTS nonces (nonce TEXT PRIMARY KEY, expiry INTEGER NOT NULL)")
            c.execute("CREATE TABLE IF NOT EXISTS model_benchmarks (model TEXT PRIMARY KEY, result TEXT NOT NULL)")
            c.execute("CREATE TABLE IF NOT EXISTS model_settings (model TEXT PRIMARY KEY, context_length INTEGER, max_tokens INTEGER, timeout_seconds INTEGER)")
    @contextmanager
    def tx(self):
        c=sqlite3.connect(self.path, timeout=5, isolation_level=None)
        try:
            c.execute("BEGIN IMMEDIATE")
            yield c
            c.commit()
        except BaseException:
            c.rollback()
            raise
        finally:
            c.close()
    def issue(self, ttl=300):
        if not 30<=ttl<=600:
            raise ValueError("Invalid pairing expiry")
        code=secrets.token_urlsafe(32)
        with self.tx() as c:
            c.execute("UPDATE pairing SET code_hash=?,expiry=?,attempts=0 WHERE id=1",(hashlib.sha256(code.encode()).hexdigest(),int(self.clock())+ttl))
        return code
    def redeem(self, code):
        now=int(self.clock())
        with self.tx() as c:
            digest, expiry, attempts=c.execute("SELECT code_hash,expiry,attempts FROM pairing WHERE id=1").fetchone()
            if not digest or expiry<now or attempts>=5:
                return None
            if not hmac.compare_digest(digest,hashlib.sha256(code.encode()).hexdigest()):
                c.execute("UPDATE pairing SET attempts=attempts+1 WHERE id=1")
                return None
            key=secrets.token_hex(32)
            c.execute("UPDATE pairing SET key=?,code_hash=NULL,expiry=NULL,attempts=0 WHERE id=1",(key,))
            c.execute("DELETE FROM nonces")
            return key
    def revoke(self):
        with self.tx() as c:
            c.execute("UPDATE pairing SET key=NULL,code_hash=NULL,expiry=NULL,attempts=0 WHERE id=1")
            c.execute("DELETE FROM nonces")
    def model_settings(self):
        with self.tx() as c:
            return {m:{"contextLength":a,"maxTokens":b,"timeoutSeconds":t} for m,a,b,t in c.execute("SELECT model,context_length,max_tokens,timeout_seconds FROM model_settings")}
    def set_model_settings(self, model, values):
        with self.tx() as c:
            if all(values[k] is None for k in ("contextLength","maxTokens","timeoutSeconds")):
                c.execute("DELETE FROM model_settings WHERE model=?",(model,))
            else:
                c.execute("INSERT INTO model_settings VALUES (?,?,?,?) ON CONFLICT(model) DO UPDATE SET context_length=excluded.context_length,max_tokens=excluded.max_tokens,timeout_seconds=excluded.timeout_seconds",(model,values["contextLength"],values["maxTokens"],values["timeoutSeconds"]))
    def benchmarks(self):
        import json
        with self.tx() as c:
            return {m: json.loads(r) for m, r in c.execute("SELECT model,result FROM model_benchmarks")}
    def save_benchmark(self, model, result):
        import json
        with self.tx() as c:
            c.execute("INSERT INTO model_benchmarks VALUES (?,?) ON CONFLICT(model) DO UPDATE SET result=excluded.result",(model,json.dumps(result)))
    def verify(self, canonical, signature, nonce, expiry, now):
        with self.tx() as c:
            key=c.execute("SELECT key FROM pairing WHERE id=1").fetchone()[0]
            if not key or not hmac.compare_digest(hmac.new(key.encode(),canonical,hashlib.sha256).hexdigest(),signature):
                return 401
            c.execute("DELETE FROM nonces WHERE expiry<?",(now,))
            if c.execute("SELECT 1 FROM nonces WHERE nonce=?",(nonce,)).fetchone():
                return 409
            if c.execute("SELECT COUNT(*) FROM nonces").fetchone()[0]>=4096:
                return 429
            c.execute("INSERT INTO nonces VALUES (?,?)",(nonce,expiry))
            return 200

if __name__ == "__main__":
    import argparse
    parser=argparse.ArgumentParser()
    parser.add_argument("command",choices=["issue","revoke"])
    args=parser.parse_args()
    state=PairingState(os.environ["QF_AI_STATE_FILE"])
    if args.command=="issue":
        print(state.issue())
    else:
        state.revoke()
        print("Pairing revoked")
