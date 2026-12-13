# Production recovery backup — 2026-12-13

Target: `lfdgjewypbhukjrtwsef` only. The Learning Journey migration
`20261212000000_learning_journey.sql` was **not deployed** during this work.
No hosted data, Storage objects, schema, permissions, or infrastructure were changed.

## Location and retention

All artifacts are outside Git, on this Mac:

- Backup directory:
  `/Users/station1/Library/Application Support/Langtify/backups/2026-12-13-learning-journey/production/`
- Separate encryption key:
  `/Users/station1/Library/Application Support/Langtify/backup-keys/2026-12-13-learning-journey/production.key`
- Verification receipt: `verification.json` in the backup directory.
- Recovery tools: `recovery-tools/` in the backup directory.

Created December 13, 2026. Retain until the owner explicitly authorizes removal;
there is no scheduled deletion. Directories are owner-only (`0700`) and files
owner-only (`0600`). The encryption key must remain separate from the artifacts.
Neither backups nor keys were uploaded to GitHub or any external backup service.
Do not copy these paths into a public support bundle or print decrypted contents.

## Capture and coverage

Database snapshot: **2026-12-13 06:38:39 UTC** (01:38:39 EST).
The supported IPv4 session pooler was used with `sslmode=verify-full` and the
Supabase CA. An explicit repeatable-read, read-only transaction exported a snapshot
shared with PostgreSQL 17 `pg_dump`. The complete custom-format dump did not exclude
Auth, Storage, private, application, or migration-history schemas.

Artifacts:

| Encrypted file                        | Contents                                                                                                                  |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `database.dump.enc`                   | Database schema, data, object ownership, ACLs, policies, triggers and migration history                                   |
| `roles.sql.enc`                       | Supported cluster roles, memberships and settings, without role passwords                                                 |
| `database-baseline.json.enc`          | Snapshot counts, row-content hashes, schema and permission comparisons                                                    |
| `storage.tar.enc`                     | Object bytes and manifest containing original bucket/path, object ID/version, full metadata, download headers and SHA-256 |
| `database-platform-metadata.json.enc` | Database-level ACL/settings, locale and sequence-counter verification baseline                                            |

Roles are cluster-global and sequence counters are nontransactional PostgreSQL
state. Roles were compared before/after capture. Database-level settings and
sequence counters were captured in a separate read-only check after the main
snapshot; these are not claimed to share its transactional boundary.

Storage bytes cannot share a PostgreSQL transaction. The object metadata was
checked against the database snapshot and again after download. Each object was
downloaded twice and checked for matching SHA-256, size and metadata ETag. The one
existing photo also matched its version-bound trusted byte attestation. Both
private bucket definitions were retained, including the currently empty avatar
bucket. No Storage upload, deletion or metadata edit was performed.

Artifacts use AES-256-CBC with PBKDF2-SHA256 (200,000 iterations) and a random
256-bit owner-controlled key. A separately derived HMAC-SHA256 key authenticates
each ciphertext. Recovery verifies HMAC and ciphertext SHA-256 before decryption,
then plaintext SHA-256. Persistent database dumps and photos are encrypted;
plaintext is processed in memory/pipes and the disposable database uses tmpfs.

## Verification

The database was restored into a separate local PostgreSQL container with
`--network none`, no published ports and no shared production connection. Its
original Supabase bootstrap role, ICU locale and extension versions/owners were
recreated before restoring the archive. No existing local Supabase database was
reset or overwritten.

Verified snapshot contents:

- 80 tables, with exact row counts and sorted row-content hashes.
- 1 Auth user, 1 profile, 1 submission, 1 permanent completed-concept record.
- 60 vocabulary concepts, 120 bilingual terms, 120 localized guidance rows.
- 33 product migrations through `20261020000000`.
- 2 private buckets; **1 object, 465,336 bytes**, with matching metadata and SHA-256.
- Schema, constraints/indexes, RLS, policies, triggers, function bodies/permissions,
  owners, default grants, role attributes and memberships.
- Effective anon/authenticated/service-role table and RPC permissions.

The restore comparison permits only ACL entry ordering/implicit owner defaults,
physical dropped-column ordinal gaps in two managed Auth tables, and redundant
AND parentheses in four unchanged photo-guidance CHECK constraints. Surviving
column order, types, defaults, nullability and permissions still match.

