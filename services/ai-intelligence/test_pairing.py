import tempfile
import unittest
from pathlib import Path
from pairing import PairingState
from gateway import create_app
from fastapi.testclient import TestClient
import hashlib
import hmac
import httpx

class PairingTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.now=123456
        self.path=Path(self.tmp.name)/"pairing.sqlite"
        self.state=PairingState(self.path,lambda:self.now)
    def test_single_use_and_expiry(self):
        code=self.state.issue()
        key=self.state.redeem(code)
        self.assertEqual(len(key),64)
        self.assertIsNone(self.state.redeem(code))
        code=self.state.issue()
        self.now+=301
        self.assertIsNone(self.state.redeem(code))
    def test_attempts(self):
        code=self.state.issue()
        for _ in range(5):
            self.assertIsNone(self.state.redeem("x"*43))
        self.assertIsNone(self.state.redeem(code))
    def test_restart_replay_rotation_and_revocation(self):
        key=self.state.redeem(self.state.issue())
        data=b"test"
        signature=hmac.new(key.encode(),data,hashlib.sha256).hexdigest()
        self.assertEqual(self.state.verify(data,signature,"nonce",self.now+30,self.now),200)
        second=PairingState(self.path,lambda:self.now)
        self.assertEqual(second.verify(data,signature,"nonce",self.now+30,self.now),409)
        new_key=second.redeem(second.issue())
        self.assertNotEqual(key,new_key)
        self.assertEqual(second.verify(data,signature,"new",self.now+30,self.now),401)
        second.revoke()
        signature=hmac.new(new_key.encode(),data,hashlib.sha256).hexdigest()
        self.assertEqual(second.verify(data,signature,"new",self.now+30,self.now),401)
    def test_pair_then_authenticated_model_list(self):
        transport=httpx.MockTransport(lambda _:httpx.Response(200,json={"models":[{"name":"test:1b"}]}))
        app=create_app(None,{"test:1b"},transport,lambda:self.now,pairing_state=self.state)
        with TestClient(app) as client:
            code=self.state.issue()
            self.assertEqual(client.post("/v1/pair",content=b"x"*1025).status_code,413)
            self.assertEqual(client.post("/v1/pair",json={"code":code},headers={"Content-Encoding":"gzip"}).status_code,415)
            res=client.post("/v1/pair",json={"code":code})
            self.assertEqual(res.status_code,200)
            key=res.json()["key"]
            self.assertEqual(res.headers["cache-control"],"no-store")
            self.assertEqual(client.post("/v1/pair",json={"code":code}).status_code,403)
            nonce="a"*32
            canonical="\n".join(["GET","/v1/models",str(self.now),nonce,hashlib.sha256(b"").hexdigest()]).encode()
            headers={"x-qf-time":str(self.now),"x-qf-nonce":nonce,"x-qf-signature":hmac.new(key.encode(),canonical,hashlib.sha256).hexdigest()}
            self.assertEqual(client.get("/v1/models",headers=headers).json(),{"models":["test:1b"]})
            self.assertEqual(client.get("/v1/models",headers=headers).status_code,409)

    def signed(self,key,method,path,body=b"",nonce=None):
        nonce=nonce or hashlib.sha256((key+path+str(self.now)+str(id(body))+str(len(self.state.events(500)))).encode()).hexdigest()[:32]
        canonical="\n".join([method,path,str(self.now),nonce,hashlib.sha256(body).hexdigest()]).encode()
        return {"x-qf-time":str(self.now),"x-qf-nonce":nonce,"x-qf-signature":hmac.new(key.encode(),canonical,hashlib.sha256).hexdigest(),"content-type":"application/json"}
    def test_key_rotation_is_two_phase_and_audited(self):
        transport=httpx.MockTransport(lambda _:httpx.Response(200,json={"models":[{"name":"test:1b"}]}))
        app=create_app(None,{"test:1b"},transport,lambda:self.now,pairing_state=self.state)
        with TestClient(app) as client:
            old=client.post("/v1/pair",json={"code":self.state.issue()}).json()["key"]
            self.assertEqual(self.state.key_info()["keyCreatedAt"],self.now)
            res=client.post("/v1/pairing/rotate",content=b"{}",headers=self.signed(old,"POST","/v1/pairing/rotate",b"{}","1"*32))
            self.assertEqual(res.status_code,200)
            self.assertEqual(res.headers["cache-control"],"no-store")
            new=res.json()["key"]
            self.assertNotEqual(old,new)
            # Until confirmed, both keys work.
            self.assertEqual(client.get("/v1/models",headers=self.signed(old,"GET","/v1/models",nonce="2"*32)).status_code,200)
            self.assertEqual(client.get("/v1/models",headers=self.signed(new,"GET","/v1/models",nonce="3"*32)).status_code,200)
            self.assertEqual(client.post("/v1/pairing/confirm",content=b"{}",headers=self.signed(old,"POST","/v1/pairing/confirm",b"{}","4"*32)).status_code,400,"confirmed only with the new key")
            self.assertEqual(client.post("/v1/pairing/rotate",content=b"{}",headers=self.signed(new,"POST","/v1/pairing/rotate",b"{}","5"*32)).status_code,400,"rotation starts only with the current key")
            self.now+=10
            ok=client.post("/v1/pairing/confirm",content=b"{}",headers=self.signed(new,"POST","/v1/pairing/confirm",b"{}","6"*32))
            self.assertEqual(ok.status_code,200)
            self.assertEqual(ok.json()["keyCreatedAt"],self.now)
            self.assertEqual(client.get("/v1/models",headers=self.signed(old,"GET","/v1/models",nonce="7"*32)).status_code,401,"the old key stops working")
            log=client.get("/v1/pairing/events",headers=self.signed(new,"GET","/v1/pairing/events",nonce="8"*32)).json()
            events=[e["event"] for e in log["events"]]
            self.assertEqual(events[:4],["AUTH_REJECTED","ROTATED","ROTATION_STARTED","PAIRED"])
            self.assertIn("CODE_ISSUED",events)
            self.assertFalse(log["key"]["rotationPending"])
            self.assertNotIn(new,str(log))
    def test_failed_pairing_and_revocation_are_audited_and_throttled(self):
        self.state.issue()
        for _ in range(5):
            self.state.redeem("x"*43)
        self.state.redeem("y"*43)
        self.state.redeem("y"*43)
        self.state.revoke()
        events=[e["event"] for e in self.state.events()]
        self.assertEqual(events,["REVOKED","PAIR_LOCKED"]+["PAIR_FAILED"]*5+["CODE_ISSUED"])
        self.assertEqual(self.state.events()[-2]["detail"],"wrong code, attempt 1 of 5")

from test_recovery import RecoveryTests


class ModelSettingsStorageTest(unittest.TestCase):
    def test_settings_persist_and_clear(self):
        import tempfile, os
        from pathlib import Path
        from pairing import PairingState
        with tempfile.TemporaryDirectory() as d:
            os.chmod(d,0o700);path=Path(d)/"state.sqlite"
            PairingState(path).set_model_settings("qwen3.5:4b",{"contextLength":8192,"maxTokens":None,"timeoutSeconds":40})
            self.assertEqual(PairingState(path).model_settings(),{"qwen3.5:4b":{"contextLength":8192,"maxTokens":None,"timeoutSeconds":40}})
            PairingState(path).set_model_settings("qwen3.5:4b",{"contextLength":None,"maxTokens":None,"timeoutSeconds":None})
            self.assertEqual(PairingState(path).model_settings(),{})
