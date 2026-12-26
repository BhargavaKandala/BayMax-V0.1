// Run the native scheduler and real reminder handlers with an in-memory Android bridge.
// Each test file runs in its own Node test process. No calls leave this process.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import Module from 'node:module';
import type { Notification, TimestampTrigger } from '@notifee/react-native';
import {
  archiveMedication,
  dosesForDay,
  pendingBatch,
  saveMedication,
  selectProfile,
} from '../src/db/repository';

function replaceBridge(name: string, exports: unknown) {
  const path = require.resolve(name);
  const replacement = new Module(path);
  replacement.exports = exports;
  replacement.loaded = true;
  require.cache[path] = replacement;
}

type Scheduled = { notification: Notification; trigger: TimestampTrigger };
type Handler = (event: {
  type: string;
  detail: { notification: Notification; pressAction?: { id: string } };
}) => Promise<void>;
const scheduled = new Map<string, Scheduled>();
let background: Handler;
let foreground: Handler;
let blocked = false;
let exact = true;
let settingsOpened = false;
const spoken: string[] = [];
let confirmations = 0;
const settings = async () => ({ authorizationStatus: 1, android: { alarm: Number(exact) } });
const bridge = {
  getNotificationSettings: settings,
  requestPermission: settings,
  isChannelBlocked: async () => blocked,
  openAlarmPermissionSettings: async () => {
    settingsOpened = true;
  },
  onForegroundEvent(callback: Handler) {
    foreground = callback;
  },
  onBackgroundEvent(callback: Handler) {
    background = callback;
  },
  createChannel: async () => {},
  getTriggerNotifications: async () => Array.from(scheduled.values()),
  getDisplayedNotifications: async () => [],
  cancelDisplayedNotification: async () => {},
  cancelTriggerNotification: async (id: string) => {
    scheduled.delete(id);
  },
  cancelAllNotifications: async () => {
    scheduled.clear();
  },
  createTriggerNotification: async (notification: Notification, trigger: TimestampTrigger) => {
    scheduled.set(notification.id!, { notification, trigger });
  },
};
replaceBridge('@notifee/react-native', {
  __esModule: true,
  default: bridge,
  EventType: { DELIVERED: 'delivery', ACTION_PRESS: 'action' },
  AlarmType: { SET_EXACT_AND_ALLOW_WHILE_IDLE: 3 },
  AndroidNotificationSetting: { DISABLED: 0 },
  AndroidCategory: { ALARM: 'alarm' },
  AndroidVisibility: { PRIVATE: 0 },
  AndroidImportance: { HIGH: 4 },
  AuthorizationStatus: { AUTHORIZED: 1 },
  TriggerType: { TIMESTAMP: 0 },
});
replaceBridge('react-native', { Platform: { OS: 'android' } });
replaceBridge('../src/services/apiClient', { firebaseEnabled: false });
replaceBridge('../src/db/network', { syncNow: async () => false });
replaceBridge('../src/services/voiceGuide', {
  speak: async (text: string) => {
    spoken.push(text);
  },
  speakRecorded: async () => {
    confirmations++;
  },
});
const alarms: typeof import('../src/services/alarmScheduler.native') = require('../src/services/alarmScheduler.native');
alarms.installBackgroundHandlers();
const at = (time: string) => Date.parse('2026-01-01T' + time + ':00+05:30');
function add(elder_id: string) {
  selectProfile({ id: elder_id, role: 'ELDER', full_name: 'Sample', preferred_language: 'en-IN' });
  return saveMedication({
    elder_id,
    name: 'Demo reminder',
    dosage: 'Example',
    food_instruction: 'ANYTIME',
    frequency_type: 'DAILY',
    days_of_week: [],
    reminder_times: ['09:00'],
  });
}

test('alarm access is checked again after returning from system settings', async (t) => {
  let now = at('08:55');
  t.mock.method(Date, 'now', () => now);
  const med = add('permission-check');
  const key = 'med/' + med.id + '/2026-01-01/09:00';
  exact = false;
  assert.equal(await alarms.requestAlarmPermission(), false);
  assert.equal(settingsOpened, true);
  assert.equal(await alarms.hasAlarmPermission(false), false);
  assert.equal(await alarms.hasAlarmPermission(true), true);
  await alarms.refreshAlarms();
  assert.equal(scheduled.get(key)?.trigger.timestamp, at('09:00'));
  assert.equal(scheduled.get(key)?.trigger.alarmManager, undefined);
  exact = true;
  assert.equal(await alarms.hasAlarmPermission(false), true);
  await alarms.refreshAlarms();
  assert.deepEqual(scheduled.get(key)?.trigger.alarmManager, { type: 3 });
  blocked = true;
  assert.equal(await alarms.hasAlarmPermission(false), false);
  blocked = false;
  await alarms.clearAlarms();
  assert.equal(scheduled.size, 0);
});

test('offline notification actions snooze, confirm once and suppress stale speech', async (t) => {
  let now = at('08:55');
  t.mock.method(Date, 'now', () => now);
  const med = add('delivery-check');
  const key = 'med/' + med.id + '/2026-01-01/09:00';
  await alarms.refreshAlarms();
  const { notification } = scheduled.get(key)!;
  assert.match(notification.body!, /Demo reminder/);
  now = at('09:00');
  scheduled.delete(key);
  await background({ type: 'delivery', detail: { notification } });
  assert.deepEqual(spoken, [notification.body]);
  assert.equal(scheduled.get(key)?.trigger.timestamp, at('09:02'));
  await background({ type: 'action', detail: { notification, pressAction: { id: 'snooze' } } });
  assert.equal(dosesForDay(med.elder_id)[0].status, 'SNOOZED');
  const snoozed = scheduled.get(key)!;
  assert.equal(snoozed.trigger.timestamp, at('09:10'));
  await foreground({ type: 'delivery', detail: { notification } });
  assert.equal(spoken.length, 1);
  now = at('09:10');
  const action = {
    type: 'action',
    detail: { notification: snoozed.notification, pressAction: { id: 'taken' } },
  };
  await Promise.all([foreground(action), background(action)]);
  assert.equal(scheduled.has(key), false);
  assert.equal(confirmations, 1);
  const logs = pendingBatch(med.elder_id).dose_logs;
  assert.equal(logs.length, 1);
  assert.equal(logs[0].status, 'TAKEN');
  assert.equal(logs[0].snooze_count, 1);
  await background({ type: 'delivery', detail: { notification } });
  assert.equal(spoken.length, 1);
  archiveMedication(med.id);
  await alarms.refreshAlarms();
  assert.equal(scheduled.size, 0);
  await alarms.clearAlarms();
});

test('old alarms cannot log a changed prescription or a different profile', async (t) => {
  t.mock.method(Date, 'now', () => at('08:55'));
  const med = add('before-edit');
  await alarms.refreshAlarms();
  const { notification } = Array.from(scheduled.values())[0];
  const event = { type: 'action', detail: { notification, pressAction: { id: 'taken' } } };
  saveMedication({ ...med, dosage: 'Updated sample' });
  await background(event);
  assert.equal(pendingBatch(med.elder_id).dose_logs.length, 0);
  const other = add('other-profile');
  await foreground(event);
  assert.equal(pendingBatch(other.elder_id).dose_logs.length, 0);
  assert.equal(pendingBatch(med.elder_id).dose_logs.length, 0);
  await alarms.clearAlarms();
});