The archive did not reproduce the original ACLs on `graphql` and `graphql_public`.
The recovery script restores those exact captured grants before comparison; it
does not waive permission differences. Database-level grants/settings are restored
from their encrypted supplement. Production grants were never changed.

## Repeat the isolated recovery verification

Prerequisites: this Mac user account, the separate key, Python 3, OpenSSL and Docker
Desktop. The tested image is `public.ecr.aws/supabase/postgres:17.6.1.167`. It is
PostgreSQL 17, matching the source major version (source server: 17.11). Keep the
image available locally; the recovery receipt records the tested environment.

Run from a trusted local terminal without shell tracing:

```sh
python3 "$HOME/Library/Application Support/Langtify/backups/2026-12-13-learning-journey/production/recovery-tools/restore.py"
```

The script authenticates/decrypts the artifacts, creates only the dedicated
`langtify-production-recovery-20261213` container, restores the database and exact
captured supplemental grants, then compares schema, permissions, data, sequence
values and Storage archive bytes/metadata. It refuses to reuse an existing
container with that name. It requires no hosted credentials and makes no hosted
connections. Read the counts-only terminal result and `verification.json`.
Stop if any comparison fails; do not bypass it or overwrite another database.
Private diagnostics, if created, must stay owner-only and must not be pasted into
logs or support tickets: restore errors can contain database content.

After verification, inspect that exact container's identity, network and mounts:

```sh
docker inspect --format '{{.Name}} {{.Config.Image}} {{.HostConfig.NetworkMode}} {{json .HostConfig.Tmpfs}}' langtify-production-recovery-20261213
```

Only after confirming it is this disposable, network-isolated recovery container,
remove it to release its plaintext tmpfs database:

```sh
docker rm -f langtify-production-recovery-20261213
```

This is a **local restore rehearsal**, not a command to overwrite Production.
Actual hosted recovery needs a separately approved maintenance plan and a compatible
Supabase destination. Managed roles/extensions must be handled using supported
provider procedures; never run this self-hosted bootstrap script against a hosted
project. Prefer a forward corrective migration when appropriate instead of
restoring the entire database and losing newer user activity.

## Storage recovery and limitations

The encrypted Storage manifest preserves the original paths, metadata and object
bytes. Their integrity was verified against the restored database, but an upload
into a running replacement Storage service was **not** tested. The isolated
container runs PostgreSQL only, with network access disabled.

Langtify binds trusted photos to Storage object IDs, versions and hashes. A normal
re-upload may create a new identity/version, and the existing guards deliberately
prevent arbitrary changes to completed-photo metadata. Do not blindly upsert files,
manually edit `storage.objects`, disable guards, or assume byte restoration alone
restores signing eligibility. A full Storage disaster recovery must preserve the
provider's object mapping or use a separately reviewed re-upload/re-attestation
procedure on an isolated destination, with Supabase assistance where necessary.
The backup provides the bytes, metadata and trusted evidence needed for that work.

Other limits:

- This is a logical snapshot, not WAL/PITR or a continuous backup service.
- Role passwords, provider-managed JWT/signing keys, OAuth/SMTP settings, Edge
  Function deployments/secrets and Render/EAS configuration are not recovered by
  a database dump. Auth table records are included; platform service configuration
  remains a separate recovery responsibility. Vault contains zero secret rows.
- No provider-native restore point or automatic backup availability is assumed.
- This is one local encrypted copy, not off-device disaster protection. Losing
  this Mac or the encryption key may make recovery impossible. No external copy
  was made.
- Normal user activity after the snapshot is not covered. Recheck freshness and
  migration drift immediately before any later Production deployment.

The fresh database restore and Storage-byte verification satisfy the backup
prerequisite for the additive Learning Journey migration, which does not change
Storage. Deployment still requires its scoped preflight and postflight checks.
No deployment authorization was exercised in this backup task.

## Supported-method references

- [Supabase database backups and Storage limitations](https://supabase.com/docs/guides/platform/backups)
- [Supabase backup/restore guidance](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore)
- [Supported Postgres connection methods](https://supabase.com/docs/guides/database/connecting-to-postgres)
- [PostgreSQL 17 pg_dump and exported snapshots](https://www.postgresql.org/docs/17/app-pgdump.html)
