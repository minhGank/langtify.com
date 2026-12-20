import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AccountSettingsScreen } from '@/features/profile/account-settings-screen';
import { makeSession } from './fixtures';
const mockDelete = jest.fn();
const mockPush = jest.fn();
const mockSession = makeSession();
let mockStatus = 'ready';
jest.mock('@/services/account-deletion', () => ({
  deleteAccount: (...args: unknown[]) => mockDelete(...args),
}));
jest.mock('@/features/auth/auth-provider', () => ({
  useAuth: () => ({ status: mockStatus, session: mockSession }),
}));
jest.mock('expo-router', () => ({
  router: { back: jest.fn(), push: (route: string) => mockPush(route) },
}));
beforeEach(() => {
  mockStatus = 'ready';
  mockPush.mockClear();
  mockDelete.mockReset().mockResolvedValue(undefined);
});
it('requires explicit typed confirmation and allows cancellation', async () => {
  await render(<AccountSettingsScreen />);
  await fireEvent.press(screen.getByText('Delete Account'));
  expect(screen.getByText(/This cannot be undone/)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Permanently delete account' })).toBeDisabled();
  await fireEvent.changeText(screen.getByLabelText('Type DELETE to confirm'), 'DELETE');
  await fireEvent.press(screen.getByText('Cancel'));
  expect(mockDelete).not.toHaveBeenCalled();
  expect(screen.getByText('Delete Account')).toBeVisible();
});
it('dispatches once and shows loading until deletion completes', async () => {
  mockDelete.mockReturnValue(new Promise(() => {}));
  await render(<AccountSettingsScreen />);
  await fireEvent.press(screen.getByText('Delete Account'));
  await fireEvent.changeText(screen.getByLabelText('Type DELETE to confirm'), 'DELETE');
  await fireEvent.press(screen.getByText('Permanently delete account'));
  await fireEvent.press(screen.getByText('Permanently delete account'));
  expect(mockDelete).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
});
it('reports uncertain failure without displaying provider errors and permits retry', async () => {
  mockDelete.mockRejectedValueOnce(new Error('private provider error'));
  await render(<AccountSettingsScreen />);
  await fireEvent.press(screen.getByText('Delete Account'));
  await fireEvent.changeText(screen.getByLabelText('Type DELETE to confirm'), 'DELETE');
  await fireEvent.press(screen.getByText('Permanently delete account'));
  await screen.findByText(/We couldn’t confirm deletion/);
  expect(screen.queryByText('private provider error')).toBeNull();
  await fireEvent.press(screen.getByText('Permanently delete account'));
  await waitFor(() => expect(mockDelete).toHaveBeenCalledTimes(2));
});

it('also offers deletion before onboarding is complete', async () => {
  mockStatus = 'onboarding';
  await render(<AccountSettingsScreen />);
  expect(screen.getByRole('button', { name: 'Delete Account' })).toBeVisible();
  expect(screen.queryByText('Notification settings')).toBeNull();
});

it('opens notification settings for an existing account without signup', async () => {
  await render(<AccountSettingsScreen />);
  await fireEvent.press(screen.getByText('Notification settings'));
  expect(mockPush).toHaveBeenCalledWith('/notification-settings');
  expect(mockDelete).not.toHaveBeenCalled();
});
