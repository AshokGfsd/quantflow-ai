import hashlib
import hmac
import json
import unittest
import uuid
import httpx
from fastapi.testclient import TestClient
from gateway import create_app

KEY=b'k'*32
NOW=123456

def headers(method,path,body=b'',stamp=NOW,nonce=None):
    nonce=nonce or uuid.uuid4().hex
    raw='\n'.join([method,path,str(stamp),nonce,hashlib.sha256(body).hexdigest()]).encode()
    return {'x-qf-time':str(stamp),'x-qf-nonce':nonce,'x-qf-signature':hmac.new(KEY,raw,hashlib.sha256).hexdigest()}

class GatewayTest(unittest.TestCase):
    def setUp(self):
        self.requests=[]
        def handler(request):
            self.requests.append(request)
            if request.url.path=='/api/tags':return httpx.Response(200,json={'models':[{'name':'local:4b'},{'name':'other'}]})
            if request.url.path=='/api/chat':return httpx.Response(200,json={'done':True,'message':{'content':'Research result'}})
            return httpx.Response(404)
        self.client=TestClient(create_app(KEY,{'local:4b'},httpx.MockTransport(handler),lambda:NOW))
        self.client.__enter__()
        self.addCleanup(self.client.__exit__,None,None,None)
    def post(self,obj):
        body=json.dumps(obj).encode()
        return self.client.post('/v1/chat',content=body,headers=headers('POST','/v1/chat',body))
    def test_model_allowlist(self):
        r=self.client.get('/v1/models',headers=headers('GET','/v1/models'))
        self.assertEqual(r.json(),{'models':['local:4b']})
    def test_unauthorized(self):
        self.assertEqual(self.client.get('/v1/models').status_code,401)
        self.assertEqual(len(self.requests),0)
    def test_replay(self):
        h=headers('GET','/v1/models')
        self.assertEqual(self.client.get('/v1/models',headers=h).status_code,200)
        self.assertEqual(self.client.get('/v1/models',headers=h).status_code,409)
    def test_expired(self):
        self.assertEqual(self.client.get('/v1/models',headers=headers('GET','/v1/models',stamp=NOW-31)).status_code,401)
    def test_tamper(self):
        self.assertEqual(self.client.post('/v1/chat',content=b'changed',headers=headers('POST','/v1/chat',b'original')).status_code,401)
    def test_chat(self):
        r=self.post({'model':'local:4b','prompt':'Explain historical results'})
        self.assertEqual(r.status_code,200)
        self.assertFalse(r.json()['verifiedMarketData'])
        payload=json.loads(self.requests[-1].content)
        self.assertFalse(payload['stream']);self.assertNotIn('tools',payload)
    def test_invalid_model(self):
        self.assertEqual(self.post({'model':'other','prompt':'test'}).status_code,403)
    def test_unknown_fields(self):
        self.assertEqual(self.post({'model':'local:4b','prompt':'test','brokerToken':'secret'}).status_code,422)
    def test_oversized_body(self):
        body=b'a'*32769
        self.assertEqual(self.client.post('/v1/chat',content=body,headers=headers('POST','/v1/chat',body)).status_code,413)
