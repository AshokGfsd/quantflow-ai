# Vulnerability scanning

The `security-scan` CI job runs on every push and pull request:

| Step | Fails the build on |
| --- | --- |
| `npm audit --omit=dev --audit-level=high` | Any high or critical advisory in production npm dependencies |
| `scripts/security_audit.py` (pip-audit 2.10.1) | Any known advisory in `services/ai-intelligence`, `services/ml-engine` and `services/historical-archive` requirements, or in packages pinned inline in `infrastructure/Dockerfile.sentiment`, unless it is a documented exception that hasn't expired |
| Trivy 0.76.2 (pinned image) on the **Core** and **AI gateway** images built from this commit | A **fixable critical** vulnerability. Fixable high and critical findings are listed in the log for review |
| Trivy on the upstream `python:3.12-slim` (research and sentiment base), `mysql:8.4` and `redis:7.4-alpine` images | Nothing: findings are listed so the tags can be bumped, since we can't patch those images ourselves |

`ollama/ollama:latest` isn't scanned in CI because of its size. Scan it on the AI server with the same Trivy command before updating.

The Core runtime image removes npm, npx and corepack, which the running service never uses. The base `node:22-bookworm-slim` image ships npm with its own bundled packages; in December 2026 one of them, `cross-spawn` 7.0.6, had a fixable critical advisory (CVE-2026-137199, command injection on Windows). It never applied to a Linux container, but removing npm from the image takes that whole class of findings away.

## Fixed in this change

The AI gateway's FastAPI 0.128.2 brought in Starlette 0.50.0, which has advisories on how it rebuilds the request URL (Host header and path) and two others. That matters for a gateway that signs requests by path. The gateway now pins **FastAPI 0.168.0 and Starlette 1.10.0**, and all gateway tests pass on them.

## Documented exceptions

The sentiment worker pins `torch==2.9.1` and `transformers==4.57.3`, which have advisories. The worker loads one owner-provisioned FinBERT checkpoint from a read-only directory (`./runtime/ai/finbert:/model:ro`) with `local_files_only=True`, `trust_remote_code=False` and `use_safetensors=True`. It never calls `torch.load`, `Trainer`, `save_pretrained`, X-CLIP or LightGlue conversion, `load_custom_generate` or the hub.

Each advisory is listed in `ACCEPTED` in `scripts/security_audit.py` with the reason it doesn't apply. The exceptions expire on **31 March 2027**: after that the job fails until they are reviewed. Upgrading to transformers 5 is a major release and needs a check against the real FinBERT weights, so it is a separate task.

## Running locally

```bash
npm audit --omit=dev --audit-level=high
python -m pip install pip-audit==2.10.1 && python scripts/security_audit.py
docker build -f infrastructure/Dockerfile.core -t quantflow-core-scan .
docker run --rm -v /var/run/docker.sock:/var/run/docker.sock aquasec/trivy:0.76.2 image --scanners vuln --severity HIGH,CRITICAL --ignore-unfixed quantflow-core-scan
```
