# Account deletion ledger setup

Account deletion is gated by a private R2 create-once intent ledger. The Worker uses the `DELETE_LEDGER` binding before anonymizing a user in D1. If this binding is unavailable, deletion intentionally fails closed.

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
- If the ledger write fails, the D1 anonymization transaction is not started.
- If the D1 transaction conflicts after the ledger intent was written, the intent remains and the retry reuses the create-once entry.
- Keep the bucket private and avoid exporting its objects into public repository artifacts.
