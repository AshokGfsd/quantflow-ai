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
