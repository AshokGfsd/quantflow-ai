# Database TLS certificate rotation

The original CA signing key is intentionally discarded. Rotation therefore replaces both the CA and MySQL server certificate; it is not an in-place leaf renewal. Schedule downtime, disarm automated paper work, verify enough disk space and keep the age identity offline. On the Core host only:

```sh
openssl x509 -in runtime/core/tls/server-cert.pem -noout -enddate
bash deploy.sh rotate-db-tls /private/pre-rotation.age AGE_RECIPIENT --confirm-maintenance
```

The command requires running Core/MySQL and an unused backup destination. It generates and validates a new CA and hostname-bound server leaf in private staging, obtains the shared update lock, stops Core, creates an encrypted transactional backup, stops MySQL, refreshes its TLS volume and recreates MySQL and Core with the existing data and Redis volumes. No volume deletion, migration rollback or live authorization. It checks authenticated-dependency readiness and host verification before success. On failure Core is stopped and the staging directory and journal are retained for operator review; the encrypted pre-rotation backup is preserved. No silent rollback or automatic rearm. The existing Redis session may remain valid across rotation, so this is not a credential-revocation operation.

The smoke CI exercises certificate fingerprint change, post-rotation account continuity, encrypted backup verification and subsequent fresh restore. Actual Instabox maintenance and public forwarding still require operator verification. Do not run concurrently with direct Compose commands, backup, or another maintenance operation.
