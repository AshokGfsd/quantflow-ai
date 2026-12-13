import asyncio
import json
import time
import os
import tempfile
import unittest

import httpx
from fastapi import HTTPException
from fastapi.testclient import TestClient

from gateway import create_app
from jobqueue import BATCH, INTERACTIVE, MAX_QUEUED, NORMAL, JobQueue, memory_snapshot
from test_gateway import KEY, NOW, headers

GIB = 1024 ** 3
REAL_ASYNC_CLIENT = httpx.AsyncClient


def queue(free=None):
    return JobQueue(["model"], clock=lambda: NOW, memory=lambda: {"availableBytes": free, "totalBytes": None})


class QueueTest(unittest.IsolatedAsyncioTestCase):
    async def test_waiting_jobs_start_in_priority_order(self):
        q, order = queue(), []
        first = await q.acquire("model", "benchmark", BATCH)

        async def job(kind, priority):
            async with q.slot("model", kind, priority, 2):
                order.append(kind)

        tasks = [asyncio.create_task(job("benchmark", BATCH)), asyncio.create_task(job("strategy", NORMAL))]
        await asyncio.sleep(0)
        tasks.append(asyncio.create_task(job("chat", INTERACTIVE)))
        await asyncio.sleep(0)
        self.assertEqual([j["kind"] for j in q.snapshot()["lanes"]["model"]["queued"]], ["chat", "strategy", "benchmark"])
        first.release()
        await asyncio.gather(*tasks)
        self.assertEqual(order, ["chat", "strategy", "benchmark"])
        self.assertEqual(q.snapshot()["lanes"]["model"]["completed"], 4)

    async def test_full_queue_and_wait_timeout_are_refused(self):
        q = queue()
        held = await q.acquire("model", "chat")
        waiters = [asyncio.create_task(q.acquire("model", "chat", NORMAL, 5)) for _ in range(MAX_QUEUED)]
        await asyncio.sleep(0)
        with self.assertRaises(HTTPException) as full:
            await q.acquire("model", "chat")
        self.assertEqual((full.exception.status_code, full.exception.detail), (429, "AI worker busy; queue full"))
        for w in waiters:
            w.cancel()
        await asyncio.gather(*waiters, return_exceptions=True)
        self.assertEqual(q.snapshot()["lanes"]["model"]["queued"], [])
        with self.assertRaises(HTTPException) as late:
            await q.acquire("model", "chat", NORMAL, 0.05)
        self.assertEqual(late.exception.status_code, 429)
        self.assertEqual(q.snapshot()["lanes"]["model"]["queued"], [], "a timed-out job leaves the queue")
        held.release()
        held.release()  # Idempotent: the next job is not released by a second call.
        again = await q.acquire("model", "chat", NORMAL, 0)
        self.assertEqual(q.snapshot()["lanes"]["model"]["running"]["kind"], "chat")
        held.release()
        self.assertTrue(q.busy("model"))
        again.release()
        self.assertFalse(q.busy("model"))

    async def test_waited_time_is_recorded(self):
        q = queue()
        held = await q.acquire("model", "chat")
        later = asyncio.create_task(q.acquire("model", "benchmark", BATCH, 2))
        await asyncio.sleep(0.05)
        held.release()
        ticket = await later
        self.assertGreaterEqual(ticket.waited, 0.04)
        ticket.release()

    def test_memory_refusal_and_unknown_memory(self):
        with self.assertRaises(HTTPException) as e:
            queue(free=GIB).require_memory(3 * GIB, "qwen3.5:4b")
        self.assertEqual(e.exception.status_code, 503)
        self.assertIn("needs 3.0 GiB, 1.0 GiB free", e.exception.detail)
        queue(free=None).require_memory(3 * GIB, "x")
        queue(free=4 * GIB).require_memory(3 * GIB, "x")

    def test_memory_snapshot_reads_meminfo_and_cgroup_limit(self):
        with tempfile.TemporaryDirectory() as d:
            with open(os.path.join(d, "meminfo"), "w") as f:
                f.write("MemTotal:       16384000 kB\nMemFree:         1000 kB\nMemAvailable:    8192000 kB\n")
            self.assertEqual(memory_snapshot(os.path.join(d, "meminfo")), {"availableBytes": 8192000 * 1024, "totalBytes": 16384000 * 1024})
            with open(os.path.join(d, "memory.max"), "w") as f:
                f.write(str(6 * GIB))
            with open(os.path.join(d, "memory.current"), "w") as f:
                f.write(str(5 * GIB))
            self.assertEqual(memory_snapshot(os.path.join(d, "meminfo"), d), {"availableBytes": GIB, "totalBytes": 6 * GIB})
            with open(os.path.join(d, "memory.max"), "w") as f:
                f.write("max")
            self.assertEqual(memory_snapshot(os.path.join(d, "missing"), d), {"availableBytes": None, "totalBytes": None})


