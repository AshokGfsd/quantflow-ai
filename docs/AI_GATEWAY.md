# AI gateway (development only)

The gateway exposes GET /v1/models and POST /v1/chat, based on Ollama's official /api/tags and /api/chat APIs:
https://docs.ollama.com/api/chat
https://docs.ollama.com/api/tags

Install requirements into a virtual environment, and configure QF_AI_SHARED_KEY with a random secret of at least 32 bytes and QF_AI_MODELS with a comma-separated explicit allowlist of installed models. Do not commit these environment values. Run locally with:
```sh
uvicorn gateway:from_env --factory --host 127.0.0.1 --port 8000 --workers 1
```

The Node package ai-client signs exact request bytes. Do not put the key in the frontend. Signing protocol: HMAC-SHA256 over newline-separated method, path, Unix seconds, random 32-character lowercase hex nonce and lowercase SHA-256 digest of request body.

Only mock Ollama transport has been tested. The gateway supports no order tools, broker API or verified market data. The replay store is in memory, so do not publish publicly until durable nonce handling, pairing/rotation, rate limiting, TLS and proxy controls have been implemented and tested. The health endpoint reports gateway process readiness, not Ollama readiness. One worker is required. No actual model benchmark or production readiness claim.
