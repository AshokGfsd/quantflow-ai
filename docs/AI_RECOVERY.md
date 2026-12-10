# AI pairing disaster recovery

Use the existing encrypted AI configuration/SQLite backup with the new commands:

```bash
bash deploy.sh backup-ai /private/ai.age AGE_RECIPIENT
bash deploy.sh verify-ai-backup /private/ai.age /private/identity.txt
bash deploy.sh restore-ai /private/ai.age /private/identity.txt --confirm-new-instance
```

Restore requires a fresh AI host/project (no existing AI configuration, Compose containers or named volumes). It validates the exact two regular archive members, strict configuration allowlist, SQLite integrity and schema before creating configuration. Pairing credentials, pending pairing codes and replay records are revoked in the restored copy; generate a fresh code and re-pair Core. The original encrypted file is unchanged. It does not overwrite existing state, restore model weights or the research volume, or automatically activate an old model. A failed restore preserves created state for operator inspection; do not delete existing volumes to retry. CI tests the payload validation and key revocation; actual Compose restore drill requires an AI host. Keep the age private identity outside the server and test backups independently.
