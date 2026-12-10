import json
import tempfile
import unittest
from pathlib import Path
from datetime import datetime
import duckdb
from archive import Archive

START=int(datetime.fromisoformat("2026-12-09T09:15:00+05:30").timestamp()*1000)
KEY="NSE_EQ|INE002A01018"
def batch(prices=(100,110),offset=0,retrieved="2026-12-09T10:00:00+05:30"):
    return {"provider":"upstox","instrument":KEY,"interval":"1m","from":"2026-12-09","to":"2026-12-09","dataSource":"AUTHORIZED_HISTORICAL","retrievedAt":retrieved,"candles":[{"timestamp":START+(i+offset)*60000,"open":p,"high":p,"low":p,"close":p,"volume":20} for i,p in enumerate(prices)]}
class ArchiveTest(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.path=Path(self.tmp.name)/"archive.duckdb"
        self.store=Archive(self.path)
        self.addCleanup(lambda:self.store.close())
    def test_atomic_dedupe_conflict_and_persistence(self):
        first=batch()
        self.assertEqual(self.store.import_batch(first)["added"],2)
        self.assertTrue(self.store.import_batch(first)["replayed"])
        self.assertEqual(self.store.import_batch(batch((110,120),1))["added"],1)
        with self.assertRaisesRegex(ValueError,"Conflicting"):
            self.store.import_batch(batch((111,120,130),1))
        self.assertEqual(self.store.inventory()[0]["rows"],3)
        self.store.close()
        self.store=Archive(self.path)
        self.assertEqual(self.store.inventory()[0]["rows"],3)
    def test_json_and_real_parquet_export(self):
        self.store.import_batch(batch())
        root=Path(self.tmp.name)
        args=("upstox",KEY,"1m","2026-12-09","2026-12-09")
        js=self.store.export(*args,root/"out.json","json")
        pq=self.store.export(*args,root/"out.parquet","parquet")
        self.assertEqual(js["datasetSha256"],pq["datasetSha256"])
        self.assertEqual(json.loads((root/"out.json").read_text()),batch()["candles"])
        with duckdb.connect() as db:
            self.assertEqual(db.execute('SELECT COUNT(*) FROM read_parquet(?)',[str(root/"out.parquet")]).fetchone()[0],2)
        with self.assertRaises(ValueError): self.store.export(*args,root/"out.json","json")
    def test_rejects_wrong_date_and_invalid_schema(self):
        for item in ({**batch(),"from":"2026-12-10"},{**batch(),"instrument":"../bad"},{**batch(),"candles":[{**batch()["candles"][0],"volume":True}]}):
            with self.assertRaises(ValueError):self.store.import_batch(item)
        self.assertEqual(self.store.inventory(),[])

class WorkerContractTest(unittest.TestCase):
    def test_private_dispatch_import_status_and_unknown_route(self):
        import sys
        from pathlib import Path
        sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"research-worker"))
        from worker import ResearchWorker
        with tempfile.TemporaryDirectory() as root:
            worker=ResearchWorker(root)
            self.assertEqual(worker.dispatch("GET","/archive/status")[1]["rows"],0)
            code,receipt=worker.dispatch("POST","/archive/import",batch())
            self.assertEqual(code,200)
            self.assertEqual(receipt["added"],2)
            self.assertFalse(receipt["executionAllowed"])
            self.assertEqual(worker.dispatch("GET","/archive/status")[1]["rows"],2)
            self.assertEqual(worker.dispatch("POST","/orders",{})[0],404)
