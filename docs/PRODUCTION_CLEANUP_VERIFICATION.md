# Production cleanup verification — prepared 2026-12-07

**Procedure only. No Production fixtures, deletes, migrations or test pings executed.**
Target exclusively `lfdgjewypbhukjrtwsef`. The owner reports the Render worker's first
run succeeded with zero photos/avatars claimed. That is useful connectivity evidence,
not yet proof of real object removal, queue finalization or alert delivery.

## Read-only findings

- Project: Langtify Production, `ACTIVE_HEALTHY`.
- Zero Auth users, submission/avatar records, objects in the two app buckets, and
  cleanup queue entries at inspection. Recheck immediately before any future test.
- `challenge-submissions`: private, JPEG only, 5 MiB limit. `profile-avatars`:
  private, JPEG only, 1 MiB limit.
- Both Storage deletion guards and photo/avatar cascade queue triggers are enabled.
  Eleven cleanup/guard/retirement function definitions match the local database exactly.
- Both claim/finalize pairs are SECURITY DEFINER with empty search paths;
  `service_role` can execute, `anon` and `authenticated` cannot.
- All 28 checked effective table privileges for anon/authenticated on the two queues
  are denied. Avatar queue RLS is enabled;
  photo queue RLS is not enabled, consistent with its existing private-schema/grant
  design, not a new drift. Do not describe both queues as RLS-enabled.
- Production has 33 tracked migrations, through `20261020000000`. Both
  `20261012000000_account_deletion` and deferred
  `20261003000000_storage_cleanup_coordination` are absent.
  `delete_my_account()` and its Auth erasure trigger are absent.
- Auth `sessions.not_after`, `flow_state.user_id` and `linking_target_id` exist.
  The proposed `postgres` migration owner has the required checked Auth DELETE/SELECT
  privileges. Both photo/avatar authority functions are ACTIVE version 2 with JWT
  gateway verification enabled; successful fixture finalization is not yet tested.
- Backup API: no listed physical backups, PITR disabled. `walg_enabled=true`
  is not evidence of an available/restorable backup. Historical October backup
  receipts do not establish a current pre-migration recovery point.

Render service URL/run evidence and Healthchecks dashboard status/last-ping times
were requested. They have not been independently inspected in this pass. Do not
share ping URLs, secrets, raw headers or account session tokens in a report.

## Gate A — approval for disposable cleanup fixtures only

This can be tested **before** deploying account deletion, using existing owner
photo-deletion and avatar-removal RPCs. Approval must cover creating exactly two
new disposable Auth accounts, four synthetic JPEG uploads (one photo and one avatar
per account), guard-denial probes against those files, owner deletion requests,
Render's removal of those files, and eventual removal of the two disposable users.
It does not approve a migration, changes to other users, failure injection in
Production, credential rotation or changes to scheduling.

1. Record the deployed Render commit, job ID, schedule and run ID. Confirm only one
   Production scheduler and no active run. Keep auto-deploy off. Verify both monitors
   are active hourly UTC checks with ten-minute grace and alert recipients.
2. Recheck project ref, migration list/hash, guards, grants and aggregate baseline.
   For this first test, require the observed **zero real users/objects/queues** to
   remain true. Use a closed pilot window with no other signups or client activity.
   Stop before fixture writes if that changes. The worker claims globally; there
   is no fixture-only mode. If concurrent unrelated work cannot be excluded, this
   procedure cannot promise fixture-only deletion and must not be triggered.
3. Generate a unique run UUID and create disposable accounts A and B with random
   passwords and reserved `.test` email addresses through trusted Auth Admin tooling
   (`email_confirm: true`, no email delivery). Never choose existing users by name or
   email prefix. Record only the newly returned UUIDs in an owner-only, outside-repo
   fixture ledger. Every later operation must assert an exact ledger UUID/ID/path
   and its ownership. Keep credentials in memory or protected operator storage.
4. Sign both accounts in normally. Resolve actual active `en`/`fr` language UUIDs
   read-only; do not reuse local seed UUIDs. Complete onboarding at B1/UTC, generate
   each account's challenge, and use an owned assignment returned by the RPC.
   Stop on shortage; do not change vocabulary or dates to make the test pass.
5. For each account, call `reserve_submission({assignment_id})` and
   `reserve_profile_avatar({request_id})`. Upload a metadata-stripped synthetic JPEG
   to each exact returned path through the Storage API as its owner, no upsert and
   no custom metadata. Keep photos private. Avatar paths are reservation UUIDs,
   **not user-ID prefixes**. Record IDs, object versions and fixture hashes privately.
6. Before finalization, attempt service Storage removal only for these pending
   fixture paths: both guards must reject it and the objects must remain. Finalize
   through `photo-authority` (`action: finalize`, `submissionId`, `visibility: private`)
   and `avatar-authority` (`action: finalize`, `avatarId`) using the owner's JWT.
   Repeat guarded removal probes for completed/current fixtures. An unexpected
   successful removal is a security failure: stop and report, never disable a guard
   or repair metadata directly.
7. Check cross-account isolation using B against A's fixture IDs. Photo deletion
   must be denied; avatar compare-and-remove may return a no-op, but A's avatar must
   remain current. Never supply an ID belonging to a real person.
