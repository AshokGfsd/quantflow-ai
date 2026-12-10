"""Bounded, durable local research jobs. Explicit operator initiation; never trading."""
import json
import math
import os
import tempfile
import threading
import uuid
from datetime import datetime,timezone
from pathlib import Path
from archive import Archive,validate_series,day_range
from research import save_run,inspect_run,predict
from registry import active,promote
from monitoring import evaluate

SELECTOR={"provider","instrument","interval","from","to"}
MAX_JOBS=30
def stamp():
    return datetime.now(timezone.utc).isoformat()
def valid_id(value):
    if not isinstance(value,str) or str(uuid.UUID(value))!=value:
        raise ValueError("Invalid research job ID")
    return value
def selector(value):
    if not isinstance(value,dict) or set(value)!=SELECTOR:
        raise ValueError("Invalid archived series selection")
    validate_series(value["provider"],value["instrument"],value["interval"])
    day_range(value["from"],value["to"],3660)
    return dict(value)
def atomic(path,value):
    fd,tmp=tempfile.mkstemp(prefix=".job-",dir=path.parent)
    try:
        with os.fdopen(fd,"w") as f:
            json.dump(value,f,allow_nan=False,separators=(",",":"))
            f.flush();os.fsync(f.fileno())
        os.replace(tmp,path)
    finally:
        if os.path.exists(tmp):os.unlink(tmp)

class TrainingJobs:
    def __init__(self,root,archive_path):
        self.root=Path(root);self.archive_path=archive_path
        self.jobs=self.root/"jobs";self.runs=self.root/"models"
        self.jobs.mkdir(mode=0o700,parents=True,exist_ok=True)
        self.runs.mkdir(mode=0o700,parents=True,exist_ok=True)
        self.lock=threading.RLock();self.running=None
        self.monitor_file=self.root/"latest-monitor.json"
        for path in self.jobs.glob("*.json"):
            value=json.loads(path.read_text())
            if value.get("state")=="RUNNING":
                atomic(path,{**value,"state":"INTERRUPTED","finishedAt":stamp(),"error":"Worker restarted; start a new reviewed job."})
    def read(self,job_id):
        return json.loads((self.jobs/(valid_id(job_id)+".json")).read_text())
    def write(self,value):
        atomic(self.jobs/(valid_id(value["id"])+".json"),value)
    def dataset(self,s):
        db=Archive(self.archive_path)
        try:
            rows=db.candles(s["provider"],s["instrument"],s["interval"],s["from"],s["to"])
        finally:db.close()
        if not 500<=len(rows)<=10000:
            raise ValueError("Select 500–10,000 archived candles")
        return rows
    def start(self,body):
        if not isinstance(body,dict) or set(body)!={"id","series","costBps"} or type(body["costBps"]) is not int or not 0<=body["costBps"]<=1000:
            raise ValueError("Invalid training request")
        ident=valid_id(body["id"]);s=selector(body["series"]);cost=body["costBps"]
        with self.lock:
            path=self.jobs/(ident+".json")
            if path.exists():
                old=self.read(ident)
                if old["series"]!=s or old["costBps"]!=cost:
                    raise ValueError("Training ID conflict")
                return old
            if self.running is not None:
                raise ValueError("Research training busy")
            if len(list(self.jobs.glob("*.json")))>=MAX_JOBS:
                raise ValueError("Research job quota reached")
            rows=self.dataset(s)
            job={"id":ident,"series":s,"costBps":cost,"rows":len(rows),"datasetEndTimestamp":rows[-1]["timestamp"],"state":"RUNNING","startedAt":stamp(),"executionAllowed":False}
            self.write(job);self.running=ident
            thread=threading.Thread(target=self._run,args=(job,rows),daemon=True)
            thread.start()
            return job
    def _run(self,job,rows):
        try:
            report=save_run(rows,job["costBps"],self.runs)
            value={**job,"state":"SUCCEEDED","runId":report["id"],"report":report,"finishedAt":stamp()}
        except Exception:
            value={**job,"state":"FAILED","error":"Training failed; verify dataset class coverage, resources and chronological boundaries.","finishedAt":stamp()}
        with self.lock:
            try:self.write(value)
            finally:self.running=None
    def status(self):
        with self.lock:
            jobs=sorted((json.loads(p.read_text()) for p in self.jobs.glob("*.json")),key=lambda j:j["startedAt"],reverse=True)
            active_model=None;review_error=None
            if (self.runs/"active-research.json").exists():
                try:active_model=active(self.runs)
                except Exception:review_error="Approved model integrity or review failed"
            return {"available":True,"busy":self.running is not None,"jobs":jobs,"active":active_model,"reviewError":review_error,"monitoring":json.loads(self.monitor_file.read_text()) if self.monitor_file.exists() else None,"executionAllowed":False}
    def approve(self,body):
        if not isinstance(body,dict) or set(body)!={"jobId","minTestRows","maxBrier","confirmation"} or type(body["maxBrier"]) not in (float,int):
            raise ValueError("Invalid review request")
        with self.lock:
            if self.running is not None:raise ValueError("Research training busy")
            job=self.read(body["jobId"])
            if job["state"]!="SUCCEEDED":raise ValueError("Training not complete")
            pointer=promote(self.runs,job["runId"],min_test_rows=body["minTestRows"],max_brier=body["maxBrier"],confirmation=body["confirmation"])
            return {"active":pointer,"executionAllowed":False}
    def revoke(self,body):
        if body!={}:raise ValueError("Unexpected request fields")
        with self.lock:
            (self.runs/"active-research.json").unlink(missing_ok=True)
            return {"revoked":True,"executionAllowed":False}
    def inference(self,body):
        s=selector(body)
        with self.lock:
            if self.running is not None:raise ValueError("Research training busy")
            pointer=active(self.runs)
            job=next((j for j in self.status()["jobs"] if j.get("runId")==pointer["id"] and j["state"]=="SUCCEEDED"),None)
            if not job or any(s[k]!=job["series"][k] for k in ("provider","instrument","interval")):
                raise ValueError("Approved model is scoped to the original archive series")
            rows=self.dataset(s)
            if rows[-1]["timestamp"]<=job["datasetEndTimestamp"]:
                raise ValueError("Prediction requires newer archived candles than training dataset")
            return {**predict(self.runs,pointer["id"],rows),"series":s,"trainingDatasetEndTimestamp":job["datasetEndTimestamp"],"provenance":"OWNER_IMPORTED_UNVERIFIED","executionAllowed":False}

    def monitor(self,body):
        if not isinstance(body,dict) or set(body)!={"series","maxBrier","maxMeanShift"}:raise ValueError("Invalid monitoring request")
        s=selector(body["series"])
        with self.lock:
            if self.running is not None:raise ValueError("Research training busy")
            pointer=active(self.runs)
            job=next((j for j in self.status()["jobs"] if j.get("runId")==pointer["id"] and j["state"]=="SUCCEEDED"),None)
            if not job or any(s[k]!=job["series"][k] for k in ("provider","instrument","interval")):raise ValueError("Model is scoped to original archive series")
            result=evaluate(self.runs,pointer["id"],self.dataset(s),job["datasetEndTimestamp"],body["maxBrier"],body["maxMeanShift"])
            result.update({"series":s,"evaluatedAt":stamp(),"provenance":"OWNER_IMPORTED_UNVERIFIED"})
            atomic(self.monitor_file,result)
            return result
