import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { prepareNotificationMigration } from '../prepare-dev-notification-migration.mjs';
const migrations = [
  '20261212000000',
  '20261213000000',
  '20261213010000',
  '20261213020000',
  '20261213030000',
];
const snapshot = { project_ref: 'ssuyyrfncvyqsgkirvpq', migrations };
const source = readFileSync(
  new URL(
    '../../supabase/migrations/20261216000000_notification_delivery_safety.sql',
    import.meta.url,
  ),
  'utf8',
);
test('offline plan records only the safety migration and pauses Dev atomically with strict history guard', () => {
  const sql = prepareNotificationMigration(snapshot, source, migrations);
  assert.match(sql, /migration_history_drift/);
  assert.match(
    sql,
    /insert into supabase_migrations.schema_migrations\(version,name,statements\) values\('20261216000000'/,
  );
  assert(sql.indexOf("set mode='paused'") < sql.lastIndexOf('commit;'));
  assert.equal((sql.match(/^begin;/gm) || []).length, 1);
  assert.equal((sql.match(/^commit;/gm) || []).length, 1);
  assert.match(sql, /Source SHA-256 [0-9a-f]{64}/);
});
test('Production, unknown history, missing dependencies and already-applied changes cannot prepare', () => {
  for (const value of [
    { ...snapshot, project_ref: 'lfdgjewypbhukjrtwsef' },
    { ...snapshot, migrations: migrations.slice(1) },
    { ...snapshot, migrations: [...migrations, '29991231000000'] },
    { ...snapshot, migrations: [...migrations, '20261216000000'] },
    { ...snapshot, migrations: [...migrations, migrations[0]] },
  ])
    assert.throws(() =>
      prepareNotificationMigration(value, source, [...migrations, '20261216000000']),
    );
  assert.throws(() => prepareNotificationMigration(snapshot, 'select 1;', migrations));
});