8. As A, call only `begin_submission_deletion({submission_id})` and
   `remove_profile_avatar({expected_avatar_id})`. **Do not use the mobile deletion
   helper or manually call Storage.remove/finalize now**: Render must do that work.
   Verify the photo is `deleting`, the avatar is `retired` with a durable queue row,
   and both objects still exist. Photo deletion intent is queued by the next claim;
   do not incorrectly require a photo queue row immediately after the owner RPC.
   B's completed/current fixtures remain the protected controls.
9. Await the next normal hourly run. Do not run the CLI adapters locally against
   Production, issue independent claim RPCs, or press Trigger Run while a run is
   active. A separately approved manual Render run is an alternative only when idle.
   Recheck no unrelated work immediately before the expected run. Counts must be
   photos **claimed=1, removed=1, retry=0** and avatars **claimed=1, removed=1,
   retry=0**, both `status=success`, `monitoring=sent`, process exit 0.
10. Independently verify A's exact object metadata is absent and an authenticated
    Storage download returns definite object-not-found. A generic 401/403/timeout
    is not evidence of removal. Both fixture queue rows must be absent; the photo
    must be `deleted`. B's account and two objects must retain their versions/hashes
    and remain usable. Verify both Healthchecks dashboards are up, with last-ping
    times and counts matching this run. Never manually send a success ping to
    manufacture this evidence.
11. Clean up B through its owner RPCs and let a later Render run remove its two
    files. Only after all four fixture objects are confirmed absent, delete exactly
    the two ledger-recorded disposable users through Auth Admin tooling. The existing
    metadata cascade may enqueue already-absent paths; let Render finalize those
    harmless retries and verify zero fixture accounts/objects/queues remain. Keep a
    counts-only run receipt. Never SQL-delete Storage rows or clear entire queues.

Stop on unexpected identities, counts, guards, extra claimed work, provider errors
or monitoring failure. Keep the fixture ledger for recovery; do not widen cleanup
or run an unscoped teardown. A missing acknowledgment does not mean deletion rolled
back. Inspect exact IDs before deciding whether to retry. Do not stop or modify the
deployed scheduler in this preparation pass.

## Gate B — monitored worker and migration prerequisites

Before approving account-deletion deployment:

- Complete Gate A and show successful scheduled execution and exact removal in
  both buckets. Zero-work logs alone are insufficient.
- Demonstrate actual failure and missed-run notification delivery and recovery,
  not merely successful HTTP pings. Existing historical evidence is acceptable if
  it matches these checks/recipients. Any planned monitor test or temporary Render
  suspension needs separate approval; do not alter live credentials or sabotage
  Production Storage for failure injection. Local retry tests already cover it.
- Verify a current recoverable backup/restore procedure. Do not assume WAL/PITR or
  overwrite the existing encrypted backups. Backups do not restore deleted object
  bytes; disclose backup/provider-log retention separately.
- Review only `20261012000000_account_deletion.sql`, SHA-256
  `f5b6d6ec4f65f20e4e86e0120fb3813ad2433b3343ced023f70edd29fa57e54f`.
  Rehearse against the current Production schema in an isolated restore and verify
  function ownership/Auth table privileges plus later-migration compatibility.
- Apply this one migration with its history row in the same transaction, after
  separate approval. It is an older pending migration beneath the current head;
  do not use an unfiltered push or apply deferred cleanup coordination. Its own
  BEGIN/COMMIT must be handled by the reviewed atomic runner, not nested casually.
- Postflight: no-argument `delete_my_account()` executable only by authenticated,
  no anon/service-role invocation; live caller/session match; empty search path;
  private erasure scope protected from client/service writes; erasure trigger
  enabled; existing guards/grants unchanged; exact history/hash recorded.

## Gate C — account-deletion compatibility, after migration approval

Use new disposable accounts and synthetic private files, with a separate protected
control account. Verify anonymous/service-role denial, rejection of caller-selected
victim IDs, deletion by the authenticated owner, same-token repeat behavior, denied
old login, and exact-user cascades (Auth/session/profile/progress/XP/social data).
Verify queues survive account removal while object bytes initially remain. Let
Render remove those exact orphaned fixtures, then confirm queue finalization and
both matching Healthchecks pings; preserve the control account until those checks
pass. Keep artificial faults and transaction rollback injection local. Never run
`scripts/test-account-deletion.mjs` against Production: its local-only cleanup and
fixture assumptions are intentionally unsuitable for a hosted test harness.

The RPC derives `auth.uid()`, checks a real matching unexpired session, locks only
that Auth user, and accepts no user/path arguments. An already-absent actor returns
success for retry. It deletes relational personal data atomically and queues bytes;
it does not synchronously erase Storage. A later failure is retried by Render.

## Local verification

- Real local Auth/Storage test passes: pending guards, own-account erasure, repeat
  request, another-account preservation, login denial, simulated removal failure,
  durable retries and actual local Storage removal.
- Account-deletion SQL: **43 assertions pass**, transaction rolled back.
- Render/existing worker tests: **15 pass**, Linux-only flock test skipped on macOS.
- Account settings/deletion UI/service tests: **12 pass**.
- `npm run check`: TypeScript/lint/formatting and **1,058 tests / 93 suites pass**.
- Credential scan: **642 files / two decoded Hermes bundles pass**. Review-progress
  file hash is unchanged. `git diff --check` passes. Only operational documentation
  was edited in this pass; no implementation, migration, commit or push occurred.

These results establish local behavior only. Production fixture deletion, Render
positive-work counts, matching Healthchecks pings, actual alert delivery and hosted
account-deletion compatibility remain unverified pending the approvals above.
