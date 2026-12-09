import unittest
from test_research import fixture
from walk_forward import walk_forward
from registry import validate_review
class WalkForwardTest(unittest.TestCase):
    def test_temporal_boundaries_and_baselines(self):
        result=walk_forward(fixture(),10)
        self.assertEqual(len(result["folds"]),3)
        last=-1
        for f in result["folds"]:
            self.assertLess(f["validationLabelEndTimestamp"],f["testStartTimestamp"])
            self.assertLess(last,f["testStartTimestamp"])
            last=f["testEndTimestamp"]
            for model in ("lightgbm","constant","logistic"):
                self.assertTrue(0<=f[model]["brier"]<=1)
        self.assertFalse(result["executionAllowed"])
    def test_promotion_gate(self):
        fold={"testRows":100,"lightgbm":{"brier":.2},"constant":{"brier":.25},"logistic":{"brier":.24}}
        report={"walkForward":{"folds":[fold]*3}}
        self.assertTrue(validate_review(report,300,.22))
        with self.assertRaises(ValueError):validate_review(report,301,.22)
        with self.assertRaises(ValueError):validate_review(report,300,.19)
        with self.assertRaises(ValueError):validate_review({"walkForward":{"folds":[{**fold,"logistic":{"brier":.1}}]*3}},300,.22)
