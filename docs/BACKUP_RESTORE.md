# Encrypted core backup and fresh-instance recovery

Requires age, Python 3, Docker Compose, OpenSSL and free temporary disk. Generate an age recipient key and keep its private identity safely offline. Do not upload the identity or database to the repository.

```sh
age-keygen -o quantflow-recovery-identity.txt
age-keygen -y quantflow-recovery-identity.txt
bash deploy.sh backup-core /safe/path/quantflow.age AGE_RECIPIENT
bash deploy.sh verify-backup /safe/path/quantflow.age /safe/path/identity.txt
```

Backup includes a transactional MySQL dump and the Trading Core's configuration and TLS keys, encrypted to the chosen age recipient. It excludes Redis sessions and AI server state/models. The staging directory is private and removed after completion; use a trusted host with sufficient protected temporary space. Retain multiple off-host backups. Run only during maintenance to avoid concurrent configuration or schema changes.

Restore only on a fresh host/project with no existing core configuration, volumes or containers:
```sh
bash deploy.sh restore-core /safe/path/quantflow.age /safe/path/identity.txt --confirm-new-instance
```

Only restore a backup you created and trust. Age encryption alone does not authenticate the author of the backup. Archive entries and config syntax are validated; restore creates no new live trading permission. Old broker tokens may be expired and must be reauthorized. Existing instances are deliberately refused instead of overwritten. If a restore is interrupted, retain the backup and inspect the partially created instance before retrying; do not blindly delete data. The CI drill uses a disposable GitHub runner, not the owner's servers.

Core recovery enforces an exact five-member regular-file archive, rejects duplicate members, sparse entries, links and traversal paths, and caps the SQL dump at 1 GiB. Configuration syntax, certificate chain, MySQL hostname and key matching are checked before restore. Empty optional TOTP/Telegram settings are accepted; a partially configured Telegram destination is rejected. The SQL dump remains trusted owner-generated content, not sandboxed arbitrary SQL. Verify backups before relying on them and rotate database certificates before expiry.

## Backup history in the dashboard

`bash deploy.sh backup-core` records each backup in the `backup_records` table (migration 041), and `verify-backup` records a verification when the Core stack is running. Each record holds only a sanitised file name, the size and the archive's SHA-256; nothing else about the archive or its contents. If recording fails, the backup itself still succeeds, and the script says so.

The Cluster page lists the history and flags it when no Core backup was taken in the last 7 days. The AI server has no database of its own, so `backup-ai.sh` backups are not listed.
