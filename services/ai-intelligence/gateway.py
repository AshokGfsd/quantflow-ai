"""Single-worker research gateway; never accepts broker credentials or order requests."""
import asyncio
import hashlib
import hmac
import json
import os
import re
import time
from collections import OrderedDict
from pairing import PairingState
from contextlib import asynccontextmanager

import httpx
from fastapi import FastAPI, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field, ValidationError

MAX_BODY = 32768
WINDOW = 30
MAX_NONCES = 4096
OLLAMA_URL = "http://127.0.0.1:11434"

class Chat(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    prompt: str = Field(min_length=1, max_length=8000)
    model: str = Field(min_length=1, max_length=128)


def create_app(secret: bytes | None, models: set[str], transport=None, clock=time.time, pairing_state=None):
    if (pairing_state is None and (secret is None or len(secret) < 32)) or not models or any(not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.:/-]{0,127}", m) for m in models):
        raise ValueError("Configure a strong key and explicit model allowlist")
    nonces = OrderedDict()
    gate = asyncio.Semaphore(1)
    @asynccontextmanager
    async def lifespan(app):
        async with httpx.AsyncClient(base_url=OLLAMA_URL, transport=transport, timeout=60, trust_env=False, follow_redirects=False) as client:
            app.state.client = client
            yield
    app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)

    async def authenticated(request: Request):
        stamp, nonce, signature = (request.headers.get(k, "") for k in ("x-qf-time", "x-qf-nonce", "x-qf-signature"))
        now = int(clock())
        if not re.fullmatch(r"[0-9]{1,12}", stamp) or abs(now-int(stamp)) > WINDOW or not re.fullmatch(r"[0-9a-f]{32}", nonce) or not re.fullmatch(r"[0-9a-f]{64}", signature) or request.url.query:
            raise HTTPException(401, "Invalid request authentication")
        chunks = bytearray()
        async for chunk in request.stream():
            chunks.extend(chunk)
            if len(chunks) > MAX_BODY:
                raise HTTPException(413, "Request too large")
        body = bytes(chunks)
        canonical = "\n".join([request.method, request.url.path, stamp, nonce, hashlib.sha256(body).hexdigest()]).encode()
        if pairing_state is not None:
            status = await asyncio.to_thread(pairing_state.verify, canonical, signature, nonce, int(stamp)+WINDOW, now)
            if status != 200:
                raise HTTPException(status, "Request authentication or replay rejected")
            return body
        expected = hmac.new(secret, canonical, hashlib.sha256).hexdigest()
        if not hmac.compare_digest(expected, signature):
            raise HTTPException(401, "Invalid request authentication")
        for key, expiry in list(nonces.items()):
            if expiry < now:
                del nonces[key]
        if nonce in nonces:
            raise HTTPException(409, "Replay rejected")
        if len(nonces) >= MAX_NONCES:
            raise HTTPException(429, "Request limit reached")
        nonces[nonce] = int(stamp) + WINDOW
        return body

    async def upstream(method, path, payload=None):
        if gate.locked():
            raise HTTPException(429, "AI worker busy")
        async with gate:
            try:
                async with app.state.client.stream(method, path, json=payload) as response:
                    response.raise_for_status()
                    data = bytearray()
                    async for chunk in response.aiter_bytes():
                        data.extend(chunk)
                        if len(data) > 2*1024*1024:
                            raise ValueError("Oversized response")
                result = json.loads(data)
                if not isinstance(result, dict):
                    raise ValueError("Invalid response")
                return result
            except (httpx.HTTPError, ValueError):
                raise HTTPException(503, "Local model service unavailable") from None

    @app.post("/v1/pair")
    async def pair(request: Request):
        if pairing_state is None or request.url.query:
            raise HTTPException(404, "Pairing unavailable")
        chunks = bytearray()
        async for chunk in request.stream():
            chunks.extend(chunk)
            if len(chunks) > 1024:
                raise HTTPException(413, "Request too large")
        try:
            obj = json.loads(chunks)
            if not isinstance(obj, dict) or set(obj) != {"code"} or not isinstance(obj["code"], str) or not re.fullmatch(r"[A-Za-z0-9_-]{43}", obj["code"]):
                raise ValueError()
        except (ValueError, TypeError):
            raise HTTPException(400, "Invalid pairing request") from None
        key = await asyncio.to_thread(pairing_state.redeem, obj["code"])
        if not key:
            raise HTTPException(403, "Pairing expired, invalid or already used")
        from fastapi.responses import JSONResponse
        return JSONResponse({"key": key, "scope": "research-only", "protocol": 1}, headers={"Cache-Control":"no-store"})

    @app.get("/health")
    async def health():
        return {"gateway": "ready", "scope": "research-only"}

    @app.get("/v1/models")
    async def model_list(request: Request):
        if await authenticated(request):
            raise HTTPException(400, "Unexpected request body")
        result = await upstream("GET", "/api/tags")
        installed = result.get("models")
        if not isinstance(installed, list):
            raise HTTPException(503, "Invalid model list")
        return {"models": sorted({m["name"] for m in installed if isinstance(m, dict) and isinstance(m.get("name"), str) and m["name"] in models})}

    @app.post("/v1/chat")
    async def chat(request: Request):
        try:
            data = Chat.model_validate_json(await authenticated(request))
        except ValidationError:
            raise HTTPException(422, "Invalid chat request") from None
        if data.model not in models:
            raise HTTPException(403, "Model not allowed")
        result = await upstream("POST", "/api/chat", {"model": data.model, "stream": False, "messages": [{"role": "system", "content": "You are a research-only assistant. Do not invent live data or claim trades were executed. Clearly identify uncertainty. No order tools are available."}, {"role": "user", "content": data.prompt}], "options": {"num_ctx": 2048, "num_predict": 512}, "keep_alive": "30s"})
        message = result.get("message")
        if result.get("done") is not True or not isinstance(message, dict) or not isinstance(message.get("content"), str):
            raise HTTPException(503, "Incomplete model response")
        return {"model": data.model, "text": message["content"], "scope": "research-only", "verifiedMarketData": False}
    return app


def from_env():
    return create_app(None, {x.strip() for x in os.environ["QF_AI_MODELS"].split(",") if x.strip()}, pairing_state=PairingState(os.environ["QF_AI_STATE_FILE"]))
