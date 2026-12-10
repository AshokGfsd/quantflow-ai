import io
import sqlite3
import tarfile
import tempfile
import unittest
from pathlib import Path
from recovery import validate,validate_config

class RecoveryTests(unittest.TestCase):
    def test_config_strict(self):
        self.assertEqual(validate_config(b"QF_AI_MODELS=qwen:4b\nQF_AI_PORT=8000\n")["QF_AI_PORT"],"8000")
        for value in [b"QF_AI_MODELS=a\nQF_AI_PORT=0\n",b"QF_AI_MODELS=$(id)\nQF_AI_PORT=8000\n",b"QF_AI_MODELS=a\nQF_AI_PORT=8000\nEXTRA=1\n"]:
            with self.assertRaises(ValueError):validate_config(value)
    def fixture(self,root):
        db=root/"source.sqlite"
        with sqlite3.connect(db) as c:
            c.execute("CREATE TABLE pairing(id INTEGER PRIMARY KEY,code_hash TEXT,expiry INTEGER,attempts INTEGER,key TEXT)")
            c.execute("CREATE TABLE nonces(nonce TEXT PRIMARY KEY,expiry INTEGER)")
            c.execute("INSERT INTO pairing VALUES (1,'code',100,1,?)",("a"*64,))
            c.execute("INSERT INTO nonces VALUES ('nonce',100)")
        return {"config.env":b"QF_AI_MODELS=qwen:4b\nQF_AI_PORT=8000\n","pairing.sqlite":db.read_bytes()}
    def archive(self,path,entries):
        with tarfile.open(path,"w") as t:
            for name,raw in entries.items():
                member=tarfile.TarInfo(name);member.size=len(raw);t.addfile(member,io.BytesIO(raw))
    def test_restore_revokes_keys_and_replays(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d);payload=self.fixture(root);archive=root/"backup.tar";self.archive(archive,payload)
            out=root/"restore";out.mkdir()
            validate(archive,out,reset=True)
            with sqlite3.connect(out/"pairing.sqlite") as c:
                self.assertEqual(c.execute("SELECT key,code_hash,expiry,attempts FROM pairing").fetchone(),(None,None,None,0))
                self.assertEqual(c.execute("SELECT COUNT(*) FROM nonces").fetchone()[0],0)
            self.assertEqual((out/"config.env").read_bytes(),payload["config.env"])
    def test_reject_extra_and_symlink(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d);payload=self.fixture(root);out=root/"out";out.mkdir()
            archive=root/"backup.tar";self.archive(archive,{**payload,"../escape":b"x"})
            with self.assertRaises(ValueError):validate(archive,out)
            with tarfile.open(archive,"w") as t:
                member=tarfile.TarInfo("config.env");member.type=tarfile.SYMTYPE;member.linkname="/etc/passwd";t.addfile(member)
                raw=payload["pairing.sqlite"];member=tarfile.TarInfo("pairing.sqlite");member.size=len(raw);t.addfile(member,io.BytesIO(raw))
            with self.assertRaises(ValueError):validate(archive,out)
