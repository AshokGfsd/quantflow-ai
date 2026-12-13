# Cluster

**Administration → Cluster** shows both servers and the link between them. It is read-only.

## Heartbeat

- **Polling:** Trading Core calls `GET /v1/node-status` on the AI server every 30 seconds over the signed link and times the round trip. **Check AI server now** sends one immediately.
- **States:**
  - **Healthy:** the last heartbeat answered.
  - **Missing heartbeats:** answered before, but the latest failed.
  - **Unreachable:** failing, with no answer for 90 seconds or more.
  - **No recent heartbeat:** nothing for 90 seconds or more, with no failure recorded.
  - **Waiting:** just started.
  - **Not configured:** no AI origin is set.
- **History:** the last 30 heartbeats are shown as green or red bars.
- **Alerts:** come from the existing health watcher (`AI_SERVER_DOWN` / `AI_SERVER_RESTORED`); the cluster page doesn't send its own.

Paper trading and risk controls run on Core and keep working when the AI server is down.

## What each server reports

| | Trading Core | AI server |
| --- | --- | --- |
| CPU | Cores and load average | Cores, load average and CPU use over a 0.2-second sample |
| Memory | Free and total, plus the process and container use | Free and total host memory |
| Disk | Free and total at `/` | Free and total where the gateway keeps its state |
| Uptime | Server and process | Server and gateway |
| Version | Core build commit and Node.js | Gateway build commit and Ollama version |
| Jobs | | Each lane's running job, queue, completed and turned-away counts (see [AI_GATEWAY.md](AI_GATEWAY.md#job-queues)) |

The AI server never sends prompts, answers, keys or model files in this status.

## Versions

`deploy.sh` (and so `update.sh`) passes the current git commit into both images as `QF_BUILD_COMMIT`. The page warns when Core and the AI server run different commits. Images built some other way report `unknown`.

## API

`GET /api/cluster` returns the snapshot; `POST /api/cluster/heartbeat` with `{}` checks now.

## Maintenance

From **AI server maintenance** on the Cluster page:

| Button | What happens | Confirmation |
| --- | --- | --- |
| Reconnect | Sends a heartbeat immediately and refreshes the page. | None |
| Free model memory | The gateway unloads every loaded allowlisted model. The next answer is slower while a model loads again. | `FREE_AI_MODEL_MEMORY` |
| Restart AI gateway | The gateway answers, then exits. Docker's `restart: unless-stopped` starts it again, usually within 30 seconds. Download progress and job counts reset; pairing, nonces, settings and benchmarks are kept in its state file. | `RESTART_AI_GATEWAY` |

- **Busy:** both actions are refused (409) while any job is running or waiting, or a model download is in progress.
- **Signing:** they travel over the signed link like everything else, and each is logged as an `AI_SERVER_MAINTENANCE` event.
- **Limits:** Core cannot restart Ollama or the host. The gateway has no Docker access, by design.

**Updates** run on the AI server itself, because `update.sh` takes an encrypted backup, checks the target commit against the release policy and can roll back. Trading Core cannot change software on another server. **Update the AI server** shows the command with Core's own commit filled in, so both servers end up on the same release.

## Stored health and availability

Every heartbeat is stored, so the page can show availability over time and not only the latest state:
- `server_nodes`: each server's latest state, when it was last seen, and a summary of its version, CPU, memory, disk and uptime.
- `service_health`: one row per heartbeat, kept 7 days.

The page shows each server's availability over 24 hours and 7 days, with the median and 95th-percentile round trip. The Trading Core records itself on every heartbeat while it runs (migration 041).
