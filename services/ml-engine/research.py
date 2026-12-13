"""Offline, single-instrument, chronological directional research. Never executes orders."""
import argparse
import hashlib
import json
import math
import os
import tempfile
import uuid
from datetime import datetime, timezone
from pathlib import Path

import lightgbm as lgb
import numpy as np
from calibration import fit_calibration,apply_calibration

FEATURES = ["return_1", "return_5", "return_20", "range_fraction", "close_sma20", "relative_volume", "volatility20"]
MAX_ROWS = 100000

def validate(rows):
    if not isinstance(rows, list) or not 500 <= len(rows) <= MAX_ROWS:
        raise ValueError("Need 500–100000 chronological candles")
    previous = -1
    for row in rows:
        if not isinstance(row, dict) or set(row) != {"timestamp", "open", "high", "low", "close", "volume"}:
            raise ValueError("Invalid OHLCV schema")
        if any(type(v) is not int for v in row.values()):
            raise ValueError("Integer paise, volume and timestamp required")
        t, o, h, lo, c, v = (row[k] for k in ("timestamp","open","high","low","close","volume"))
        if not previous < t <= 253402300799999 or not 0 < lo <= min(o,c) <= max(o,c) <= h <= 1000000000 or not 0 <= v <= 9007199254740991:
            raise ValueError("Invalid chronological candle")
        previous = t

def feature_at(rows, i):
    close = rows[i]["close"]
    window = rows[i-20:i+1]
    prices = np.array([r["close"] for r in window], dtype=np.float64)
    volumes = np.array([r["volume"] for r in window[:-1]], dtype=np.float64)
    returns = prices[1:]/prices[:-1]-1
    avg = float(np.mean(volumes))
    return [float(returns[-1]), close/rows[i-5]["close"]-1, close/rows[i-20]["close"]-1,
            (rows[i]["high"]-rows[i]["low"])/close, close/float(np.mean(prices[1:]))-1,
            rows[i]["volume"]/avg if avg>0 else 0., float(np.std(returns))]

def prepare(rows, cost_bps):
    validate(rows)
    if type(cost_bps) is not int or not 0 <= cost_bps <= 1000:
        raise ValueError("Invalid round-trip cost assumption")
    # Signal after candle i closes, enter next open and exit following open.
    # Label uses only future outcomes; features never contain those outcomes.
    x, y, net = [], [], []
    for i in range(20,len(rows)-2):
        x.append(feature_at(rows,i))
        gross=rows[i+2]["open"]/rows[i+1]["open"]-1
        realized=gross-cost_bps/10000
        net.append(realized)
        y.append(int(realized>0))
    return np.asarray(x),np.asarray(y),np.asarray(net)

def metrics(y,p,net):
    p=np.clip(np.asarray(p,dtype=float),1e-7,1-1e-7)
    selected=p>=.5
    return {"accuracy":float(np.mean((p>=.5)==y)),
            "brier":float(np.mean((p-y)**2)),
            "logLoss":float(-np.mean(y*np.log(p)+(1-y)*np.log(1-p))),
            "signals":int(selected.sum()),
            "meanNetReturnOnSelected":float(np.mean(net[selected])) if selected.any() else None}

def train(rows,cost_bps):
    x,y,net=prepare(rows,cost_bps)
    n=len(y); boundary=int(n*.6); test_boundary=int(n*.8)
    # Purge 2 rows before each split so training labels cannot cross boundaries.
    cal_boundary=int(n*.7)
    tr=slice(0,boundary-2); va=slice(boundary,cal_boundary-2); ca=slice(cal_boundary,test_boundary-2); te=slice(test_boundary,n)
    if any(len(y[s])<30 or len(set(y[s]))<2 for s in (tr,va,ca,te)):
        raise ValueError("Both target classes and at least 30 observations required in each chronological split")
    params={"objective":"binary","metric":"binary_logloss","verbosity":-1,"num_threads":2,
            "seed":42,"deterministic":True,"force_col_wise":True,"num_leaves":15,
            "learning_rate":.05,"min_data_in_leaf":20}
    train_set=lgb.Dataset(x[tr],label=y[tr],feature_name=FEATURES)
    valid_set=lgb.Dataset(x[va],label=y[va],reference=train_set)
    model=lgb.train(params,train_set,num_boost_round=150,valid_sets=[valid_set],
                    callbacks=[lgb.early_stopping(15,verbose=False)])
    pred=model.predict(x[te],num_iteration=model.best_iteration,num_threads=2)
    baseline=np.full(len(y[te]),float(np.mean(y[tr])))
    report={"scope":"OFFLINE_RESEARCH","approved":False,"eligibleForLive":False,"features":FEATURES,
            "roundTripCostBps":cost_bps,"trainRows":len(y[tr]),"validationRows":len(y[va]),"testRows":len(y[te]),
            "trainEndTimestamp":rows[20+boundary-3+2]["timestamp"],
            "testStartTimestamp":rows[20+test_boundary]["timestamp"],
            "bestIteration":model.best_iteration,"lightgbm":metrics(y[te],pred,net[te]),
            "constantProbabilityBaseline":metrics(y[te],baseline,net[te]),
            "limitations":"Uncalibrated probabilities; chronological single holdout; no portfolio simulation, actual fills or deployment approval. Walk-forward folds are separate research evaluations."}
    calibrator=fit_calibration(model.predict(x[ca],num_iteration=model.best_iteration,num_threads=2),y[ca])
    calibrated=apply_calibration(pred,calibrator)
    report["calibration"]={**calibrator,"startTimestamp":rows[20+cal_boundary]["timestamp"],"labelEndTimestamp":rows[20+test_boundary-1]["timestamp"],"validationLabelEndTimestamp":rows[20+cal_boundary-1]["timestamp"],"testMetrics":metrics(y[te],calibrated,net[te]),"scope":"VALIDATION_FIT_UNTOUCHED_TEST_EVALUATION"}
    report["limitations"]="Raw and validation-fitted sigmoid scores are separate research estimates; calibration may worsen untouched test performance. No portfolio simulation, actual fills or deployment approval. Walk-forward folds are separate raw-score evaluations."
    from xgboost_compare import fit_predict,compare
    xgb_pred,xgb_rounds=fit_predict(FEATURES,x[tr],y[tr],x[va],y[va],x[te])
    xgb_metrics=metrics(y[te],xgb_pred,net[te])
    report["xgboost"]={"bestIteration":xgb_rounds,"metrics":xgb_metrics,"scope":"COMPARISON_ONLY"}
    report["holdoutComparison"]=compare(report["lightgbm"],xgb_metrics)
    report["datasetEndTimestamp"]=rows[-1]["timestamp"]
    report["trainingReference"]={"mean":x[tr].mean(axis=0).tolist(),"std":x[tr].std(axis=0).tolist(),"rows":len(y[tr])}
    return model,report

