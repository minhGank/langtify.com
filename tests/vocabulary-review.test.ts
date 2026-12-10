import { execFileSync } from 'node:child_process';
import path from 'node:path';
test('local vocabulary review, persistence, owner export and browser controls', () => {
  execFileSync(
    process.execPath,
    [
      '--test',
      'scripts/tests/vocabulary-review.test.mjs',
      'scripts/tests/vocabulary-review-300.test.mjs',
      'scripts/tests/vocabulary-guidance-refresh.test.mjs',
    ],
    {
      cwd: path.resolve(__dirname, '..'),
      stdio: 'pipe',
      timeout: 60_000,
    },
  );
});
