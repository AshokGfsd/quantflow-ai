import unittest
import tempfile
import random
from pathlib import Path
import numpy as np
from research import prepare,save_run,inspect_run,predict,feature_at

def fixture():
    r=random.Random(42);p=10000;rows=[]
    for i in range(900):
        o=p;p=max(1000,p+r.randint(-150,150));rows.append({"timestamp":1000+i*60000,"open":o,"high":max(o,p)+5,"low":min(o,p)-5,"close":p,"volume":r.randint(100,500)})
    return rows

class ResearchTest(unittest.TestCase):
    def test_no_future_features(self):
        rows=fixture();a=feature_at(rows,40);rows[41]["close"]+=1000
        self.assertEqual(a,feature_at(rows,40))
    def test_bad_data(self):
        rows=fixture();rows[1]["timestamp"]=rows[0]["timestamp"]
        with self.assertRaises(ValueError):prepare(rows,10)
    def test_round_trip_cost(self):
        rows=fixture();_,y,net=prepare(rows,10);_,y2,net2=prepare(rows,100)
        np.testing.assert_allclose(net-net2,.009);self.assertTrue(np.all(y2<=y))
    def test_actual_model_training_and_integrity(self):
        rows=fixture()
        with tempfile.TemporaryDirectory() as root:
            r=save_run(rows,10,root)
            self.assertFalse(r["approved"]);self.assertFalse(r["eligibleForLive"])
            self.assertLess(r["trainEndTimestamp"],r["testStartTimestamp"])
            self.assertGreater(r["testRows"],100)
            self.assertEqual(inspect_run(root,r["id"])["id"],r["id"])
            p=predict(root,r["id"],rows);self.assertTrue(0<=p["probability"]<=1);self.assertFalse(p["executionAllowed"])
            with (Path(root)/r["id"]/"model.txt").open("a") as f:f.write("tampered")
            with self.assertRaises(ValueError):inspect_run(root,r["id"])

class HistoricalArchiveRegression(unittest.TestCase):
    def test_archive_suite_uses_real_duckdb_and_parquet(self):
        import subprocess
        import sys
        from pathlib import Path
        directory=Path(__file__).resolve().parents[1]/"historical-archive"
        result=subprocess.run([sys.executable,"-m","unittest","-v","test_archive.py"],cwd=directory,capture_output=True,text=True,timeout=60)
        self.assertEqual(result.returncode,0,result.stdout+"\n"+result.stderr)
        self.assertIn("test_actual_training_job_persists_and_idempotent_replay",result.stderr)
        self.assertIn("test_json_and_real_parquet_export",result.stderr)
