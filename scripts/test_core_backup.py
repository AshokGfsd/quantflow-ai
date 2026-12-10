import io
import tarfile
import tempfile
import unittest
from pathlib import Path
from core_backup import unpack,validate_config

def config(**extra):
    values={"QF_ORIGIN":"http://127.0.0.1:4000","QF_AI_ORIGIN":"","QF_PASSWORD_HASH":"a"*32+":"+"b"*128,"QF_CORE_PORT":"4000",**{key:"c"*64 for key in ("QF_DB_ROOT_PASSWORD","QF_DB_PASSWORD","QF_DB_RUNTIME_PASSWORD","QF_REDIS_PASSWORD","QF_AI_ENCRYPTION_KEY","QF_BROKER_ENCRYPTION_KEY")},**extra}
    return "".join(f"{k}={v}\n" for k,v in values.items()).encode()

class CoreBackupValidationTest(unittest.TestCase):
    def fixture(self,root,transform=None):
        data={"config.env":config(),"ca.pem":b"ca","server-cert.pem":b"cert","server-key.pem":b"key","database.sql":b"SELECT 1;"}
        entries=[]
        for name,raw in data.items():
            member=tarfile.TarInfo(name);member.size=len(raw);entries.append((member,raw))
        if transform:entries=transform(entries)
        archive=root/"backup.tar"
        with tarfile.open(archive,"w") as t:
            for m,raw in entries:t.addfile(m,io.BytesIO(raw) if m.isfile() else None)
        output=root/"payload";output.mkdir()
        return archive,output
    def test_valid_regular_members(self):
        with tempfile.TemporaryDirectory() as d:
            a,o=self.fixture(Path(d));unpack(a,o)
            self.assertEqual((o/"database.sql").read_bytes(),b"SELECT 1;")
            self.assertEqual((o/"server-key.pem").stat().st_mode&0o777,0o600)
            with self.assertRaises(ValueError):unpack(a,o)
    def test_duplicate_extra_symlink_and_oversized(self):
        def link(entries):
            m=tarfile.TarInfo("ca.pem");m.type=tarfile.SYMTYPE;m.linkname="/etc/passwd"
            return [(m,b"") if e[0].name=="ca.pem" else e for e in entries]
        def big(entries):
            m=tarfile.TarInfo("config.env");m.size=17000
            return [(m,b"x"*17000) if e[0].name=="config.env" else e for e in entries]
        def traversal(entries):
            m=tarfile.TarInfo("../escape");m.size=1;return entries+[(m,b"x")]
        for transform in [lambda e:e+[e[0]],lambda e:e[:-1],link,big,traversal]:
            with tempfile.TemporaryDirectory() as d:
                a,o=self.fixture(Path(d),transform)
                with self.assertRaises(ValueError):unpack(a,o)
                self.assertFalse((Path(d)/"escape").exists())
    def test_configuration_boundaries(self):
        self.assertEqual(validate_config(config(QF_TOTP_SECRET="",QF_TELEGRAM_TOKEN="",QF_TELEGRAM_CHAT_ID=""))["QF_CORE_PORT"],"4000")
        for x in [config(QF_ORIGIN="https://example.test:99999"),config(QF_ORIGIN="https://example.test/path"),config(QF_DB_PASSWORD="$(id)"),config(QF_TELEGRAM_TOKEN="12345:"+"a"*30),config()+b"QF_CORE_PORT=1234\n"]:
            with self.assertRaises(ValueError):validate_config(x)