class GatewayMemoryTest(unittest.TestCase):
    def app(self, free, loaded=()):
        self.chats = []

        def handler(request):
            if request.url.path == "/api/tags":
                return httpx.Response(200, json={"models": [{"name": "big:8b", "size": 4 * GIB}, {"name": "small:2b", "size": GIB}]})
            if request.url.path == "/api/ps":
                return httpx.Response(200, json={"models": [{"name": n, "size": s} for n, s in loaded]})
            body = json.loads(request.content)
            self.chats.append(body["model"])
            if body.get("stream"):
                return httpx.Response(200, content=(json.dumps({"message": {"content": "ok"}, "done": True}) + "\n").encode())
            return httpx.Response(200, json={"done": True, "message": {"content": "ok"}})

        client = TestClient(create_app(KEY, {"big:8b", "small:2b"}, httpx.MockTransport(handler), lambda: NOW, memory=lambda: {"availableBytes": free, "totalBytes": 8 * GIB}))
        client.__enter__()
        self.addCleanup(client.__exit__, None, None, None)
        return client

    def post(self, client, path, data):
        raw = json.dumps(data).encode()
        return client.post(path, content=raw, headers=headers("POST", path, raw))

    def test_model_that_does_not_fit_is_refused_before_running(self):
        r = self.post(self.app(free=2 * GIB), "/v1/chat", {"model": "big:8b", "prompt": "q"})
        self.assertEqual(r.status_code, 503)
        self.assertIn("Not enough free memory on the AI server for big:8b", r.json()["detail"])
        self.assertEqual(self.chats, [])

    def test_fallback_model_used_when_primary_does_not_fit(self):
        r = self.post(self.app(free=2 * GIB), "/v1/chat", {"model": "big:8b", "fallbackModel": "small:2b", "prompt": "q"})
        self.assertEqual((r.status_code, r.json()["model"], r.json()["fallbackUsed"]), (200, "small:2b", True))
        self.assertEqual(self.chats, ["small:2b"])

    def test_loaded_or_idle_models_count_as_available(self):
        self.assertEqual(self.post(self.app(free=GIB, loaded=[("big:8b", 4 * GIB)]), "/v1/chat", {"model": "big:8b", "prompt": "q"}).status_code, 200)
        self.assertEqual(self.post(self.app(free=GIB, loaded=[("small:2b", 4 * GIB)]), "/v1/chat", {"model": "big:8b", "prompt": "q"}).status_code, 200, "an idle loaded model is unloaded to make room")

    def test_stream_without_memory_is_a_json_error(self):
        r = self.post(self.app(free=GIB), "/v1/chat", {"model": "big:8b", "prompt": "q", "stream": True})
        self.assertEqual(r.status_code, 503)
        r = self.post(self.app(free=2 * GIB), "/v1/chat", {"model": "big:8b", "fallbackModel": "small:2b", "prompt": "q", "stream": True})
        events = [json.loads(line) for line in r.text.splitlines()]
        self.assertEqual([events[0]["type"], events[0]["model"], events[-1]["type"]], ["meta", "small:2b", "done"])

    def test_model_over_the_model_service_limit_is_refused(self):
        import gateway
        old, gateway.OLLAMA_MEMORY_LIMIT = gateway.OLLAMA_MEMORY_LIMIT, 3 * GIB
        try:
            r = self.post(self.app(free=64 * GIB), "/v1/chat", {"model": "big:8b", "prompt": "q"})
        finally:
            gateway.OLLAMA_MEMORY_LIMIT = old
        self.assertEqual(r.status_code, 503)
        self.assertIn("more than the model service's 3.0 GiB memory limit", r.json()["detail"])
        self.assertEqual(self.chats, [])

    def test_training_and_sentiment_need_free_memory(self):
        client = self.app(free=512 * 1024 * 1024)
        self.assertIn("model training", self.post(client, "/v1/ml/train", {}).json()["detail"])
        self.assertIn("sentiment classification", self.post(client, "/v1/sentiment/classify", {}).json()["detail"])

    def test_status_reports_queues_and_memory_without_waiting(self):
        client = self.app(free=3 * GIB)
        jobs = client.get("/v1/model-status", headers=headers("GET", "/v1/model-status")).json()["jobs"]
        self.assertEqual(jobs["memory"], {"availableBytes": 3 * GIB, "totalBytes": 8 * GIB})
        self.assertEqual(set(jobs["lanes"]), {"model", "research", "sentiment"})
        self.assertIsNone(jobs["lanes"]["model"]["running"])
        self.assertIn("cpus", jobs)


