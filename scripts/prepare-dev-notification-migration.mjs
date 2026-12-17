// Offline preparation only: no database/network/credential capability.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
const version = '20261216000000';
const name = 'notification_delivery_safety';
const project = 'ssuyyrfncvyqsgkirvpq';
const quote = (s) => `'${s.replaceAll("'", "''")}'`;
export function prepareNotificationMigration(snapshot, source, availableVersions) {
  if (
    snapshot?.project_ref !== project ||
    !Array.isArray(snapshot.migrations) ||
    !snapshot.migrations.length ||
    snapshot.migrations.some(
      (v) => typeof v !== 'string' || !/^\d{14}$/.test(v) || !availableVersions.includes(v),
    ) ||
    new Set(snapshot.migrations).size !== snapshot.migrations.length
  )
    throw new Error('Invalid Dev migration snapshot');
  if (
    ![
      '20261212000000',
      '20261213000000',
      '20261213010000',
      '20261213020000',
      '20261213030000',
    ].every((v) => snapshot.migrations.includes(v)) ||
    snapshot.migrations.includes(version)
  )
    throw new Error('Unexpected migration prerequisites');
  if (!/^begin;\s/i.test(source) || !/commit;\s*$/i.test(source))
    throw new Error('Expected reviewed transactional migration');
  const body = source.replace(/^begin;\s*/i, '').replace(/commit;\s*$/i, '');
  const expected = [...snapshot.migrations].sort();
  return `-- DEV ONLY ${project}; verify the authenticated connection before execution.
-- Source SHA-256 ${createHash('sha256').update(source).digest('hex')}
begin;
set local lock_timeout='5s';
set local statement_timeout='60s';
lock table supabase_migrations.schema_migrations in exclusive mode;
do $history_guard$ begin
 if (select coalesce(array_agg(version::text order by version),'{}'::text[]) from supabase_migrations.schema_migrations) is distinct from array[${expected.map(quote).join(',')}]::text[] then
  raise exception 'migration_history_drift';
 end if;
end $history_guard$;
${body}
-- Pause in the SAME transaction, before any credentials/worker can be enabled.
update private.notification_delivery_control set mode='paused',project_ref='${project}',expires_at=null where singleton;
insert into supabase_migrations.schema_migrations(version,name,statements) values('${version}','${name}',array[${quote(body)}]::text[]);
commit;
`;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const args = process.argv.slice(2);
    if (args.length !== 4 || args[0] !== '--snapshot' || args[2] !== '--output')
      throw new Error('Use --snapshot <Dev metadata JSON> --output <new SQL file>');
    const source = readFileSync(
      new URL(`../supabase/migrations/${version}_${name}.sql`, import.meta.url),
      'utf8',
    );
    const available = readdirSync(new URL('../supabase/migrations/', import.meta.url))
      .filter((f) => /^\d{14}_.*\.sql$/.test(f))
      .map((f) => f.slice(0, 14));
    const sql = prepareNotificationMigration(
      JSON.parse(readFileSync(args[1], 'utf8')),
      source,
      available,
    );
    writeFileSync(args[3], sql, { mode: 0o600, flag: 'wx' });
    console.log(JSON.stringify({ project_ref: project, migration: version, executed: false }));
  } catch {
    console.error(
      'Dev notification migration preparation failed; verify arguments, snapshot and prerequisites.',
    );
    process.exitCode = 1;
  }
}
