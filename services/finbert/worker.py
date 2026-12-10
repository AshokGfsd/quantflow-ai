"""Private FinBERT worker; only trusted local safetensors, no network downloads."""
import json
import os
from pathlib import Path
from http.server import BaseHTTPRequestHandler,HTTPServer
from sentiment import classify,load_classifier

class SentimentWorker:
    def __init__(self,model_dir,loader=load_classifier):
        self.model_dir=Path(model_dir)
        self.loader=loader
        self.classifier=None
    def dispatch(self,method,path,body=None):
        if (method,path)==("GET","/health"):
            return 200,{"available":(self.model_dir/"model.safetensors").is_file(),"loaded":self.classifier is not None,"executionAllowed":False}
        if (method,path)!=("POST","/sentiment/classify"):
            return 404,{"error":"Unknown sentiment route"}
        if not isinstance(body,list) or not 1<=len(body)<=5:
            raise ValueError("Expected 1–5 article records")
        if self.classifier is None:
            self.classifier=self.loader(self.model_dir)
        return 200,classify(body,self.classifier)

def serve(worker):
    class Handler(BaseHTTPRequestHandler):
        def setup(self):
            super().setup()
            self.connection.settimeout(65)
        def log_message(self,*args):pass
        def reply(self,status,result):
            data=json.dumps(result,separators=(",",":"),allow_nan=False).encode("utf8")
            self.send_response(status)
            self.send_header("Content-Type","application/json")
            self.send_header("Cache-Control","no-store")
            self.send_header("Content-Length",str(len(data)))
            self.end_headers()
            self.wfile.write(data)
        def do_GET(self):self.process("GET")
        def do_POST(self):self.process("POST")
        def process(self,method):
            try:
                if self.headers.get("Transfer-Encoding") or self.headers.get("Content-Encoding"):
                    return self.reply(400,{"error":"Invalid encoding"})
                body=None
                if method=="POST":
                    if self.headers.get_content_type()!="application/json":
                        return self.reply(415,{"error":"Expected JSON"})
                    size=int(self.headers.get("Content-Length","-1"))
                    if not 0<size<=32768:return self.reply(413,{"error":"Invalid body size"})
                    raw=self.rfile.read(size)
                    if len(raw)!=size:return self.reply(400,{"error":"Incomplete request"})
                    body=json.loads(raw)
                status,result=worker.dispatch(method,self.path,body)
                return self.reply(status,result)
            except (ValueError,TypeError,KeyError):
                return self.reply(422,{"error":"Invalid sentiment input or model configuration"})
            except Exception:
                return self.reply(503,{"error":"Local FinBERT inference unavailable"})
    HTTPServer(("127.0.0.1",8767),Handler).serve_forever()

if __name__=="__main__":
    os.umask(0o077)
    serve(SentimentWorker(os.environ.get("QF_FINBERT_DIR","/model")))
