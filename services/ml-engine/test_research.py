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
            self.assertLess(r["calibration"]["validationLabelEndTimestamp"],r["calibration"]["startTimestamp"])
            self.assertLess(r["calibration"]["labelEndTimestamp"],r["testStartTimestamp"])
            self.assertTrue(0<=r["calibration"]["testMetrics"]["brier"]<=1)
            self.assertEqual(inspect_run(root,r["id"])["id"],r["id"])
            p=predict(root,r["id"],rows);self.assertTrue(0<=p["probability"]<=1);self.assertTrue(0<=p["calibratedProbability"]<=1);self.assertFalse(p["executionAllowed"])
            with (Path(root)/r["id"]/"model.txt").open("a") as f:f.write("tampered")
            with self.assertRaises(ValueError):inspect_run(root,r["id"])

class XGBoostComparisonTest(unittest.TestCase):
    def test_xgboost_compared_on_same_splits_and_never_saved(self):
        rows=fixture()
        with tempfile.TemporaryDirectory() as root:
            r=save_run(rows,10,root)
            m=r["xgboost"]["metrics"];self.assertEqual(r["xgboost"]["scope"],"COMPARISON_ONLY")
            self.assertTrue(0<=m["brier"]<=1 and m["logLoss"]>0)
            c=r["modelComparison"]
            self.assertEqual(c["promotedLibrary"],"lightgbm");self.assertEqual(c["folds"],3)
            self.assertEqual(sum(c["walkForwardLogLossWins"].values()),3)
            self.assertAlmostEqual(c["holdout"]["logLossDifference"],m["logLoss"]-r["lightgbm"]["logLoss"])
            self.assertIn(c["holdout"]["lowerLogLoss"],("lightgbm","xgboost","tie"))
            for fold in r["walkForward"]["folds"]:
                self.assertTrue({"lightgbm","constant","logistic","xgboost"}<=set(fold))
            self.assertEqual(sorted(p.name for p in (Path(root)/r["id"]).iterdir()),["model.txt","report.json"],"only the LightGBM model is saved")
            again=save_run(rows,10,root)
            self.assertEqual(again["xgboost"],r["xgboost"],"XGBoost comparison is deterministic")
    def test_compare_picks_lower_scores_and_ties(self):
        from xgboost_compare import compare,summary
        a={"logLoss":.69,"brier":.25};b={"logLoss":.68,"brier":.25}
        self.assertEqual(compare(a,b)["lowerLogLoss"],"xgboost");self.assertEqual(compare(a,b)["lowerBrier"],"tie")
        self.assertEqual(compare(b,a)["lowerLogLoss"],"lightgbm")
        s=summary(compare(a,b),[{"lightgbm":a,"xgboost":b},{"lightgbm":b,"xgboost":a},{"lightgbm":a,"xgboost":a}])
        self.assertEqual(s["walkForwardLogLossWins"],{"lightgbm":1,"xgboost":1,"tie":1})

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

class MonitoringTests(unittest.TestCase):
    def test_later_data_only_and_reliability(self):
        from monitoring import evaluate,reliability
        rows=fixture()
        with tempfile.TemporaryDirectory() as root:
            report=save_run(rows,10,root)
            end=rows[-1]["timestamp"]
            with self.assertRaisesRegex(ValueError,"strictly after"):evaluate(root,report["id"],rows,end,.3,2)
            later=[{**r,"timestamp":r["timestamp"]+end+60000} for r in rows]
            result=evaluate(root,report["id"],later,end,.3,2)
            self.assertFalse(result["executionAllowed"])
            self.assertEqual(len(result["featureDrift"]),7)
            self.assertEqual(sum(b["rows"] for b in result["calibration"]["bins"]),result["rows"])
            self.assertTrue(0<=result["calibration"]["expectedCalibrationError"]<=1)
            self.assertEqual(reliability(np.array([0,1]),np.array([0.,1.]))["expectedCalibrationError"],0)

class CalibrationTests(unittest.TestCase):
    def test_sigmoid_fit_is_bounded_and_input_checked(self):
        from calibration import fit_calibration,apply_calibration
        p=np.linspace(.01,.99,100);y=np.array([0]*50+[1]*50)
        fit=fit_calibration(p,y);result=apply_calibration(p,fit)
        self.assertTrue(np.all(np.diff(result)>=0));self.assertTrue(np.isfinite(result).all())
        self.assertEqual(fit["rows"],100)
        self.assertLess(float(np.mean((result-y)**2)),float(np.mean((p-y)**2)))
        with self.assertRaises(ValueError):fit_calibration(p,np.zeros(100))
        with self.assertRaises(ValueError):apply_calibration([1.1],fit)

class CrossLanguageFixtureTest(unittest.TestCase):
    def test_committed_core_fixture_matches_this_lightgbm(self):
        """Core's JavaScript evaluator is tested against packages/ml/fixtures; regenerate it if this fails."""
        import json
        from export_fixture import main
        committed=Path(__file__).resolve().parents[2]/"packages"/"ml"/"fixtures"/"expected.json"
        with tempfile.TemporaryDirectory() as folder:
            main(folder)
            fresh=json.loads((Path(folder)/"expected.json").read_text())
        old=json.loads(committed.read_text())
        self.assertEqual(fresh["modelSha256"],old["modelSha256"],"Run: python services/ml-engine/export_fixture.py packages/ml/fixtures")
        for a,b in zip(fresh["cases"],old["cases"]):
            self.assertAlmostEqual(a["raw"],b["raw"],places=12)
