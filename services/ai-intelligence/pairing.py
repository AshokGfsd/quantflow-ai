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
            # Key rotation (a pending next key accepted until Core confirms it) and the pairing audit trail.
            columns={r[1] for r in c.execute("PRAGMA table_info(pairing)")}
            for name in ("next_key TEXT","key_created INTEGER","next_created INTEGER"):
                if name.split()[0] not in columns:
                    c.execute("ALTER TABLE pairing ADD COLUMN "+name)
            c.execute("CREATE TABLE IF NOT EXISTS pairing_events (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, event TEXT NOT NULL, detail TEXT)")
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
    EVENTS=("CODE_ISSUED","PAIRED","PAIR_FAILED","PAIR_LOCKED","REVOKED","ROTATION_STARTED","ROTATED","AUTH_REJECTED")
    def _event(self, c, event, detail=None, throttle=0):
        now=int(self.clock())
        if throttle:
            last=c.execute("SELECT at FROM pairing_events WHERE event=? ORDER BY id DESC LIMIT 1",(event,)).fetchone()
            if last and now-last[0]<throttle:
                return
        c.execute("INSERT INTO pairing_events(at,event,detail) VALUES (?,?,?)",(now,event,detail))
        c.execute("DELETE FROM pairing_events WHERE id <= (SELECT id FROM pairing_events ORDER BY id DESC LIMIT 1 OFFSET 500)")
    def events(self, limit=100):
        with self.tx() as c:
            return [{"at":a,"event":e,"detail":d} for a,e,d in c.execute("SELECT at,event,detail FROM pairing_events ORDER BY id DESC LIMIT ?",(int(limit),))]
    def key_info(self):
        with self.tx() as c:
            key,created,nxt,nxt_created=c.execute("SELECT key,key_created,next_key,next_created FROM pairing WHERE id=1").fetchone()
            return {"paired":bool(key),"keyCreatedAt":created,"rotationPending":bool(nxt),"rotationStartedAt":nxt_created}
    def issue(self, ttl=300):
        if not 30<=ttl<=600:
            raise ValueError("Invalid pairing expiry")
        code=secrets.token_urlsafe(32)
        with self.tx() as c:
            c.execute("UPDATE pairing SET code_hash=?,expiry=?,attempts=0 WHERE id=1",(hashlib.sha256(code.encode()).hexdigest(),int(self.clock())+ttl))
            self._event(c,"CODE_ISSUED","valid for %d s"%ttl)
        return code
    def redeem(self, code):
        now=int(self.clock())
        with self.tx() as c:
            digest, expiry, attempts=c.execute("SELECT code_hash,expiry,attempts FROM pairing WHERE id=1").fetchone()
            if not digest or expiry<now or attempts>=5:
                self._event(c,"PAIR_LOCKED" if digest and attempts>=5 else "PAIR_FAILED","no valid code",throttle=60)
                return None
            if not hmac.compare_digest(digest,hashlib.sha256(code.encode()).hexdigest()):
                c.execute("UPDATE pairing SET attempts=attempts+1 WHERE id=1")
                self._event(c,"PAIR_FAILED","wrong code, attempt %d of 5"%(attempts+1))
                return None
            key=secrets.token_hex(32)
            c.execute("UPDATE pairing SET key=?,key_created=?,next_key=NULL,next_created=NULL,code_hash=NULL,expiry=NULL,attempts=0 WHERE id=1",(key,now))
            self._event(c,"PAIRED")
            c.execute("DELETE FROM nonces")
            return key
    def revoke(self):
        with self.tx() as c:
            c.execute("UPDATE pairing SET key=NULL,key_created=NULL,next_key=NULL,next_created=NULL,code_hash=NULL,expiry=NULL,attempts=0 WHERE id=1")
            c.execute("DELETE FROM nonces")
            self._event(c,"REVOKED")
    # Rotation, step 1: a new key, accepted alongside the current one until Core confirms it.
    def rotate_start(self):
        with self.tx() as c:
            if not c.execute("SELECT key FROM pairing WHERE id=1").fetchone()[0]:
                return None
            key=secrets.token_hex(32)
            c.execute("UPDATE pairing SET next_key=?,next_created=? WHERE id=1",(key,int(self.clock())))
            self._event(c,"ROTATION_STARTED")
            return key
    # Step 2, signed with the new key: the new key replaces the old one, which stops working.
    def rotate_confirm(self):
        with self.tx() as c:
            nxt=c.execute("SELECT next_key FROM pairing WHERE id=1").fetchone()[0]
            if not nxt:
                return False
            c.execute("UPDATE pairing SET key=next_key,key_created=?,next_key=NULL,next_created=NULL WHERE id=1",(int(self.clock()),))
            self._event(c,"ROTATED")
            return True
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
    # 200: signed with the current key; 201: signed with the pending rotation key.
    def verify(self, canonical, signature, nonce, expiry, now):
        with self.tx() as c:
            key,nxt=c.execute("SELECT key,next_key FROM pairing WHERE id=1").fetchone()
            sign=lambda k: hmac.new(k.encode(),canonical,hashlib.sha256).hexdigest()
            slot=200 if key and hmac.compare_digest(sign(key),signature) else 201 if nxt and hmac.compare_digest(sign(nxt),signature) else 0
            if not slot:
                self._event(c,"AUTH_REJECTED","bad signature",throttle=60)
                return 401
            c.execute("DELETE FROM nonces WHERE expiry<?",(now,))
            if c.execute("SELECT 1 FROM nonces WHERE nonce=?",(nonce,)).fetchone():
                return 409
            if c.execute("SELECT COUNT(*) FROM nonces").fetchone()[0]>=4096:
                return 429
            c.execute("INSERT INTO nonces VALUES (?,?)",(nonce,expiry))
            return slot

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
