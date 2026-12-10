# Offline research data recovery

Stop the research worker on the AI host before backing up, verifying or restoring its persistent research volume. Keep Ollama running because the research container shares its private network namespace. Use the built research image and sufficient private temporary disk space (up to 1 GiB per decrypted payload).

```bash
bash deploy.sh research-disable
bash deploy.sh backup-research /private/research.age AGE_RECIPIENT
bash deploy.sh verify-research-backup /private/research.age /private/identity.txt
# On a separate, empty research volume:
bash deploy.sh restore-research /private/research.age /private/identity.txt --confirm-empty-research-volume
```

The offline backup checkpoints DuckDB and includes candles, training jobs, native LightGBM artifacts and the latest monitoring report, subject to strict file and total size bounds. It excludes active model approval, incomplete dot-prefixed temporary artifacts, Ollama/FinBERT weights and pairing credentials (use separate AI pairing recovery). Each file has a manifest digest; recovery accepts only allowlisted regular paths, verifies the digests, opens DuckDB read-only and checks native artifact integrity and job/report binding. Existing data is never overwritten. Restored jobs that were interrupted remain subject to the worker's restart reconciliation; model approval requires a new explicit review. Do not start or update the research worker concurrently with these commands. CI validates a real DuckDB backup/restore fixture; actual container-level encrypted recovery and production data recovery drills still require an AI host.
