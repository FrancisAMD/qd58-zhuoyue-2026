# Account deletion ledger setup

Account deletion is gated by a private R2 create-once intent ledger. The Worker writes the deletion intent before it archives and physically purges the user row in D1. If this binding is unavailable, deletion intentionally fails closed.

## Cloudflare setup

1. In Cloudflare R2, create a private bucket named **`qd58-account-deletion-ledger`** in the same account as the Worker.
2. Do not enable public access. The ledger contains pseudonymous user identifiers and deletion timestamps.
3. The Worker binding is defined in `backend/wrangler.toml` as `DELETE_LEDGER`.
4. From the backend directory, run `npx wrangler deploy` to deploy the updated configuration.
5. Confirm the deployment's bindings list includes `DELETE_LEDGER`, then test account deletion using a test account (including leadership preflight, SMS, password, DELETE confirmation and post-delete login/session checks).

## Encrypted account archives

The shared self-service / administrator deletion service writes the encrypted profile archive into the existing `D1_BACKUPS` bucket under `account-archives/v1/`. No additional R2 bucket is needed. The archive is encrypted with an HKDF-derived AES-256-GCM key separated from the D1 backup encryption subkeys; password hashes, Session rows, OTP codes and auth-version values are excluded. The archive retention defaults to 30 days and can be set with `ACCOUNT_ARCHIVE_RETENTION_DAYS` (7–365).

## Recovery and safety

- Do not remove the ledger write as a shortcut; the independent intent is required to prevent deleted personal data being resurrected by restoring an older D1 backup.
- If the ledger write fails, the D1 archive-and-purge transaction is not started.
- If the D1 transaction conflicts after the ledger intent was written, the intent remains and the retry reuses the create-once entry.
- Keep the bucket private and avoid exporting its objects into public repository artifacts.

## Guard table and migration 0020

`backend/migrations/0020_account_archive_and_purge.sql` creates `account_deletion_guard`, which exists only inside the single D1 batch that physically removes a user, and two triggers:

- `users_delete_requires_archive_context` — `DELETE FROM users` aborts with `account_deletion_archive_context_required` unless a guard row for that user exists in the same transaction.
- `account_deletion_guard_requires_user_purged` — the guard row cannot be removed while the user row still exists.

Together they make "purged without an archive" and "archived but still present in D1" impossible at the database level. The migration also purges legacy anonymized tombstones, so the active database keeps no deleted-user rows.

## Troubleshooting error codes

| Error code | HTTP | Meaning | Action |
| --- | --- | --- | --- |
| `deletion_ledger_binding_missing` | 503 | `DELETE_LEDGER` binding is absent | Fix the binding in `backend/wrangler.toml` and redeploy |
| `deletion_ledger_unavailable` | 503 | R2 read/write failure on the ledger bucket | Check bucket availability; objects are create-once |
| `deletion_ledger_corrupt` | 500 | Stored intent failed structural / hash validation | Inspect the object manually; do not hand-edit it |
| `account_archive_key_invalid` | 503 | `BACKUP_MASTER_KEY_V1` is not 64 hex characters or 32-byte Base64 | Correct the Worker Secret; it must match the GitHub Actions backup key |
| `account_archive_schema_unavailable` | 503 | D1 reports `no such table: account_deletion_guard` or the abort message from its trigger | Migration 0020 is not applied in that environment: run `wrangler d1 migrations apply` before deploying the Worker |
| `account_archive_storage_unavailable` | 503 | `D1_BACKUPS` binding missing or R2 put failed | Check the backup bucket binding and permissions |
| `account_archive_too_large` | 413 | More than 5000 audit rows or archive above 4 MiB | Handle manually as an organizer |
| `account_delete_conflict` / `account_archive_conflict` | 409 | D1 transaction conflict, or profile changed after a failed attempt | Retry; repeated conflicts need a manual comparison with the archive |
| `account_delete_failed` | 500 | Unclassified failure (for example a query that no longer matches the schema) | Read the Worker log line `Account deletion failed` for the stage and message |
