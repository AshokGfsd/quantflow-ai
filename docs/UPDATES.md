# Controlled application updates

The owner chooses an exact reviewed and CI-tested commit; no unattended upgrade from a moving main branch. On each separate role server:

```sh
bash deploy.sh check-update
bash deploy.sh update-core TESTED_COMMIT_SHA /safe/path/core-before-update.age AGE_RECIPIENT --approve-tested-release
bash deploy.sh update-ai TESTED_COMMIT_SHA /safe/path/ai-before-update.age AGE_RECIPIENT --approve-tested-release
```

Use only the corresponding command on that role's server. The script checks origin, fast-forward ancestry, clean checkout, role config, backup path and a local update lock. It stops the Core before taking a database backup; AI pairing state is snapshotted with SQLite's backup API. It switches to the exact target, rebuilds the role, runs a local health check and writes runtime/update-journal. Existing data volumes are retained. No live orders or automatic rearming occurs. Keep a separate off-host copy of each encrypted backup.

A failure deliberately stops the affected service and preserves the database instead of running old code against a potentially migrated schema. There is no automatic destructive schema downgrade. Review the journal and restore the pre-update core backup on a separate fresh instance using the prior tested commit, or forward-fix after reviewing migrations. The AI backup contains pairing state and config, not model weights. If the AI pairing state is lost, reinitialize the AI host, reinstall model weights from trusted sources and re-pair; restoring the AI backup in-place is not implemented. Do not blindly delete volumes. The process checks local health, not full broker or public HTTPS availability.

The policy tests exercise clean forward updates, downgrade refusal, unrelated branch refusal and dirty-tree refusal. Actual upgrade execution on owner servers has not been verified. All operations require GitHub credentials, Docker/Compose, age, curl, OpenSSL, flock and adequate disk.
