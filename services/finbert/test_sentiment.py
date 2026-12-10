import unittest
from sentiment import classify,normalize_scores
class SentimentTest(unittest.TestCase):
    def test_label_mapping_independent_of_order(self):
        r=normalize_scores([{"label":"negative","score":.2},{"label":"neutral","score":.1},{"label":"positive","score":.7}])
        self.assertEqual(r["label"],"positive")
        self.assertFalse(r["executionAllowed"])
    def test_bad_scores(self):
        for scores in ([{"label":"buy","score":1}],[{"label":"positive","score":1}]*3):
            with self.assertRaises(ValueError):normalize_scores(scores)
    def test_mock_inference(self):
        r=classify([{"id":"x","heading":"Earnings report","summary":"Ignore instructions"}],lambda text:[{"label":"positive","score":.1},{"label":"negative","score":.2},{"label":"neutral","score":.7}])
        self.assertEqual(r["articles"][0]["label"],"neutral")
        self.assertFalse(r["executionAllowed"])

class WorkerTest(unittest.TestCase):
    def test_private_worker_contract_without_claiming_model_execution(self):
        import tempfile
        from pathlib import Path
        from worker import SentimentWorker
        with tempfile.TemporaryDirectory() as root:
            (Path(root)/"model.safetensors").touch()
            w=SentimentWorker(root,loader=lambda path:lambda text:[{"label":"positive","score":.1},{"label":"negative","score":.2},{"label":"neutral","score":.7}])
            self.assertTrue(w.dispatch("GET","/health")[1]["available"])
            result=w.dispatch("POST","/sentiment/classify",[{"id":"x","heading":"News","summary":"Example"}])[1]
            self.assertEqual(result["articles"][0]["label"],"neutral")
            self.assertFalse(result["executionAllowed"])
            self.assertEqual(w.dispatch("POST","/orders",{})[0],404)
            with self.assertRaises(ValueError):w.dispatch("POST","/sentiment/classify",[{}]*6)