class ArchiveCandlesProxyTest(unittest.TestCase):
    """/v1/archive/candles is a signed POST that is relayed to the private research worker."""
    def client(self, worker):
        import gateway
        seen = []

        def handler(request):
            seen.append((request.method, request.url.path, request.headers.get("content-type"), json.loads(request.content or b"null")))
            return worker(request)

        gateway.httpx.AsyncClient = lambda **kw: REAL_ASYNC_CLIENT(**{**kw, "transport": httpx.MockTransport(handler)})
        self.addCleanup(setattr, gateway.httpx, "AsyncClient", REAL_ASYNC_CLIENT)
        client = TestClient(create_app(KEY, {"small:2b"}, httpx.MockTransport(lambda r: httpx.Response(200, json={"models": []})), lambda: NOW, memory=lambda: {"availableBytes": 8 * GIB, "totalBytes": 8 * GIB}))
        client.__enter__()
        self.addCleanup(client.__exit__, None, None, None)
        return client, seen

    def post(self, client, data):
        raw = json.dumps(data).encode()
        return client.post("/v1/archive/candles", content=raw, headers=headers("POST", "/v1/archive/candles", raw))

    def test_signed_request_is_relayed_and_unsigned_is_refused(self):
        req = {"provider": "upstox", "instrument": "NSE_EQ|INE848E01016", "interval": "1m", "first": "2026-12-09", "last": "2026-12-09"}
        client, seen = self.client(lambda r: httpx.Response(200, json={"count": 0, "candles": [], "executionAllowed": False}))
        r = self.post(client, req)
        self.assertEqual((r.status_code, r.json()["executionAllowed"]), (200, False))
        self.assertEqual(seen, [("POST", "/archive/candles", "application/json", req)])
        self.assertIn(client.post("/v1/archive/candles", json=req).status_code, (401, 403))
        self.assertEqual(len(seen), 1, "an unsigned request never reaches the worker")
        self.assertEqual(client.get("/v1/archive/candles").status_code, 405)

    def test_busy_invalid_and_unsafe_worker_answers(self):
        client, _ = self.client(lambda r: httpx.Response(429, json={"error": "Research training busy"}))
        self.assertEqual(self.post(client, {}).status_code, 429)
        client, _ = self.client(lambda r: httpx.Response(422, json={"error": "x"}))
        self.assertEqual(self.post(client, {}).status_code, 422)
        client, _ = self.client(lambda r: httpx.Response(200, json={"count": 0, "candles": []}))
        self.assertEqual(self.post(client, {}).status_code, 503, "a response without executionAllowed false is refused")


class WorkerNotRunningTest(ArchiveCandlesProxyTest):
    """A worker that was never started names itself; other failures stay generic."""
    def test_connection_refused_says_the_worker_is_not_running(self):
        def refuse(request):
            raise httpx.ConnectError("refused")
        client, _ = self.client(refuse)
        r = self.post(client, {})
        self.assertEqual(r.status_code, 503)
        self.assertEqual(r.json()["detail"], "Local research worker is not running")

    def test_other_failures_stay_generic(self):
        client, _ = self.client(lambda r: httpx.Response(500, json={"error": "boom"}))
        r = self.post(client, {})
        self.assertEqual((r.status_code, r.json()["detail"]), (503, "Local research worker unavailable"))

    def test_ml_status_uses_the_same_message(self):
        def refuse(request):
            raise httpx.ConnectError("refused")
        client, _ = self.client(refuse)
        r = client.get("/v1/ml/status", headers=headers("GET", "/v1/ml/status", b""))
        self.assertEqual((r.status_code, r.json()["detail"]), (503, "Local research worker is not running"))


