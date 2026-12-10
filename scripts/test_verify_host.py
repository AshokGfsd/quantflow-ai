import unittest
from verify_host import origin,validate_ports,verify_http

class HostVerificationTest(unittest.TestCase):
    def test_loopback_only(self):
        validate_ports({"4000/tcp":[{"HostIp":"127.0.0.1","HostPort":"4000"}]},[("4000/tcp","127.0.0.1","4000")])
        validate_ports({"3306/tcp":None},[])
        for ip in ("0.0.0.0","::","192.0.2.1"):
            with self.assertRaises(ValueError):validate_ports({"4000/tcp":[{"HostIp":ip,"HostPort":"4000"}]},[("4000/tcp","127.0.0.1","4000")])
    def test_public_origin_is_https_only(self):
        self.assertEqual(origin("https://example.test"),"https://example.test")
        for x in ("http://example.test","https://example.test/path","https://u:p@example.test","https://example.test?q=1"):
            with self.assertRaises(ValueError):origin(x)
    def test_real_readiness_contract_and_unauthenticated_gate(self):
        headers={"Cache-Control":"no-store","Strict-Transport-Security":"max-age=31536000"}
        def fetch(url):
            if url.endswith("/api/ready"):return 200,{"ready":True,"mode":"PAPER","liveExecution":False},headers
            return 401,{"error":"Authentication required"},headers
        self.assertTrue(verify_http("https://example.test","core",True,fetch))
        def leaked(url):
            if url.endswith("/api/ready"):return fetch(url)
            return 200,{},headers
        with self.assertRaises(ValueError):verify_http("https://example.test","core",True,leaked)
        def ai(url):
            if url.endswith("/health"):return 200,{"gateway":"ready","scope":"research-only"},headers
            return 401,{},headers
        self.assertTrue(verify_http("https://example.test","ai",True,ai))
