import { permission, pushToken } from '@/features/notifications/device.native';
import { Platform } from 'react-native';
const mockExtra: { langtifyDisableIosPush: boolean; eas?: { projectId: string } } = {
  langtifyDisableIosPush: false,
};
let mockEasConfig: { projectId: string } | null = null;
jest.mock('expo-constants', () => ({
  get easConfig() {
    return mockEasConfig;
  },
  get expoConfig() {
    return { extra: mockExtra };
  },
}));
const mockGet = jest.fn(),
  mockRequest = jest.fn(),
  mockPush = jest.fn();
jest.mock('expo-device', () => ({ isDevice: true }));
jest.mock('expo-notifications', () => ({
  getPermissionsAsync: () => mockGet(),
  requestPermissionsAsync: () => mockRequest(),
  getExpoPushTokenAsync: (arg: unknown) => mockPush(arg),
  setNotificationChannelAsync: jest.fn(),
  setNotificationHandler: jest.fn(),
  AndroidImportance: { DEFAULT: 3 },
  IosAuthorizationStatus: {
    NOT_DETERMINED: 0,
    DENIED: 1,
    AUTHORIZED: 2,
    PROVISIONAL: 3,
    EPHEMERAL: 4,
  },
}));
const original = process.env.EXPO_PUBLIC_EAS_PROJECT_ID;
const originalPlatform = Platform.OS;
afterEach(() => {
  mockExtra.langtifyDisableIosPush = false;
  delete mockExtra.eas;
  mockEasConfig = null;
  Object.defineProperty(Platform, 'OS', { value: originalPlatform });
  jest.clearAllMocks();
  if (original === undefined) delete process.env.EXPO_PUBLIC_EAS_PROJECT_ID;
  else process.env.EXPO_PUBLIC_EAS_PROJECT_ID = original;
});
it('keeps Personal Team iOS registration unavailable without requesting permission or a token', async () => {
  Object.defineProperty(Platform, 'OS', { value: 'ios' });
  mockExtra.langtifyDisableIosPush = true;
  process.env.EXPO_PUBLIC_EAS_PROJECT_ID = '10000000-0000-4000-8000-000000000001';
  expect(await permission(true)).toBe('unavailable');
  expect(await pushToken()).toBeNull();
  expect(mockGet).not.toHaveBeenCalled();
  expect(mockRequest).not.toHaveBeenCalled();
  expect(mockPush).not.toHaveBeenCalled();
});
it('retains Android registration even when the Personal Team iOS flag is enabled', async () => {
  Object.defineProperty(Platform, 'OS', { value: 'android' });
  mockExtra.langtifyDisableIosPush = true;
  process.env.EXPO_PUBLIC_EAS_PROJECT_ID = '10000000-0000-4000-8000-000000000001';
  mockGet.mockResolvedValue({ status: 'granted' });
  mockPush.mockResolvedValue({ data: 'ExpoPushToken[fixture]' });
  expect(await permission()).toBe('granted');
  expect(await pushToken()).toBe('ExpoPushToken[fixture]');
});
it('never prompts automatically or nags after denial', async () => {
  mockGet.mockResolvedValue({ status: 'undetermined', canAskAgain: true });
  expect(await permission()).toBe('undetermined');
  expect(mockRequest).not.toHaveBeenCalled();
  mockRequest.mockResolvedValue({ status: 'denied', canAskAgain: false });
  expect(await permission(true)).toBe('denied');
  mockGet.mockResolvedValue({ status: 'denied', canAskAgain: true });
  await permission(true);
  expect(mockRequest).toHaveBeenCalledTimes(1);
});
it('uses the configured public EAS project for native token acquisition', async () => {
  process.env.EXPO_PUBLIC_EAS_PROJECT_ID = '10000000-0000-4000-8000-000000000001';
  mockPush.mockResolvedValue({ data: 'ExpoPushToken[fixture]' });
  expect(await pushToken()).toBe('ExpoPushToken[fixture]');
  expect(mockPush).toHaveBeenCalledWith({ projectId: process.env.EXPO_PUBLIC_EAS_PROJECT_ID });
});

it.each([2, 3, 4])(
  'registers authorized iOS state %s even when the generic status is undetermined',
  async (status) => {
    Object.defineProperty(Platform, 'OS', { value: 'ios' });
    mockGet.mockResolvedValue({ status: 'undetermined', canAskAgain: true, ios: { status } });
    expect(await permission(true)).toBe('granted');
    expect(mockRequest).not.toHaveBeenCalled();
  },
);

it('directs a non-requestable permission to device settings without prompting', async () => {
  mockGet.mockResolvedValue({ status: 'undetermined', canAskAgain: false });
  expect(await permission(true)).toBe('denied');
  expect(mockRequest).not.toHaveBeenCalled();
});

it('resolves the linked EAS project from app config without a redundant public variable', async () => {
  delete process.env.EXPO_PUBLIC_EAS_PROJECT_ID;
  mockExtra.eas = { projectId: '38e4505e-b9cf-42d0-a1b3-5e44a5186b65' };
  mockPush.mockResolvedValue({ data: 'ExpoPushToken[fixture]' });
  expect(await pushToken()).toBe('ExpoPushToken[fixture]');
  expect(mockPush).toHaveBeenCalledWith(mockExtra.eas);
});

it('retains the EAS runtime project fallback and fails closed on an invalid explicit ID', async () => {
  delete process.env.EXPO_PUBLIC_EAS_PROJECT_ID;
  mockEasConfig = { projectId: '38e4505e-b9cf-42d0-a1b3-5e44a5186b65' };
  mockPush.mockResolvedValue({ data: 'ExpoPushToken[fixture]' });
  expect(await pushToken()).toBe('ExpoPushToken[fixture]');
  expect(mockPush).toHaveBeenCalledWith(mockEasConfig);
  mockPush.mockClear();
  process.env.EXPO_PUBLIC_EAS_PROJECT_ID = 'invalid';
  expect(await pushToken()).toBeNull();
  expect(mockPush).not.toHaveBeenCalled();
});
