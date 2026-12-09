"""Operator-approved research model pointer. No broker or execution access."""
import argparse
import hashlib
import json
import math
import os
import tempfile
from datetime import datetime,timezone
from pathlib import Path
from research import inspect_run,predict,read_rows

def validate_review(report,min_test_rows,max_brier):
    if type(min_test_rows) is not int or min_test_rows<100 or not math.isfinite(max_brier) or not 0<max_brier<=1:
        raise ValueError("Explicit valid review thresholds required")
    folds=report.get("walkForward",{}).get("folds",[])
    if len(folds)!=3 or sum(f["testRows"] for f in folds)<min_test_rows:
        raise ValueError("Insufficient walk-forward observations")
    for f in folds:
        b=f["lightgbm"]["brier"]
        if not math.isfinite(b) or b>max_brier or b>=f["constant"]["brier"] or b>=f["logistic"]["brier"]:
            raise ValueError("Model did not beat both baselines and threshold in every fold")
    return True

def promote(root,run_id,*,min_test_rows,max_brier,confirmation):
    if confirmation!="APPROVE_RESEARCH_ONLY":
        raise ValueError("Explicit research review required")
    root=Path(root)
    report=inspect_run(root,run_id)
    validate_review(report,min_test_rows,max_brier)
    raw=(root/run_id/"report.json").read_bytes()
    pointer={"id":run_id,"reportSha256":hashlib.sha256(raw).hexdigest(),"modelSha256":report["modelSha256"],"minTestRows":min_test_rows,"maxBrier":max_brier,"scope":"APPROVED_RESEARCH_ONLY","eligibleForLive":False,"reviewedAt":datetime.now(timezone.utc).isoformat()}
    fd,tmp=tempfile.mkstemp(prefix=".active-",dir=root)
    try:
        with os.fdopen(fd,"w") as f:
            json.dump(pointer,f,indent=2,allow_nan=False);f.flush();os.fsync(f.fileno())
        os.replace(tmp,root/"active-research.json")
    finally:
        if os.path.exists(tmp):os.unlink(tmp)
    return pointer

def active(root):
    root=Path(root)
    p=json.loads((root/"active-research.json").read_text())
    if p.get("scope")!="APPROVED_RESEARCH_ONLY" or p.get("eligibleForLive") is not False:
        raise ValueError("Invalid research approval")
    report=inspect_run(root,p["id"])
    if p["modelSha256"]!=report["modelSha256"] or p["reportSha256"]!=hashlib.sha256((root/p["id"]/"report.json").read_bytes()).hexdigest():
        raise ValueError("Approved artifact changed")
    validate_review(report,p["minTestRows"],p["maxBrier"])
    return p

if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--root",default="runtime/ml")
    sub=parser.add_subparsers(dest="command",required=True)
    p=sub.add_parser("promote");p.add_argument("id");p.add_argument("--min-test-rows",type=int,required=True);p.add_argument("--max-brier",type=float,required=True);p.add_argument("--confirm",required=True)
    sub.add_parser("status")
    p=sub.add_parser("predict");p.add_argument("candles")
    sub.add_parser("revoke")
    a=parser.parse_args()
    if a.command=="promote":r=promote(a.root,a.id,min_test_rows=a.min_test_rows,max_brier=a.max_brier,confirmation=a.confirm)
    elif a.command=="status":r=active(a.root)
    elif a.command=="predict":r=predict(a.root,active(a.root)["id"],read_rows(a.candles))
    else:
        (Path(a.root)/"active-research.json").unlink(missing_ok=True)
        r={"revoked":True,"eligibleForLive":False}
    print(json.dumps(r,indent=2,allow_nan=False))
