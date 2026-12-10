import type * as LinkingModule from 'expo-linking';
import { Platform } from 'react-native';
import { getLinkingConfig } from 'expo-router/build/getLinkingConfig';
import { getExactRoutes } from 'expo-router/build/getRoutes';
import { getMockContext } from 'expo-router/build/testing-library/mock-config';
import { extractExpoPathFromURL } from 'expo-router/build/fork/extractPathFromURL';
import { redirectSystemPath } from '../app/+native-intent';
import { listenOAuthReturns } from '@/features/auth/oauth/return-queue';

let mockInitialUrl = '';
let mockUrlEvent: (event: { url: string }) => void | Promise<void> = () => {};
const mockRemove = jest.fn();
jest.mock('expo-linking', () => ({
  ...jest.requireActual<typeof LinkingModule>('expo-linking'),
  getLinkingURL: () => mockInitialUrl,
  createURL: () => 'langtify://',
  addEventListener: (_type: string, callback: typeof mockUrlEvent) => {
    mockUrlEvent = callback;
    return { remove: mockRemove };
  },
}));
jest.mock(
  'decode-uri-component',
  () => () => {
    throw new Error('Vulnerable decoder reached through configured native linking');
  },
  { virtual: true },
);

function linkingConfiguration() {
  // Exercise Expo's real config factory and Langtify's real native-intent hook.
  // Route components are fixtures; this is not physical-device clearance.
  const context = getMockContext({
    _layout: () => null,
    photo: () => null,
    'auth/callback': () => null,
    '+native-intent': { redirectSystemPath },
  });
  const routes = getExactRoutes(context);
  if (!routes) throw new Error('Missing linking test routes');
  return getLinkingConfig(routes, context, {
    metaOnly: true,
    skipGenerated: true,
    sitemap: false,
    notFound: false,
  });
}

beforeEach(() => {
  expect(Platform.OS).toBe('ios');
  jest.clearAllMocks();
});

describe('configured iOS linking entry points', () => {
  const queries = [
    'caf%C3%A9',
    '%E0%A4%A',
    '%GG',
    ...[256, 1024, 4096, 16384].map((size) => '%FF'.repeat(Math.floor(size / 3))),
  ];
  it.each(queries.map((query, index) => ({ query, index })))(
    'cold and warm query case $index bypasses the legacy decoder',
    async ({ query }) => {
      mockInitialUrl = `langtify://photo?id=fixture&q=${query}`;
      const linking = linkingConfiguration();
      const parse = (url: string) =>
        linking.getStateFromPath(extractExpoPathFromURL(linking.prefixes, url), linking.config);
      const initial = await linking.getInitialURL?.();
      expect(typeof initial).toBe('string');
      if (typeof initial !== 'string') throw new Error('Missing initial URL');
      const coldState = parse(initial);
      expect(coldState).toBeDefined();
      const listener = jest.fn((url: string) => {
        expect(parse(url)).toEqual(coldState);
      });
      const stop = linking.subscribe?.(listener);
      await mockUrlEvent({ url: mockInitialUrl });
      expect(listener).toHaveBeenCalledTimes(1);
      if (typeof stop === 'function') stop();
      expect(mockRemove).toHaveBeenCalledTimes(1);
      // Reverse navigation serializes params; query-string.stringify must not decode.
      if (!coldState) throw new Error('Missing parsed state');
      expect(linking.getPathFromState(coldState, linking.config)).toContain('photo');
    },
  );

  it.each([true, false])('sanitizes auth callbacks before routing (cold=%s)', async (cold) => {
    mockInitialUrl = 'langtify://auth/callback?code=synthetic-link-test';
    const receive = jest.fn();
    const stopReceiving = listenOAuthReturns(receive);
    const linking = linkingConfiguration();
    const listener = jest.fn();
    const stop = linking.subscribe?.(listener);
    try {
      if (cold) expect(await linking.getInitialURL?.()).toBe('/auth/callback');
      else {
        await mockUrlEvent({ url: mockInitialUrl });
        expect(listener).toHaveBeenCalledWith('/auth/callback');
      }
      expect(receive).toHaveBeenCalledWith(mockInitialUrl);
    } finally {
      stopReceiving();
      if (typeof stop === 'function') stop();
    }
  });
});
