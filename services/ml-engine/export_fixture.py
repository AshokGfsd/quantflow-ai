"""Regenerate the cross-language fixture that checks Core's JavaScript LightGBM evaluator.

python export_fixture.py ../../packages/ml/fixtures
Writes model.txt (a real model trained by research.train) and expected.json (features,
raw and calibrated probabilities computed here with LightGBM and NumPy).
"""
import hashlib
import json
import random
import sys
from pathlib import Path
import numpy as np
from research import train, feature_at, FEATURES
from calibration import apply_calibration


def rows(seed=42, n=900):
    r = random.Random(seed); p = 10000; out = []
    for i in range(n):
        o = p; p = max(1000, p + r.randint(-150, 150))
        out.append({"timestamp": 1000 + i * 60000, "open": o, "high": max(o, p) + 5, "low": min(o, p) - 5, "close": p, "volume": r.randint(100, 500)})
    return out


def main(target):
    target = Path(target); target.mkdir(parents=True, exist_ok=True)
    data = rows()
    model, report = train(data, 10)
    path = target / "model.txt"
    model.save_model(str(path), num_iteration=model.best_iteration)
    text = path.read_bytes()
    tail = data[-80:]
    cases = []
    for i in range(20, len(tail)):
        x = feature_at(tail, i)
        p = float(model.predict(np.array([x]), num_iteration=model.best_iteration)[0])
        cases.append({"index": i, "features": x, "raw": p, "calibrated": float(apply_calibration([p], report["calibration"])[0])})
    (target / "expected.json").write_text(json.dumps({"features": FEATURES, "modelSha256": hashlib.sha256(text).hexdigest(), "calibration": report["calibration"], "candles": tail, "cases": cases}, allow_nan=False))


if __name__ == "__main__":
    main(sys.argv[1])
