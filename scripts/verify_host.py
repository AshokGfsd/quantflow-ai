"""Read-only local deployment checks; never prints configuration secrets or tokens."""
import argparse
import json
import re
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):
        return None

def origin(value):
    u=urllib.parse.urlsplit(value)
    if u.scheme!="https" or not u.hostname or u.username or u.password or u.path or u.query or u.fragment:
        raise ValueError("Expected a bare HTTPS forwarding origin")
    if not re.fullmatch(r"[A-Za-z0-9.-]+",u.hostname) or u.port is not None and not 1<=u.port<=65535:
        raise ValueError("Invalid forwarding origin")
    return value

def config_value(path,key,default=None):
    found=[line[len(key)+1:] for line in path.read_text().splitlines() if line.startswith(key+"=")]
    if len(found)>1:raise ValueError("Duplicate configuration key")
    return found[0] if found else default

def published(ports):
    if ports is None:return []
    if not isinstance(ports,dict):raise ValueError("Invalid container port metadata")
    result=[]
    for port,bindings in ports.items():
        for binding in bindings or []:
            result.append((port,binding["HostIp"],binding["HostPort"]))
    return sorted(result)

def validate_ports(ports,expected):
    if published(ports)!=sorted(expected):
        raise ValueError("Unexpected published container ports")

def request(url):
    client=urllib.request.build_opener(urllib.request.ProxyHandler({}),NoRedirect())
    try:
        response=client.open(urllib.request.Request(url,headers={"Accept":"application/json","Cache-Control":"no-cache"}),timeout=8)
    except urllib.error.HTTPError as e:
        response=e
    with response:
        raw=response.read(65537)
        if len(raw)>65536:raise ValueError("Oversized health response")
        return response.status,json.loads(raw),response.headers

def verify_http(base,role,public=False,fetch=request):
    health="/api/ready" if role=="core" else "/health"
    protected="/api/session" if role=="core" else "/v1/models"
    status,data,headers=fetch(base+health)
    expected={"ready":True,"mode":"PAPER","liveExecution":False} if role=="core" else {"gateway":"ready","scope":"research-only"}
    if status!=200 or data!=expected:raise ValueError("Health or readiness check failed")
    if "no-store" not in headers.get("Cache-Control","").lower():raise ValueError("Health response missing cache protection")
    status,_,headers=fetch(base+protected)
    if status!=401 or "no-store" not in headers.get("Cache-Control","").lower():
        raise ValueError("Unauthenticated protected endpoint check failed")
    if public and role=="core" and "max-age=" not in headers.get("Strict-Transport-Security","").lower():
        raise ValueError("Public Core missing HSTS")
    return True

def command(args):
    p=subprocess.run(args,cwd=ROOT,capture_output=True,text=True,timeout=20)
    if p.returncode!=0:raise ValueError("Docker inspection failed")
    return p.stdout.strip()

def verify_host(role,public_origin=None):
    path=ROOT/"runtime"/role/"config.env"
    port=config_value(path,"QF_CORE_PORT" if role=="core" else "QF_AI_PORT","4000" if role=="core" else "8000")
    if not re.fullmatch(r"[0-9]{1,5}",port) or not 1<=int(port)<=65535:raise ValueError("Invalid configured host port")
    compose=["docker","compose","--env-file",str(path),"-f",str(ROOT/f"docker-compose.{role}.yml")]
    services={"core":[("core",[("4000/tcp","127.0.0.1",port)]),("mysql",[]),("redis",[])],
              "ai":[("ollama",[("8000/tcp","127.0.0.1",port)]),("gateway",[])]}[role]
    for name,expected in services:
        ident=command(compose+["ps","-q",name])
        if not re.fullmatch(r"[a-f0-9]{12,64}",ident):raise ValueError("Required service not running: "+name)
        running=command(["docker","inspect","--format","{{.State.Running}}",ident])
        if running!="true":raise ValueError("Required service not running: "+name)
        ports=json.loads(command(["docker","inspect","--format","{{json .NetworkSettings.Ports}}",ident]))
        validate_ports(ports,expected)
    verify_http("http://127.0.0.1:"+port,role)
    result={"role":role,"localChecks":"PASSED","loopbackPort":int(port),"publicHttps":"NOT_CHECKED","liveExecution":False}
    if public_origin is None and role=="core":
        configured=config_value(path,"QF_ORIGIN")
        if configured and configured.startswith("https://"):public_origin=configured
    if public_origin is not None:
        verify_http(origin(public_origin),role,public=True)
        result["publicHttps"]="PASSED"
    return result

if __name__=="__main__":
    p=argparse.ArgumentParser()
    p.add_argument("role",choices=["core","ai"])
    p.add_argument("--public-origin")
    args=p.parse_args()
    try:
        print(json.dumps(verify_host(args.role,args.public_origin),indent=2))
    except Exception as e:
        print("Host verification failed: "+(str(e) if isinstance(e,ValueError) and not isinstance(e,json.JSONDecodeError) else type(e).__name__),file=sys.stderr)
        sys.exit(1)
