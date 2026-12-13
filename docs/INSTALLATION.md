# Installation — development deployment

Use Debian/Linux with Docker Engine, Docker Compose v2, OpenSSL and access to your private GitHub repository. Run bash deploy.sh on each machine; choose Trading Core on server 1 and AI Intelligence on server 2. The script detects basic resources, provisions secrets and TLS database certificates, and builds the role-specific images. Re-running preserves named volumes and existing secrets. The two servers use no VPN. Internal MySQL and Redis are not published. Ollama listens only in the AI gateway's shared container namespace. Only loopback host ports 4000 and 8000 are mapped.

The current installer requires Docker to be installed in advance, and does not automatically alter firewall or public port publishing. Configure the Instabox HTTPS forwarding/reverse proxy to the local gateway, validate its host and TLS behavior, and verify authentication before exposure. Do not publish plaintext HTTP. QF_ORIGIN and QF_AI_ORIGIN are configured on first install; changing them is an operator configuration change, not a browser request. The MySQL CA private key is discarded after issuing the server certificate; certificate rotation uses a separately approved maintenance command described in [database TLS rotation](DB_TLS_ROTATION.md). Runtime credentials cannot perform DDL, but broad DML permissions remain and require further least-privilege review. Docker Compose init scripts apply only to a new MySQL data volume. Never delete volumes as a fix.

AI: select allowed model tags at install, then run bash deploy.sh model-pull TAG after verifying model size and actual hardware. Run bash deploy.sh pair-code and paste the code in AI Workspace. Use bash deploy.sh revoke for remote revocation. Session state can use Redis with expiry and revocation; ledger remains MySQL. Image tags and transitive npm dependencies are not yet fully pinned to digests/lockfiles. This is a development installer, not a completed production release. Encrypted backup and fresh-instance restore commands are available and exercised in CI; see [backup/restore](BACKUP_RESTORE.md). Scheduled off-host backup rotation, upgrade/rollback, actual Instabox port forwarding and live broker compliance are not implemented or verified.

## Configuration files

The installer writes `runtime/core/config.env` on Core and `runtime/ai/config.env` on the AI server, generating every password and key. [`.env.example`](../.env.example) explains each setting, including optional ones (authenticator code, Telegram alerts, AI memory limits). After editing a config.env, run `bash deploy.sh core` or `bash deploy.sh ai` again to apply it; the existing file is kept.

## Verify your deployment

After installation and HTTPS forwarding setup, run `bash deploy.sh verify-core` on Core and `bash deploy.sh verify-ai --public-origin https://YOUR-AI-HOST` on AI. Python 3 is required. The check inspects actual running containers and requires the expected loopback-only published port mappings, verifies local health/readiness and a 401 from an unauthenticated protected endpoint. Core automatically tests its configured HTTPS origin if present; AI needs the explicit public origin. Public requests verify TLS certificates and refuse redirects, and Core also checks HSTS. It does not send credentials or certify pairing, model performance, optional worker availability, broker permissions or external firewall behavior. Public checks may need to be performed from a separate network if the host cannot reach its own forwarding URL. Do not expose database or Ollama ports to fix a failed check.

## Installer menu and options

Run `./deploy.sh` without arguments for the menu:

```text
1. Install Trading Core Server      6. Generate Server Pairing Code
2. Install AI Intelligence Server   7. Backup Application
3. Update Existing Installation     8. Restore Application
4. Run System Diagnostics           9. View Service Logs
5. Restart Services                10. Uninstall Application
```

Each entry runs one of the commands below, so everything can also be scripted.

**Before installing**, the installer:
- reports the OS, architecture, CPUs, memory and free disk;
- checks that this user can run Docker, or has root or sudo to install it;
- checks that Docker Hub and GitHub are reachable (a warning, since cached images still work);
- refuses to start when the Core or gateway port is used by another program.

It never opens firewall ports.

**Docker:** when Docker is missing, the installer offers to install Docker Engine and the Compose plugin from Docker's official apt repository (Debian and Ubuntu). Use `--install-docker` to do it without the question, or `./deploy.sh install-docker` on its own. Other systems get the link to Docker's instructions.

**Unattended install:**

```bash
./deploy.sh core --yes --origin https://trade.example.com --ai-origin https://ai.example.com --password-file /root/qf-admin-password   # file mode 600
./deploy.sh ai --yes --models qwen3.5:4b
```

The password is only read from a file, never from the command line. Running the installer again keeps the existing configuration, secrets and data.

**Installation report:** after each install, `runtime/<role>/install-report.txt` records:
- the date, commit and system;
- the Docker and Compose versions;
- the container states;
- the local address and the next step.

It contains no secrets. Show it again with `./deploy.sh report`. `./deploy.sh diagnostics` repeats the checks and calls the health endpoints, and `./deploy.sh ports` checks the ports.

**Uninstall:** `./deploy.sh uninstall` stops and removes the containers and locally built images, and keeps the databases and `runtime/`. `./deploy.sh uninstall --delete-data` also deletes them, after you type `DELETE-QUANTFLOW-core` (or `-ai`). Take a backup first.

**Rollback after an update:** `update-core` and `update-ai` record the previous commit and the pre-update backup in `runtime/update-journal`.
- `./deploy.sh rollback ai --confirm-rollback` returns the AI server to the previous commit.
- `./deploy.sh rollback core IDENTITY SAFETY.age AGE_RECIPIENT --confirm-rollback` first takes a safety backup of the current state, then:
  - if the database schema is the same at both commits, it switches the code back;
  - if the update added migrations, it moves the current configuration aside (`runtime/core.before-rollback-*`) and restores the pre-update backup into a fresh instance at the previous commit.

**Private repository access:** `./deploy.sh setup-deploy-key` creates a dedicated ed25519 key in `~/.ssh/quantflow_deploy_ed25519` and points this checkout's `origin` at GitHub over SSH, using that key only for this repository. It then prints the public key to add under GitHub → Settings → Deploy keys, without write access. No credential is stored in the repository.
