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

## Downloading and removing models

`POST /v1/model-control` also accepts `pull` and `remove`, for allowlisted models only (`QF_AI_MODELS`):

- **`pull`** starts a background download from the model service and returns at once. Only one download runs at a time; a second gets 409. `GET /v1/model-status` reports progress under `download` (`state` `RUNNING`, `SUCCEEDED` or `FAILED`; `status`, `completed` and `total` bytes; a generic `error`). A download is stopped after 2 hours. Model-service error text is not passed on.
- **`remove`** deletes the model. It returns 404 if the model is not installed, and 409 while that model is downloading.

The AI Workspace's **Model manager** lists every allowlisted model with Download, Load or Unload, Benchmark and Remove (removal asks for confirmation). It refreshes progress every 2 seconds while a download runs. The gateway cannot see the model volume's free space, so check the model's size against the AI server's disk (`df -h`) before downloading.

### Benchmarks

**Benchmark** runs four fixed probes on the AI server, with temperature 0, and finishes within 60 seconds:

| Probe | Result |
| --- | --- |
| Speed | Tokens per second, load time, prompt time, total time; memory in use from Ollama's `/api/ps` |
| JSON trade signal | Pass only if the reply is exactly `decision` (BUY, SELL or HOLD), `confidence` (0 to 1) and `reason` |
| Tamil | Share of the answer's letters in Tamil script |
| Arithmetic | Pass only if 1,250 paise is answered as 12.50 |

A probe that runs out of time shows "Not run". The last result per model is saved in the AI server's state file, returned in `/v1/model-status` under `benchmarks`, and shown in the Model manager, fastest first. These probes compare models on this hardware; they don't measure trading skill.

## Prompt-injection defences

The local model has no tools and cannot place orders, so injected text cannot act directly. These layers keep data from being read as instructions, and surface it when it happens. The code is in `services/ai-intelligence/untrusted.py`.

- **Fenced snapshot:** the read-only context snapshot is sent between `BEGIN_UNTRUSTED_SNAPSHOT_<token>` and `END_UNTRUSTED_SNAPSHOT_<token>`. The token is random per request and checked not to occur in the data, so the data cannot close the fence. The system instruction names the exact boundary and says everything inside is data.
- **Cleaning:** control characters, zero-width characters and text-direction overrides are stripped from snapshot strings and from conversation history.
- **Instruction detection:** snapshot strings that look like instructions ("ignore previous instructions", fake `<system>` tags, "place an order", "reveal the key" and similar) are counted. The model is told to treat them as data. The response carries `untrustedInstructionsDetected`, and the AI Workspace shows a notice.
- **Answer check:** an answer claiming a trade was placed or executed gets `outputWarnings: ["CLAIMS_TRADE_ACTION"]`, and the AI Workspace warns that the AI cannot place orders.
- **Unchanged:** answers render as plain text (no HTML or markdown links), strategy drafts are schema-validated, and Core accepts only the known warning codes.

Detection is heuristic. It flags common patterns and is not proof that text is safe. Run any future source of outside text (news, filings) through `fenced` and `instruction_signals` before it reaches a model.

## Model settings

`POST /v1/model-settings` sets, for one allowlisted model, `contextLength` (1,024–32,768 tokens), `maxTokens` (64–2,048 reply tokens) and `timeoutSeconds` (10–60). `null` keeps the default; all three `null` clears the model's settings. They are stored in the gateway's SQLite state file, so they survive restarts and are included in AI backups. `GET /v1/model-status` returns them under `settings`.

- **Defaults:** chat uses 2,048 tokens of context (4,096 with history), context chat 4,096 (8,192 with history), strategy drafts 4,096. A set `contextLength` replaces these for that model in every endpoint, and `maxTokens` replaces the reply limit.
- **Timeouts:** Core waits at most 70 seconds for an answer, so with a fallback model the primary gets at most 30 seconds and the fallback at most 30.
- **Where to set them:** AI Workspace → Model manager → Model settings. Larger contexts use more memory, so check the AI server's free RAM first.

## Streamed replies

`/v1/chat` and `/v1/context-chat` accept `"stream": true`. They then answer with `application/x-ndjson`, one JSON event per line:

| Event | Fields |
| --- | --- |
| `meta` | `model`, `requestedModel`, `fallbackUsed`, sent with the first token |
| `delta` | `text`, the next piece of the answer |
| `done` | `outputWarnings`, plus `contextUsed` and `untrustedInstructionsDetected` for context chat |
| `error` | `error`, a generic reason. The stream ends here. |

- **Fallback:** the fallback model is tried only if the primary fails before its first token. A stream cut off after the first token ends with `error` "Answer interrupted; it may be incomplete".
- **Limits:** the same timeouts as non-streamed chat, answers up to 256 KiB, lines up to 64 KiB.
- **Core:** `POST /api/ai/chat-stream` (same fields as `/api/ai/chat`, plus `contextScope` and `confirmation` for a snapshot). Core validates every event, drops unknown types and models, and passes the events to the browser, prefixed with a `context` event when a snapshot was sent. Errors before streaming starts are ordinary JSON errors. Closing the page stops the request to the AI server.
- **Screen:** the AI Workspace shows the answer as it is written, with a **Stop** button. A stopped or interrupted answer is kept, with a note that it may be incomplete.
- **Proxies:** both sides send `X-Accel-Buffering: no`. If answers still arrive all at once, a proxy in front of Core or the AI server is buffering responses.

## Job queues

The AI server has three lanes, each running one job at a time: **model answers** (Ollama), the **research worker** and the **sentiment worker**. A job that finds its lane busy waits in line instead of failing at once:

| Lane | Order | Longest wait |
| --- | --- | --- |
| Model answers | chat, then strategy and load/unload/remove, then benchmark | 10 s for chat (counted inside the answer's time limit), 8 s for strategy and model actions, 5 s for a benchmark |
| Research worker | status reads, then imports and training | 2 s (Core waits 15 s in total) |
| Sentiment worker | status, then classification | 8 s |

At most 4 jobs wait per lane. A fuller queue, or a wait that runs out, returns 429 "AI worker busy", as before. Model inventory reads don't wait behind a running answer, so the Model manager stays usable during a long reply.

**Memory checks**, done before a job starts:

- **Models:** a model that isn't loaded needs its size plus 10%, plus a reserve, in free host memory. Idle loaded models count as free, because Ollama keeps one model loaded and unloads the idle one. A model bigger than the model service's memory limit is refused outright. When the primary model doesn't fit, the fallback model is tried.
- **Training and sentiment:** training and candidate runs need 1 GiB free, and sentiment classification needs 1.5 GiB.

If host memory can't be read, the job runs as before. Defaults can be changed in the AI server's environment:

| Variable | Default | Meaning |
| --- | --- | --- |
| `QF_MEMORY_RESERVE_MB` | 512 | Kept free for the system when loading a model |
| `QF_OLLAMA_MEMORY_MB` | 5120 | The ollama service's `mem_limit` in `docker-compose.ai.yml`; change both together |
| `QF_TRAIN_MIN_FREE_MB` | 1024 | Free memory needed to start training |
| `QF_SENTIMENT_MIN_FREE_MB` | 1536 | Free memory needed to classify news |

`/v1/model-status` returns `jobs`: what each lane is running and what is waiting, completed and turned-away counts since restart, host memory, load average and CPU count. The Model manager shows this as **AI server work**.
