"""Private loopback research worker. No public port, broker credentials or order routes."""
import json
import os
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from archive import Archive
from training import TrainingJobs

MAX_BODY=32768
MAX_RANGE_ROWS=5000  # the backtest limit; also keeps the signed response well under 2 MB
def archive_candles(archive,body):
    """Candles for one archived series and an IST date range. Read-only; the range is refused when too long."""
    if not isinstance(body,dict) or set(body)!={"provider","instrument","interval","first","last"}:
        raise ValueError("Invalid archive range request")
    try:
        rows=archive.candles(body["provider"],body["instrument"],body["interval"],body["first"],body["last"],limit=MAX_RANGE_ROWS)
    except ValueError as exc:
        if str(exc)=="Empty range":
            return {"available":True,"provider":body["provider"],"instrument":body["instrument"],"interval":body["interval"],"first":body["first"],"last":body["last"],"count":0,"candles":[],"provenance":"OWNER_IMPORTED_UNVERIFIED","executionAllowed":False}
        if str(exc).startswith("Export exceeds"):
            raise ValueError("Range holds more than %d candles; choose fewer days"%MAX_RANGE_ROWS) from None
        raise
    return {"available":True,"provider":body["provider"],"instrument":body["instrument"],"interval":body["interval"],"first":body["first"],"last":body["last"],"count":len(rows),"candles":rows,"provenance":"OWNER_IMPORTED_UNVERIFIED","executionAllowed":False}

class ResearchWorker:
    def __init__(self,root):
        self.root=Path(root)
        self.root.mkdir(mode=0o700,parents=True,exist_ok=True)
        self.path=self.root/"archive.duckdb"
        self.training=TrainingJobs(self.root,self.path)
    def dispatch(self,method,path,body=None):
        if (method,path)==("GET","/health"):
            return 200,{"available":True,"executionAllowed":False}
        if (method,path)==("GET","/ml/status"):
            return 200,self.training.status()
        if (method,path)==("POST","/ml/candidate"):
            return 200,self.training.candidate(body)
        if (method,path)==("POST","/ml/train"):
            return 200,self.training.start(body)
        if (method,path)==("POST","/ml/promote"):
            return 200,self.training.approve(body)
        if (method,path)==("POST","/ml/revoke"):
            return 200,self.training.revoke(body)
        if (method,path)==("POST","/ml/monitor"):
            return 200,self.training.monitor(body)
        if (method,path)==("GET","/ml/export"):
            return 200,self.training.export()
        if (method,path)==("POST","/ml/predict"):
            return 200,self.training.inference(body)
        if (method,path) not in {("GET","/archive/status"),("POST","/archive/import"),("POST","/archive/candles")}:
            return 404,{"error":"Unknown research route"}
        if self.training.running is not None:
            return 429,{"error":"Research training busy"}
        archive=Archive(self.path)
        try:
            if method=="GET":
                rows=archive.inventory()
                return 200,{"available":True,"seriesCount":len(rows),"rows":sum(r["rows"] for r in rows),"series":rows[:200],"truncated":len(rows)>200,"executionAllowed":False}
            if path=="/archive/candles":
                return 200,archive_candles(archive,body)
            if not isinstance(body,dict) or not isinstance(body.get("candles"),list) or len(body["candles"])>150:
                raise ValueError("Bounded archive batch required")
            result=archive.import_batch(body)
            return 200,{**result,"executionAllowed":False}
        finally:
            archive.close()

def serve(worker,port=8766):
    class Handler(BaseHTTPRequestHandler):
        def setup(self):
            super().setup()
            self.connection.settimeout(12)
        def log_message(self,*args):
            pass
        def respond(self,code,result):
            raw=json.dumps(result,separators=(",",":"),allow_nan=False).encode("utf8")
            self.send_response(code)
            self.send_header("Content-Type","application/json")
            self.send_header("Cache-Control","no-store")
            self.send_header("Content-Length",str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)
        def do_GET(self):
            self.handle_request("GET")
        def do_POST(self):
            self.handle_request("POST")
        def handle_request(self,method):
            try:
                if self.headers.get("Transfer-Encoding") or self.headers.get("Content-Encoding"):
                    return self.respond(400,{"error":"Unsupported request encoding"})
                body=None
                if method=="POST":
                    if self.headers.get_content_type()!="application/json":
                        return self.respond(415,{"error":"Expected JSON"})
                    length=int(self.headers.get("Content-Length","-1"))
                    if not 0<length<=MAX_BODY:
                        return self.respond(413,{"error":"Invalid body size"})
                    raw=self.rfile.read(length)
                    if len(raw)!=length:
                        return self.respond(400,{"error":"Incomplete request"})
                    body=json.loads(raw)
                code,result=worker.dispatch(method,self.path,body)
                return self.respond(code,result)
            except (ValueError,TypeError,KeyError):
                return self.respond(422,{"error":"Invalid research input or conflicting archive data"})
            except Exception:
                return self.respond(503,{"error":"Local research worker unavailable"})
    HTTPServer(("127.0.0.1",port),Handler).serve_forever()

if __name__=="__main__":
    os.umask(0o077)
    serve(ResearchWorker(os.environ.get("QF_RESEARCH_STATE","/research")))
