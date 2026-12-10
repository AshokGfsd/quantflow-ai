"""Chronologically separate research monitoring. No automatic model promotion."""
import hashlib
import json
import numpy as np
import lightgbm as lgb
from pathlib import Path
from research import FEATURES,prepare,metrics,inspect_run
from calibration import apply_calibration

def reliability(y,p):
    bins=[]
    for i in range(10):
        mask=(p>=i/10)&((p<(i+1)/10) if i<9 else (p<=1))
        if mask.any():
            bins.append({"lower":i/10,"upper":(i+1)/10,"rows":int(mask.sum()),"meanProbability":float(p[mask].mean()),"observedRate":float(y[mask].mean())})
    ece=sum(b["rows"]*abs(b["meanProbability"]-b["observedRate"]) for b in bins)/len(y)
    return {"expectedCalibrationError":ece,"bins":bins}

def reference_stats(x):
    return {"mean":x.mean(axis=0).tolist(),"std":x.std(axis=0).tolist(),"rows":len(x)}

def drift(reference,x):
    mean=np.asarray(reference["mean"],dtype=float);std=np.asarray(reference["std"],dtype=float)
    if mean.shape!=(len(FEATURES),) or std.shape!=mean.shape or not np.isfinite(mean).all() or not np.isfinite(std).all() or (std<0).any():raise ValueError("Invalid training reference")
    current=x.mean(axis=0);scale=np.maximum(std,1e-8)
    scores=np.abs(current-mean)/scale
    return [{"feature":name,"referenceMean":float(mean[i]),"currentMean":float(current[i]),"standardizedMeanShift":float(scores[i])} for i,name in enumerate(FEATURES)]

def evaluate(root,run_id,rows,training_end,max_brier,max_shift):
    if type(training_end) is not int or rows[0]["timestamp"]<=training_end:raise ValueError("Monitoring data must start strictly after training dataset")
    if type(max_brier) not in (int,float) or not 0<max_brier<=1 or type(max_shift) not in (int,float) or not .1<=max_shift<=100:raise ValueError("Invalid monitoring thresholds")
    report=inspect_run(root,run_id)
    if report.get("datasetEndTimestamp")!=training_end:raise ValueError("Model training boundary unavailable or inconsistent; retrain")
    x,y,net=prepare(rows,report["roundTripCostBps"])
    model=lgb.Booster(model_file=str(Path(root)/run_id/"model.txt"))
    if model.feature_name()!=FEATURES:raise ValueError("Invalid model features")
    p=np.asarray(model.predict(x,num_threads=2),dtype=float)
    if p.shape!=y.shape or not np.isfinite(p).all() or (p<0).any() or (p>1).any():raise ValueError("Invalid model scores")
    scores=metrics(y,p,net)
    calibrated=apply_calibration(p,report["calibration"]) if "calibration" in report else None
    shifts=drift(report["trainingReference"],x)
    reasons=[]
    if scores["brier"]>max_brier:reasons.append("BRIER_THRESHOLD_EXCEEDED")
    if any(v["standardizedMeanShift"]>max_shift for v in shifts):reasons.append("FEATURE_MEAN_SHIFT_EXCEEDED")
    if len(set(y))<2:reasons.append("SINGLE_OUTCOME_CLASS")
    return {"modelId":run_id,"trainingDatasetEndTimestamp":training_end,"evaluationStartTimestamp":rows[0]["timestamp"],"evaluationEndTimestamp":rows[-1]["timestamp"],"datasetSha256":hashlib.sha256(json.dumps(rows,sort_keys=True,separators=(",",":")).encode()).hexdigest(),"rows":len(y),"metrics":scores,"calibration":reliability(y,p),"calibratedMetrics":metrics(y,calibrated,net) if calibrated is not None else None,"calibratedReliability":reliability(y,calibrated) if calibrated is not None else None,"featureDrift":shifts,"thresholds":{"maxBrier":max_brier,"maxMeanShift":max_shift},"state":"REVIEW_REQUIRED" if reasons else "WITHIN_SELECTED_THRESHOLDS","reasons":reasons,"scope":"POST_TRAINING_RESEARCH_MONITORING","executionAllowed":False,"limitations":"Mean shift is a heuristic, not a statistical significance test. Thresholds apply to raw scores. Calibrated metrics use the original frozen validation-fitted mapping if available; no refitting or promotion performed."}
