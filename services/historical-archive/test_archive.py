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
        sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"ml-engine"))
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

class ArchiveRangeRouteTest(unittest.TestCase):
    def worker(self,root):
        import sys
        from pathlib import Path
        sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"research-worker"))
        sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"ml-engine"))
        from worker import ResearchWorker
        return ResearchWorker(root)
    def request(self,**over):
        return {"provider":"upstox","instrument":KEY,"interval":"1m","first":"2026-12-09","last":"2026-12-09",**over}
    def test_candle_range_route(self):
        with tempfile.TemporaryDirectory() as root:
            worker=self.worker(root)
            self.assertEqual(worker.dispatch("POST","/archive/import",batch())[0],200)
            code,out=worker.dispatch("POST","/archive/candles",self.request())
            self.assertEqual(code,200)
            self.assertEqual([c["close"] for c in out["candles"]],[100,110])
            self.assertEqual((out["count"],out["provenance"],out["executionAllowed"]),(2,"OWNER_IMPORTED_UNVERIFIED",False))
            self.assertEqual(set(out["candles"][0]),{"timestamp","open","high","low","close","volume"})
            empty=worker.dispatch("POST","/archive/candles",self.request(first="2026-12-10",last="2026-12-10"))[1]
            self.assertEqual((empty["count"],empty["candles"]),(0,[]))
            for bad in ({"provider":"upstox"},self.request(extra=1),self.request(instrument="NSE_EQ|bad"),self.request(first="2026-12-11",last="2026-12-09"),self.request(first="2026-13-01"),self.request(interval="15m")):
                with self.assertRaises(ValueError):
                    worker.dispatch("POST","/archive/candles",bad)
            self.assertEqual(worker.dispatch("GET","/archive/candles")[0],404)
    def test_range_over_the_cap_is_refused_and_is_exact_at_the_cap(self):
        import worker as w
        with tempfile.TemporaryDirectory() as root:
            worker=self.worker(root)
            old,w.MAX_RANGE_ROWS=w.MAX_RANGE_ROWS,2
            try:
                worker.dispatch("POST","/archive/import",batch((100,110)))
                self.assertEqual(worker.dispatch("POST","/archive/candles",self.request())[1]["count"],2)
                worker.dispatch("POST","/archive/import",batch((100,110,120),0))
                with self.assertRaisesRegex(ValueError,"more than 2 candles"):
                    worker.dispatch("POST","/archive/candles",self.request())
            finally:
                w.MAX_RANGE_ROWS=old