def save_run(rows,cost_bps,root):
    root=Path(root);root.mkdir(mode=0o700,parents=True,exist_ok=True)
    model,report=train(rows,cost_bps)
    from walk_forward import walk_forward
    report['walkForward']=walk_forward(rows,cost_bps)
    from xgboost_compare import summary
    report['modelComparison']=summary(report.pop('holdoutComparison'),report['walkForward']['folds'])
    run_id=str(uuid.uuid4())
    tmp=Path(tempfile.mkdtemp(prefix=".run-",dir=root))
    try:
        path=tmp/"model.txt";model.save_model(str(path),num_iteration=model.best_iteration)
        report.update({"id":run_id,"createdAt":datetime.now(timezone.utc).isoformat(),
                       "datasetSha256":hashlib.sha256(json.dumps(rows,sort_keys=True,separators=(",",":")).encode()).hexdigest(),
                       "modelSha256":hashlib.sha256(path.read_bytes()).hexdigest(),"libraryVersion":lgb.__version__})
        (tmp/"report.json").write_text(json.dumps(report,indent=2,allow_nan=False),encoding="utf8")
        tmp.rename(root/run_id)
    except BaseException:
        import shutil
        shutil.rmtree(tmp,ignore_errors=True)
        raise
    return report

def inspect_run(root,run_id):
    if str(uuid.UUID(run_id))!=run_id:
        raise ValueError("Invalid run ID")
    folder=Path(root)/run_id
    report=json.loads((folder/"report.json").read_text())
    model=folder/"model.txt"
    if model.stat().st_size>32*1024*1024 or hashlib.sha256(model.read_bytes()).hexdigest()!=report["modelSha256"]:
        raise ValueError("Model artifact integrity failed")
    if report.get("features")!=FEATURES or report.get("scope")!="OFFLINE_RESEARCH":
        raise ValueError("Incompatible model")
    return report

def predict(root,run_id,rows):
    validate(rows);report=inspect_run(root,run_id)
    model=lgb.Booster(model_file=str(Path(root)/run_id/"model.txt"))
    if model.feature_name()!=FEATURES:
        raise ValueError("Incompatible model features")
    p=float(model.predict(np.array([feature_at(rows,len(rows)-1)]),num_threads=2)[0])
    if not math.isfinite(p) or not 0<=p<=1:
        raise ValueError("Invalid prediction")
    calibrated=float(apply_calibration([p],report["calibration"])[0]) if "calibration" in report else None
    return {"modelId":report["id"],"timestamp":rows[-1]["timestamp"],"probability":p,"rawProbability":p,"calibratedProbability":calibrated,"scope":"OFFLINE_RESEARCH","executionAllowed":False}

def read_rows(path):
    path=Path(path)
    if path.stat().st_size>32*1024*1024:
        raise ValueError("Dataset too large")
    return json.loads(path.read_text(encoding="utf8"))

if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--root",default="runtime/ml")
    sub=parser.add_subparsers(dest="command",required=True)
    t=sub.add_parser("train");t.add_argument("candles");t.add_argument("--cost-bps",type=int,required=True)
    p=sub.add_parser("predict");p.add_argument("id");p.add_argument("candles")
    i=sub.add_parser("inspect");i.add_argument("id")
    args=parser.parse_args()
    if args.command=="train":result=save_run(read_rows(args.candles),args.cost_bps,args.root)
    elif args.command=="predict":result=predict(args.root,args.id,read_rows(args.candles))
    else:result=inspect_run(args.root,args.id)
    print(json.dumps(result,indent=2,allow_nan=False))
