import * as Notifications from 'expo-notifications';
import { observe } from '@/features/notifications/device.native';

jest.mock('expo-notifications', () => ({
  setNotificationHandler: jest.fn(),
  addNotificationResponseReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
  addPushTokenListener: jest.fn(() => ({ remove: jest.fn() })),
  getLastNotificationResponseAsync: jest.fn(async () => null),
}));
const initialHandler = jest.mocked(Notifications.setNotificationHandler).mock.calls[0]?.[0];
const notification: Notifications.Notification = {
  date: 0,
  request: {
    identifier: 'fixture',
    trigger: null,
    content: {
      title: null,
      image: null,
      subtitle: null,
      body: null,
      sound: null,
      categoryIdentifier: null,
      launchImageName: null,
      badge: null,
      attachments: [],
      threadIdentifier: null,
      data: { userId: 'current-account' },
    },
  },
};
const denied = {
  shouldShowBanner: false,
  shouldShowList: false,
  shouldPlaySound: false,
  shouldSetBadge: false,
};
function currentHandler() {
  const handler = jest.mocked(Notifications.setNotificationHandler).mock.lastCall?.[0];
  if (!handler) throw new Error('Foreground handler missing');
  return handler;
}
it('denies foreground presentation before an account observer is installed', async () => {
  expect(initialHandler).toBeDefined();
  expect(await initialHandler?.handleNotification(notification)).toEqual(denied);
});
it('admits only the current account and denies presentation after observer cleanup', async () => {
  const foreground = jest.fn(() => true);
  const stop = observe(jest.fn(), jest.fn(), foreground);
  const active = currentHandler();
  expect(await active.handleNotification(notification)).toEqual({
    ...denied,
    shouldShowBanner: true,
    shouldShowList: true,
  });
  expect(foreground).toHaveBeenCalledWith(notification.request.content.data);
  foreground.mockReturnValue(false);
  expect(await active.handleNotification(notification)).toEqual(denied);
  stop();
  foreground.mockClear();
  expect(await currentHandler().handleNotification(notification)).toEqual(denied);
  expect(await active.handleNotification(notification)).toEqual(denied);
  expect(foreground).not.toHaveBeenCalled();
});