class NodeStatusTest(unittest.TestCase):
    def test_node_status_reports_health_without_secrets(self):
        def handler(request):
            if request.url.path == "/api/version":
                return httpx.Response(200, json={"version": "0.13.5"})
            return httpx.Response(200, json={"models": []})
        client = TestClient(create_app(KEY, {"local:4b"}, httpx.MockTransport(handler), lambda: NOW, memory=lambda: {"availableBytes": 3 * GIB, "totalBytes": 8 * GIB}))
        with client:
            r = client.get("/v1/node-status", headers=headers("GET", "/v1/node-status"))
            self.assertEqual(r.status_code, 200)
            body = r.json()
            self.assertEqual(body["version"]["ollama"], "0.13.5")
            self.assertTrue(body["version"]["modelServiceReachable"])
            self.assertEqual(body["memory"], {"availableBytes": 3 * GIB, "totalBytes": 8 * GIB})
            self.assertEqual(set(body["jobs"]), {"model", "research", "sentiment"})
            self.assertEqual(body["reportedAt"], NOW * 1000)
            self.assertFalse(body["executionAllowed"])
            self.assertIn(body["version"]["gatewayCommit"], ("unknown",) if not __import__("os").environ.get("QF_BUILD_COMMIT") else (__import__("os").environ["QF_BUILD_COMMIT"],))
            self.assertEqual(client.get("/v1/node-status").status_code, 401, "unsigned requests are refused")

    def test_cpu_sampling_and_uptime_parsing(self):
        import asyncio, tempfile
        from jobqueue import cpu_percent, host_uptime, disk_snapshot
        with tempfile.TemporaryDirectory() as d:
            stat = os.path.join(d, "stat"); up = os.path.join(d, "uptime")
            with open(stat, "w") as f: f.write("cpu  100 0 100 800 0 0 0 0 0 0\n")
            async def sample():
                task = asyncio.create_task(cpu_percent(stat, 0.05))
                await asyncio.sleep(0.01)
                with open(stat, "w") as f: f.write("cpu  150 0 150 900 0 0 0 0 0 0\n")
                return await task
            self.assertEqual(asyncio.run(sample()), 50.0)
            self.assertIsNone(asyncio.run(cpu_percent(os.path.join(d, "missing"), 0)))
            with open(up, "w") as f: f.write("12345.67 999.0\n")
            self.assertEqual(host_uptime(up), 12345)
            self.assertIsNone(host_uptime(os.path.join(d, "missing")))
            self.assertGreater(disk_snapshot(d)["totalBytes"], 0)
            self.assertIsNone(disk_snapshot(os.path.join(d, "missing"))["totalBytes"])


class NodeControlTest(unittest.TestCase):
    def setUp(self):
        self.calls, self.exits = [], []
        def handler(request):
            self.calls.append((request.url.path, json.loads(request.content) if request.content else None))
            if request.url.path == "/api/ps":
                return httpx.Response(200, json={"models": [{"name": "local:4b"}, {"name": "not-allowed:1b"}]})
            return httpx.Response(200, json={"done": True})
        self.client = TestClient(create_app(KEY, {"local:4b"}, httpx.MockTransport(handler), lambda: NOW, exit_process=self.exits.append))
        self.client.__enter__()
        self.addCleanup(self.client.__exit__, None, None, None)

    def post(self, data):
        raw = json.dumps(data).encode()
        return self.client.post("/v1/node-control", content=raw, headers=headers("POST", "/v1/node-control", raw))

    def test_unload_frees_only_allowlisted_loaded_models(self):
        r = self.post({"action": "unload-models", "confirmation": "FREE_AI_MODEL_MEMORY"})
        self.assertEqual(r.json()["unloaded"], ["local:4b"])
        self.assertEqual([c for c in self.calls if c[0] == "/api/generate"], [("/api/generate", {"model": "local:4b", "prompt": "", "stream": False, "keep_alive": 0})])

    def test_restart_exits_after_answering_and_needs_its_phrase(self):
        self.assertEqual(self.post({"action": "restart-gateway", "confirmation": "FREE_AI_MODEL_MEMORY"}).status_code, 422)
        self.assertEqual(self.post({"action": "shutdown-host", "confirmation": "x"}).status_code, 422)
        self.assertEqual(self.post({"action": "restart-gateway", "confirmation": "RESTART_AI_GATEWAY", "extra": 1}).status_code, 422)
        r = self.post({"action": "restart-gateway", "confirmation": "RESTART_AI_GATEWAY"})
        self.assertEqual(r.json()["restarting"], True)
        time.sleep(0.7)
        self.assertEqual(self.exits, [0])

    def test_refused_while_busy(self):
        jobs = self.client.app.state.jobs
        ticket = self.client.portal.call(jobs.acquire, "model", "chat")
        r = self.post({"action": "restart-gateway", "confirmation": "RESTART_AI_GATEWAY"})
        self.assertEqual(r.status_code, 409)
        self.assertIn("model", r.json()["detail"])
        self.portal_release(ticket)
        self.assertEqual(self.post({"action": "unload-models", "confirmation": "FREE_AI_MODEL_MEMORY"}).status_code, 200)
        self.assertEqual(self.exits, [])

    def portal_release(self, ticket):
        async def release():
            ticket.release()
        self.client.portal.call(release)

if __name__ == "__main__":
    unittest.main()
