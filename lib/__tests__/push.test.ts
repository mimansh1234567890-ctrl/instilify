/**
 * The registration outcome, which is the only part of push that can be tested
 * without a phone.
 *
 * Push itself is unverifiable here by definition — it needs a real device, a
 * development build and an EAS project id. What *is* testable, and what was
 * missing entirely, is that a failure says which of those is wrong instead of
 * disappearing. A registration that fails silently is indistinguishable from
 * one that works and delivers nothing, and that is exactly the state this
 * feature was already in.
 */
// A getter, because an `import * as` namespace object cannot be mutated —
// assigning to it fails silently and the test passes against the wrong state.
const mockDevice = { isDevice: true };
jest.mock('expo-device', () => ({
  get isDevice() {
    return mockDevice.isDevice;
  },
}));
jest.mock('expo-constants', () => ({ expoConfig: { extra: {} } }));
jest.mock('expo-notifications', () => ({
  setNotificationChannelAsync: jest.fn(),
  getPermissionsAsync: jest.fn(),
  requestPermissionsAsync: jest.fn(),
  getExpoPushTokenAsync: jest.fn(),
  setNotificationHandler: jest.fn(),
  AndroidImportance: { DEFAULT: 3 },
}));
jest.mock('../api', () => ({ api: { updatePushToken: jest.fn() } }));

import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';

import { api } from '../api';
import { registerForPush } from '../push';

const constants = Constants as unknown as { expoConfig: { extra: Record<string, unknown> } };

beforeEach(() => {
  jest.clearAllMocks();
  mockDevice.isDevice = true;
  constants.expoConfig.extra = { eas: { projectId: 'proj-1' } };
  (Notifications.getPermissionsAsync as jest.Mock).mockResolvedValue({ status: 'granted', canAskAgain: true });
  (Notifications.getExpoPushTokenAsync as jest.Mock).mockResolvedValue({ data: 'ExponentPushToken[abc]' });
});

it('sends the token to the server when everything is in place', async () => {
  const result = await registerForPush();
  expect(result).toEqual({ ok: true, token: 'ExponentPushToken[abc]' });
  expect(api.updatePushToken).toHaveBeenCalledWith('ExponentPushToken[abc]');
});

it('names the missing EAS project id, which is the current state of this repo', async () => {
  // getExpoPushTokenAsync refuses without one, and the error it raises on its
  // own is not obviously about configuration.
  constants.expoConfig.extra = {};
  const result = await registerForPush();
  expect(result).toMatchObject({ ok: false, fixable: 'owner' });
  expect((result as { reason: string }).reason).toMatch(/eas init/i);
  expect(api.updatePushToken).not.toHaveBeenCalled();
});

it('says so on a simulator instead of raising something confusing', async () => {
  mockDevice.isDevice = false;
  const result = await registerForPush();
  expect(result).toMatchObject({ ok: false });
  expect((result as { reason: string }).reason).toMatch(/real device/i);
});

it('does not re-prompt someone who already refused', async () => {
  // Asking again after a refusal is how an app gets notifications permanently
  // disabled at the OS level.
  (Notifications.getPermissionsAsync as jest.Mock).mockResolvedValue({ status: 'denied', canAskAgain: false });
  const result = await registerForPush();
  expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();
  expect(result).toMatchObject({ ok: false, fixable: 'user' });
});

it('asks once when permission has not been decided', async () => {
  (Notifications.getPermissionsAsync as jest.Mock).mockResolvedValue({ status: 'undetermined', canAskAgain: true });
  (Notifications.requestPermissionsAsync as jest.Mock).mockResolvedValue({ status: 'granted' });
  await registerForPush();
  expect(Notifications.requestPermissionsAsync).toHaveBeenCalledTimes(1);
});

it('reports a thrown failure rather than swallowing it', async () => {
  (Notifications.getExpoPushTokenAsync as jest.Mock).mockRejectedValue(new Error('push service down'));
  const result = await registerForPush();
  expect(result).toMatchObject({ ok: false });
  expect((result as { reason: string }).reason).toMatch(/push service down/);
  expect(api.updatePushToken).not.toHaveBeenCalled();
});
