import { getStateFromPath as routerStateFromPath } from 'expo-router/build/fork/getStateFromPath';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Keep a fail-fast sentinel for accidental decoder calls even though SDK 58 no
// longer installs it. The lockfile and export checks independently verify absence.
jest.mock(
  'decode-uri-component',
  () => () => {
    throw new Error('Legacy URL decoder invoked');
  },
  { virtual: true },
);

const options = { screens: { photo: 'photo/:id' } };

describe('SDK 58 release URL parsing', () => {
  it.each(['hello%20world', '%FF'.repeat(64), '%E0%A4%A', '%GG'])(
    'uses the Router URL parser for query input %s',
    (input) => {
      const state = routerStateFromPath(`/photo/123?q=${input}`, options);
      expect(state?.routes[0]).toMatchObject({
        name: 'photo',
        params: { id: '123', q: new URLSearchParams(`q=${input}`).get('q') },
      });
    },
  );

  it('does not install the vulnerable decoder or query-string ancestors', () => {
    const lock: { packages: Record<string, unknown> } = JSON.parse(
      readFileSync(resolve(__dirname, '../package-lock.json'), 'utf8'),
    );
    expect(
      Object.keys(lock.packages).filter((path) =>
        /(?:^|\/)node_modules\/(?:query-string|decode-uri-component)$/.test(path),
      ),
    ).toEqual([]);
  });
});
