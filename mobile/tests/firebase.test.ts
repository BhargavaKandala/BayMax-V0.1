// The native Firebase SDK and device interfaces are the only simulated inputs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import Module from 'node:module';
import { randomUUID } from 'node:crypto';
import { selectProfile } from '../src/db/repository';

function bridge(name: string, exports: unknown) {
  const key = require.resolve(name);
  const replacement = new Module(key);
  replacement.exports = exports;
  replacement.loaded = true;
  require.cache[key] = replacement;
}
process.env.EXPO_PUBLIC_FIREBASE_ENABLED = 'true';
process.env.EXPO_PUBLIC_API_URL = 'https://pilot.invalid/api/v1';
process.env.EXPO_PUBLIC_DEV_OTP = '123456';
const number = '+919000000009';
const user = { phoneNumber: number, getIdToken: async () => 'android-token' };
let notify: (value: typeof user | null) => void = () => {};
let force = false;
const session: { currentUser: typeof user | null } = { currentUser: null };
bridge('react-native', { Platform: { OS: 'android' } });
bridge('expo-secure-store', { getItem: () => 'pilot-session' });
bridge('@react-native-firebase/auth', {
  getAuth: () => session,
  signOut: async () => {
    session.currentUser = null;
  },
  signInWithPhoneNumber: async (_auth: unknown, phone: string, resend: boolean) => {
    assert.equal(phone, number);
    force = resend;
    return {
      confirm: async (pin: string) => {
        if (pin !== '678900') throw Error('verification-code');
        return { user };
      },
    };
  },
  onAuthStateChanged: (_auth: unknown, cb: typeof notify) => {
    notify = cb;
    return () => {
      notify = () => {};
    };
  },
});
const client: typeof import('../src/services/apiClient') = require('../src/services/apiClient');
test('Firebase ignores a demo code and accepts only matching manual or automatic phone proof', async () => {
  assert.equal(client.testCode, '');
  const attempt = await client.sendOtp(number);
  assert.equal(force, false);
  await assert.rejects(attempt.confirm('123456'), /verification-code/);
  assert.deepEqual(await attempt.confirm('678900'), { firebase_id_token: 'android-token' });
  const retry = await client.sendOtp(number, true);
  assert.equal(force, true);
  const proofs: unknown[] = [];
  const cancel = retry.watch!((value) => proofs.push(value));
  notify({ ...user, phoneNumber: '+919000000008' });
  notify(user);
  await Promise.resolve();
  cancel();
  notify(user);
  await Promise.resolve();
  assert.deepEqual(proofs, [{ firebase_id_token: 'android-token' }]);
});

type Handler = (msg: { data: Record<string, string> }) => Promise<void>;
let foreground: Handler, background: Handler;
let refresh: () => Promise<void>;
let token = 'test-registration';
const displayed: Array<{ body: string; id: string }> = [];
bridge('@react-native-firebase/messaging', {
  getMessaging: () => ({}),
  getToken: async () => token,
  onMessage: (_: unknown, handler: Handler) => {
    foreground = handler;
  },
  setBackgroundMessageHandler: (_: unknown, handler: Handler) => {
    background = handler;
  },
  onTokenRefresh: (_: unknown, handler: typeof refresh) => {
    refresh = handler;
  },
});
bridge('@notifee/react-native', {
  __esModule: true,
  default: {
    onForegroundEvent: () => {},
    onBackgroundEvent: () => {},
    createChannel: async () => {},
    displayNotification: async (n: (typeof displayed)[number]) => {
      displayed.push(n);
    },
    cancelAllNotifications: async () => {},
  },
  AndroidImportance: { HIGH: 4, DEFAULT: 3 },
  AndroidVisibility: { PRIVATE: 0 },
});
bridge('../src/db/network', { syncNow: async () => true });
bridge('../src/services/voiceGuide', {});
const alarms: typeof import('../src/services/alarmScheduler.native') = require('../src/services/alarmScheduler.native');
test('foreground and background FCM retrieve authorized details once, recover and refresh the token', async (t) => {
  const owner = randomUUID(),
    id = randomUUID();
  const event = {
    event_id: id,
    recipient_id: owner,
    elder_name: 'Demo',
    type: 'MISSED_DOSE',
    med_name: 'Sample',
    phone_number: number,
    scheduled_time: '09:00',
    expires_at: new Date(Date.now() + 60000).toISOString(),
  };
  const tokens: unknown[] = [];
  let ack = 0;
  let recovered = false;
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const path = new URL(url).pathname.slice('/api/v1'.length);
    const response = (body: unknown) => new Response(JSON.stringify(body));
    if (path === '/profiles/device') {
      tokens.push(JSON.parse(String(init.body)).fcm_token);
      return response({});
    }
    if (path === '/inbox') {
      recovered = true;
      return response({ events: [] });
    }
    if (path === '/inbox/' + id + '/ack') {
      ack++;
      return response({});
    }
    if (path === '/inbox/' + id) return response(event);
    return new Response('', { status: 404 });
  });
  selectProfile({ id: owner, full_name: 'Caretaker', preferred_language: 'en-IN', role: 'CARETAKER' });
  alarms.installBackgroundHandlers();
  await alarms.registerDevice();
  assert.ok(recovered);
  token = 'rotated-registration';
  await refresh();
  assert.deepEqual(tokens, ['test-registration', 'rotated-registration']);
  await background({ data: { event_id: randomUUID() } });
  await foreground({ data: { type: 'MISSED_DOSE', recipient_id: owner, med_name: 'Untrusted' } });
  assert.equal(displayed.length, 0);
  await Promise.all([foreground({ data: { event_id: id } }), background({ data: { event_id: id } })]);
  assert.equal(displayed.length, 1);
  assert.match(displayed[0].body, /Sample/);
  assert.equal(ack, 1);
  event.recipient_id = randomUUID();
  await background({ data: { event_id: id } });
  assert.equal(displayed.length, 1);
  event.recipient_id = owner;
  event.type = 'SOS';
  await background({ data: { event_id: id } });
  assert.equal(displayed[1].id, 'sos/' + id);
  assert.doesNotMatch(displayed[1].body, /Sample|Demo|9190/);
  assert.equal(ack, 2);
  Object.assign(event, { type: 'STOCK', medication_id: 'private-med' });
  await foreground({ data: { event_id: id } });
  assert.equal(displayed[2].id, 'stock/private-med');
  assert.doesNotMatch(displayed[2].body, /Sample|Demo|9190/);
  assert.equal(ack, 3);
  await alarms.clearAlarms();
  assert.equal(tokens.at(-1), null);
});
