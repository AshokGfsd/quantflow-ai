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

## Conversation history

`/v1/chat` and `/v1/context-chat` accept an optional `history` array of earlier turns, oldest first. Each turn is `{"role": "user" | "assistant", "content": "..."}`. There can be at most 12 turns, each up to 4,000 characters, totalling at most 16,000 UTF-8 bytes. The gateway puts them between the system instruction (and, for context chat, the read-only snapshot) and the new question. It enlarges the model context when history is present: `num_ctx` 4096 for chat, 8192 for context chat. A `system` role or any extra field is refused with 422.

The AI Workspace's **Remember this conversation** option, on by default, sends up to the last six exchanges that fit those limits. When it is off, or the chat is new, no `history` field is sent.

**Update order:** update the AI server before Trading Core. An older gateway refuses requests that carry `history`.