class TrainingWorkerTest(unittest.TestCase):
    def test_actual_training_job_persists_and_idempotent_replay(self):
        import sys,random,time,uuid
        root=Path(__file__).resolve().parents[1]
        sys.path.insert(0,str(root/"research-worker"))
        sys.path.insert(0,str(root/"ml-engine"))
        from worker import ResearchWorker
        with tempfile.TemporaryDirectory() as folder:
            worker=ResearchWorker(folder)
            rng=random.Random(42);p=10000;rows=[]
            for i in range(900):
                o=p;p=max(1000,p+rng.randint(-150,150))
                rows.append({"timestamp":START+i*60000,"open":o,"high":max(o,p)+5,"low":min(o,p)-5,"close":p,"volume":rng.randint(100,500)})
            for i in range(0,len(rows),150):
                data={**batch(),"candles":rows[i:i+150],"to":"2026-12-10"}
                self.assertEqual(worker.dispatch("POST","/archive/import",data)[0],200)
            request={"id":str(uuid.uuid4()),"series":{"provider":"upstox","instrument":KEY,"interval":"1m","from":"2026-12-09","to":"2026-12-10"},"costBps":10}
            job=worker.dispatch("POST","/ml/train",request)[1]
            self.assertEqual(job["state"],"RUNNING")
            self.assertEqual(worker.dispatch("POST","/ml/train",request)[1]["id"],job["id"])
            deadline=time.monotonic()+45
            while worker.training.running and time.monotonic()<deadline:time.sleep(.05)
            self.assertIsNone(worker.training.running)
            saved=worker.dispatch("GET","/ml/status")[1]["jobs"][0]
            self.assertEqual(saved["state"],"SUCCEEDED",saved)
            self.assertFalse(saved["report"]["eligibleForLive"])
            self.assertEqual(ResearchWorker(folder).dispatch("GET","/ml/status")[1]["jobs"][0]["runId"],saved["runId"])
            policy={"provider":"upstox","instrument":KEY,"interval":"1m","windowRows":900,"minNewRows":100,"costBps":10}
            self.assertEqual(worker.dispatch("POST","/ml/candidate",policy)[1]["state"],"WAIT_NEW_DATA")
            newer=[]
            for i in range(900,1000):
                o=p;p=max(1000,p+rng.randint(-150,150))
                newer.append({"timestamp":START+i*60000,"open":o,"high":max(o,p)+5,"low":min(o,p)-5,"close":p,"volume":rng.randint(100,500)})
            self.assertEqual(worker.dispatch("POST","/archive/import",{**batch(),"candles":newer,"to":"2026-12-10"})[0],200)
            candidate=worker.dispatch("POST","/ml/candidate",policy)[1]
            self.assertEqual(candidate["state"],"STARTED")
            self.assertEqual(candidate["newRows"],100)
            deadline=time.monotonic()+45
            while worker.training.running and time.monotonic()<deadline:time.sleep(.05)
            self.assertIsNone(worker.training.running)
            trained=worker.training.read(candidate["jobId"])
            self.assertEqual(trained["state"],"SUCCEEDED",trained)
            self.assertEqual(trained["source"],"SCHEDULED_CANDIDATE")
            self.assertFalse(trained["report"]["eligibleForLive"])
            self.assertFalse((worker.training.runs/"active-research.json").exists())
            self.assertEqual(worker.dispatch("POST","/ml/candidate",policy)[1]["state"],"WAIT_NEW_DATA")
            with self.assertRaises(ValueError):worker.dispatch("GET","/ml/export")
            import hashlib,json as _json
            from unittest import mock
            model_bytes=(worker.training.runs/saved["runId"]/"model.txt").read_bytes()
            pointer={"id":saved["runId"],"modelSha256":hashlib.sha256(model_bytes).hexdigest(),"reviewedAt":"2026-12-12T00:00:00+00:00"}
            (worker.training.runs/"active-research.json").write_text(_json.dumps(pointer))
            with mock.patch("training.active",return_value=pointer):
                exported=worker.dispatch("GET","/ml/export")[1]
                self.assertEqual(exported["modelText"].encode("utf8"),model_bytes)
                self.assertEqual(exported["series"],{"provider":"upstox","instrument":KEY,"interval":"1m"})
                self.assertFalse(exported["executionAllowed"]);self.assertFalse(exported["eligibleForLive"])
                self.assertLess(len(_json.dumps(exported)),2*1024*1024)
            with mock.patch("training.active",return_value={**pointer,"modelSha256":"0"*64}):
                with self.assertRaises(ValueError):worker.dispatch("GET","/ml/export")
            with self.assertRaises(ValueError):worker.dispatch("POST","/ml/train",{**request,"costBps":20})
            with self.assertRaises(ValueError):worker.dispatch("POST","/ml/promote",{"jobId":job["id"],"minTestRows":100,"maxBrier":.2,"confirmation":"LIVE"})

class ResearchRecoveryTest(unittest.TestCase):
    def test_backup_real_database_restore_and_no_active_approval(self):
        import sys,io
        root=Path(__file__).resolve().parents[1]
        sys.path.insert(0,str(root/"research-worker"))
        sys.path.insert(0,str(root/"ml-engine"))
        import recovery
        with tempfile.TemporaryDirectory() as folder,tempfile.TemporaryDirectory() as dest:
            p=Path(folder)
            store=Archive(p/"archive.duckdb");store.import_batch(batch());store.close()
            (p/"models").mkdir();(p/"models"/"active-research.json").write_text("{}")
            stream=io.BytesIO();recovery.export(p,stream);stream.seek(0)
            recovery.restore(stream,dest)
            self.assertFalse((Path(dest)/"models"/"active-research.json").exists())
            db=Archive(Path(dest)/"archive.duckdb")
            try:self.assertEqual(db.inventory()[0]["rows"],2)
            finally:db.close()
            stream.seek(0)
            with self.assertRaises(ValueError):recovery.restore(stream,dest)
    def test_unexpected_manifest_path_is_rejected(self):
        import sys,io,tarfile
        root=Path(__file__).resolve().parents[1]
        sys.path.insert(0,str(root/"research-worker"))
        import recovery
        stream=io.BytesIO()
        raw=json.dumps({"format":"quantflow-research-v1","files":[{"path":"../escape","size":1,"sha256":"a"*64}]}).encode()
        with tarfile.open(fileobj=stream,mode="w") as tar:
            m=tarfile.TarInfo("manifest.json");m.size=len(raw);tar.addfile(m,io.BytesIO(raw))
        stream.seek(0)
        with tempfile.TemporaryDirectory() as dest:
            with self.assertRaises(ValueError):recovery.restore(stream,dest)
