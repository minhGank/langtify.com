import { execFileSync } from 'node:child_process';
import path from 'node:path';
test('Dev scheduler invoker enforces target, privacy, deadlines and monitoring failures', () => {
  execFileSync(
    process.execPath,
    [
      '--experimental-strip-types',
      '--test',
      'scripts/tests/dev-notification-invoker.test.mjs',
      'scripts/tests/notification-migration-plan.test.mjs',
    ],
    {
      cwd: path.resolve(__dirname, '..'),
      stdio: 'pipe',
      timeout: 30000,
    },
  );
});
