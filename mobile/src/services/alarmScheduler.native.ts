import notifee, {
  AlarmType,
  AndroidCategory,
  AndroidImportance,
  AndroidNotificationSetting,
  AndroidVisibility,
  AuthorizationStatus,
  EventType,
  TriggerType,
  type Event,
  type Notification,
} from '@notifee/react-native';
import { Linking, Platform } from 'react-native';
import { MAX_SNOOZES, slotKey, type Alarm } from '../db/domain';
import { syncNow } from '../db/network';
import {
  currentProfile,
  logDose,
  nextAlarms,
  selectProfile,
  timeLabel,
  today,
  type Profile,
} from '../db/repository';
import { tr, type Language } from '../i18n';
import { api, firebaseEnabled, get } from './apiClient';
import { visitAlarms, type Reminder } from './appointments';
import {
  announceReminder,
  installConfirmationListener,
  lookupDose,
  reminderText,
  waitForConfirmation,
} from './reminders';

const channelId = 'medicine-reminders';
const pressAction = { id: 'default', launchActivity: 'default' };
const ACTION_TAKEN = 'taken';
const ACTION_SNOOZE = 'snooze';
const ACTION_CALL = 'call';
const FCM = firebaseEnabled
  ? (require('@react-native-firebase/messaging') as typeof import('@react-native-firebase/messaging'))
  : null;

async function channel(lang: Language) {
  await notifee.createChannel({
    id: channelId,
    name: tr(lang, 'reminder'),
    importance: AndroidImportance.HIGH,
    visibility: AndroidVisibility.PRIVATE,
    sound: 'chime',
    vibration: true,
  });
}

function notificationFor(profile: Profile, alarm: Alarm): Notification {
  const { dose, id, timestamp } = alarm;
  const lang = profile.preferred_language as Language;
  const actions = [{ title: tr(lang, 'taken'), pressAction: { id: ACTION_TAKEN } }];
  if (dose.snooze_count < MAX_SNOOZES) {
    actions.push({ title: tr(lang, 'snooze'), pressAction: { id: ACTION_SNOOZE } });
  }
  return {
    id,
    title: tr(lang, 'reminder'),
    body: reminderText(profile, dose, timestamp),
    data: {
      recipient: profile.id,
      day: dose.scheduled_date,
      time: dose.scheduled_time,
      med: dose.medication.id,
      version: dose.medication.client_updated_at,
    },
    android: {
      channelId,
      category: AndroidCategory.ALARM,
      importance: AndroidImportance.HIGH,
      sound: 'chime',
      pressAction,
      fullScreenAction: pressAction,
      actions,
      visibility: AndroidVisibility.PRIVATE,
    },
  };
}

function currentDose(notification: Notification) {
  const data = notification.data;
  const active = currentProfile();
  if (!active || !data?.med || active.id !== data.recipient || active.role !== 'ELDER') return;
  const dose = lookupDose(active.id, String(data.day), String(data.med), String(data.time));
  if (dose?.medication.client_updated_at !== data.version) return;
  return dose;
}

async function reconcile() {
  const profile = currentProfile();
  if (!profile || profile.role !== 'ELDER') return;
  const lang = profile.preferred_language as Language;
  await channel(lang);
  const [settings, scheduled, displayed] = await Promise.all([
    notifee.getNotificationSettings(),
    notifee.getTriggerNotifications(),
    notifee.getDisplayedNotifications(),
  ]);
  if (currentProfile()?.id !== profile.id) return;
  const exact = settings.android.alarm !== AndroidNotificationSetting.DISABLED;
  // Android caps timestamp triggers. Replenish the earliest 50 on each
  // delivery, app resume, local edit and remote schedule update.
  const alarms = nextAlarms().slice(0, 50);
  const visits = scheduled
    .filter((n) => n.notification.id?.startsWith('visit/'))
    .sort((a, b) => Number(a.notification.data?.at) - Number(b.notification.data?.at));
  for (const n of visits.slice(50 - alarms.length)) {
    await notifee.cancelTriggerNotification(n.notification.id!);
  }
  const planned = new Set(alarms.map((alarm) => alarm.id));
  const existing = new Map(scheduled.map((item) => [item.notification.id, item.notification]));
  for (const id of existing.keys()) {
    if (id?.startsWith('med/') && !planned.has(id)) await notifee.cancelTriggerNotification(id);
  }
  for (const { id, notification } of displayed) {
    const key = notification.id || id;
    if (!key?.startsWith('med/')) continue;
    const dose = currentDose(notification);
    if (!dose || dose.status === 'TAKEN' || dose.status === 'SNOOZED') {
      await notifee.cancelDisplayedNotification(key);
    }
  }
  for (const alarm of alarms) {
    const notification = notificationFor(profile, alarm);
    const signature = [
      profile.id,
      lang,
      alarm.timestamp,
      alarm.dose.medication.client_updated_at,
      alarm.dose.snooze_count,
      exact,
    ].join('/');
    const previous = existing.get(alarm.id);
    if (previous?.data?.signature === signature && previous.body === notification.body) continue;
    if (alarm.timestamp <= Date.now() || currentProfile()?.id !== profile.id) continue;
    notification.data = { ...notification.data, signature };
    await notifee.createTriggerNotification(notification, {
      type: TriggerType.TIMESTAMP,
      timestamp: alarm.timestamp,
      // An inexact WorkManager alarm is the fallback when permission is denied.
      ...(exact ? { alarmManager: { type: AlarmType.SET_EXACT_AND_ALLOW_WHILE_IDLE } } : {}),
    });
  }
}

// Serialise snapshots so a delayed earlier edit cannot re-arm a cancelled alarm.
let scheduledWork = Promise.resolve();
export async function syncVisitAlarms(items: Reminder[], lang: Language, token: string, ask = false) {
  const id = 'visit-reminders';
  const sync = async (): Promise<'allowed' | 'limited' | 'blocked'> => {
    if (!token || get('token') !== token) return 'blocked';
    await notifee.createChannel({
      id,
      name: tr(lang, 'visitTitle'),
      importance: AndroidImportance.HIGH,
      visibility: AndroidVisibility.PRIVATE,
    });
    const settings = ask ? await notifee.requestPermission() : await notifee.getNotificationSettings();
    const blocked =
      settings.authorizationStatus < AuthorizationStatus.AUTHORIZED ||
      (await notifee.isChannelBlocked(id));
    const scheduled = await notifee.getTriggerNotifications();
    const existing = scheduled.filter((n) => n.notification.id?.startsWith('visit/'));
    const now = Date.now();
    const alarms = blocked ? [] : visitAlarms(items, now, scheduled.length - existing.length);
    const exact = settings.android.alarm !== AndroidNotificationSetting.DISABLED;
    const keep = new Set(alarms.map((a) => a.id));
    for (const n of existing) {
      if (!keep.has(n.notification.id!)) await notifee.cancelTriggerNotification(n.notification.id!);
    }
    for (const n of await notifee.getDisplayedNotifications()) {
      const key = n.notification.id || n.id;
      if (
        key?.startsWith('visit/') &&
        !items.some((v) => 'visit/' + v.id === key && Date.parse(v.ends_at) > now)
      ) {
        await notifee.cancelDisplayedNotification(key);
      }
    }
    if (blocked) {
      if (ask) await notifee.openNotificationSettings(id);
      return 'blocked';
    }
    for (const alarm of alarms) {
      if (get('token') !== token || alarm.timestamp <= Date.now()) continue;
      const signature = [lang, alarm.timestamp, exact].join('/');
      if (
        existing.some(
          (n) => n.notification.id === alarm.id && n.notification.data?.signature === signature,
        )
      )
        continue;
      await notifee.createTriggerNotification(
        {
          id: alarm.id,
          title: 'BayMax',
          body: tr(lang, alarm.id.startsWith('visit/review/') ? 'courseAlert' : 'visitAlert'),
          data: { at: String(alarm.timestamp), signature },
          android: {
            channelId: id,
            pressAction,
            visibility: AndroidVisibility.PRIVATE,
            category: AndroidCategory.REMINDER,
            timeoutAfter: 25 * 60 * 1000,
          },
        },
        {
          type: TriggerType.TIMESTAMP,
          timestamp: alarm.timestamp,
          ...(exact ? { alarmManager: { type: AlarmType.SET_EXACT_AND_ALLOW_WHILE_IDLE } } : {}),
        },
      );
    }
    return exact && alarms.length === items.filter((v) => Date.parse(v.remind_at) > now).length
      ? 'allowed'
      : 'limited';
  };
  const result = scheduledWork.then(sync);
  scheduledWork = result.then(
    () => {},
    () => {},
  );
  return result;
}

export function refreshAlarms(): Promise<void> {
  scheduledWork = scheduledWork.then(reconcile).catch(() => {
    console.warn('Failed to refresh medication reminders. Check notification and alarm access.');
  });
  return scheduledWork;
}

export async function hasAlarmPermission(family: boolean): Promise<boolean> {
  const settings = await notifee.getNotificationSettings();
  if (settings.authorizationStatus < AuthorizationStatus.AUTHORIZED) return false;
  if (!family && settings.android.alarm === AndroidNotificationSetting.DISABLED) return false;
  return !(await notifee.isChannelBlocked(channelId));
}

export async function requestAlarmPermission(): Promise<boolean> {
  try {
    const settings = await notifee.requestPermission();
    if (settings.authorizationStatus < AuthorizationStatus.AUTHORIZED) return false;
    if (await notifee.isChannelBlocked(channelId)) {
      await notifee.openNotificationSettings(channelId);
      return false;
    }
    if (
      Platform.OS === 'android' &&
      settings.android.alarm === AndroidNotificationSetting.DISABLED &&
      currentProfile()?.role !== 'CARETAKER'
    ) {
      await notifee.openAlarmPermissionSettings();
      // AppState's foreground handler rechecks after returning from Settings.
      return false;
    }
    await refreshAlarms();
    return true;
  } catch {
    return false;
  }
}

async function handleEvent({ type, detail }: Event) {
  const notification = detail.notification;
  const profile = currentProfile();
  if (!notification || !profile || notification.data?.recipient !== profile.id) return;
  const action = detail.pressAction?.id;
  if (type === EventType.ACTION_PRESS && action === ACTION_CALL && profile.role === 'CARETAKER') {
    const phone = String(notification.data.phone);
    if (/^\+91[6-9]\d{9}$/.test(phone)) await Linking.openURL('tel:' + phone);
    return;
  }
  if (!notification.id?.startsWith('med/')) return;
  const dose = currentDose(notification);
  if (type === EventType.DELIVERED) {
    // Both foreground and headless tasks read the durable record first. A
    // delivery already in flight must never speak an already-taken dose.
    if (!dose || dose.status === 'TAKEN' || dose.status === 'SNOOZED') {
      await notifee.cancelDisplayedNotification(notification.id);
    } else if (notification.body) {
      await announceReminder(profile, dose, notification.body);
    }
    await refreshAlarms();
  } else if (type === EventType.ACTION_PRESS && (action === ACTION_TAKEN || action === ACTION_SNOOZE)) {
    if (dose) logDose(dose, action === ACTION_TAKEN ? 'TAKEN' : 'SNOOZED');
    await notifee.cancelDisplayedNotification(notification.id);
    await Promise.all([waitForConfirmation(), refreshAlarms(), syncNow()]);
  }
}

type DataMessage = { data?: Record<string, unknown> };
type Notice = Record<string, string>;
const handling = new Set<string>();
async function handlePush({ data }: DataMessage) {
  const eventId = data?.event_id;
  if (typeof eventId !== 'string' || !/^[0-9a-f-]{36}$/i.test(eventId) || handling.has(eventId)) return;
  const owner = currentProfile()?.id;
  if (!owner) return;
  handling.add(eventId);
  try {
    // The push itself never contains a medicine, phone number or profile.
    // Fetch only while this account is still allowed to receive the event.
    const notice = await api<Notice>('/inbox/' + eventId);
    if (
      currentProfile()?.id !== owner ||
      notice.recipient_id !== owner ||
      notice.event_id !== eventId ||
      !(Date.parse(notice.expires_at) > Date.now())
    )
      return;
    if ((await present(notice)) && currentProfile()?.id === owner)
      await api('/inbox/' + eventId + '/ack', {});
  } catch {
    // Expired or revoked notices are unavailable. Network errors retry on resume.
  } finally {
    handling.delete(eventId);
  }
}

async function present(data: Notice): Promise<boolean> {
  const profile = currentProfile();
  if (!profile || data.recipient_id !== profile.id) return false;
  const lang = profile.preferred_language as Language;
  if (data.type === 'SCHEDULE_CHANGED') {
    if (!(await syncNow())) return false;
    await refreshAlarms();
  } else if (data.type === 'NUDGE' && profile.role === 'ELDER' && data.elder_id === profile.id) {
    const day = String(data.scheduled_date ?? today());
    const med = String(data.medication_id);
    const hhmm = String(data.scheduled_time);
    const dose = lookupDose(profile.id, day, med, hhmm);
    if (
      !dose ||
      day !== today() ||
      dose.medication.name !== data.med_name ||
      dose.status === 'TAKEN' ||
      dose.status === 'SNOOZED'
    )
      return false;
    await channel(lang);
    if (currentProfile()?.id !== profile.id) return false;
    await notifee.displayNotification(
      notificationFor(profile, {
        dose,
        timestamp: Date.now(),
        id: 'med/' + slotKey(med, day, hhmm),
      }),
    );
  } else if (data.type === 'STOCK') {
    const supplyChannel = 'medicine-supply';
    await notifee.createChannel({
      id: supplyChannel,
      name: tr(lang, 'stockTitle'),
      importance: AndroidImportance.DEFAULT,
      visibility: AndroidVisibility.PRIVATE,
    });
    if (currentProfile()?.id !== profile.id) return false;
    await notifee.displayNotification({
      id: 'stock/' + data.medication_id,
      title: tr(lang, 'stockTitle'),
      body: tr(lang, 'stockNotice'),
      data: { recipient: profile.id },
      android: {
        channelId: supplyChannel,
        importance: AndroidImportance.DEFAULT,
        visibility: AndroidVisibility.PRIVATE,
        pressAction,
        timeoutAfter: Math.max(1000, Date.parse(data.expires_at) - Date.now()),
      },
    });
  } else if (data.type === 'SOS' && profile.role === 'CARETAKER') {
    await channel(lang);
    if (currentProfile()?.id !== profile.id) return false;
    await notifee.displayNotification({
      id: 'sos/' + data.event_id,
      title: tr(lang, 'sosTitle'),
      body: tr(lang, 'sosNotice'),
      data: { recipient: profile.id },
      android: {
        channelId,
        importance: AndroidImportance.HIGH,
        visibility: AndroidVisibility.PRIVATE,
        pressAction,
        timeoutAfter: Math.max(1000, Date.parse(data.expires_at) - Date.now()),
      },
    });
  } else if (data.type === 'MISSED_DOSE' && profile.role === 'CARETAKER') {
    await channel(lang);
    if (currentProfile()?.id !== profile.id) return false;
    await notifee.displayNotification({
      id: 'missed/' + data.event_id,
      title: tr(lang, 'missedAlerts'),
      body: tr(lang, data.elder_name ? 'missedMessage' : 'missedAlert', {
        name: String(data.elder_name ?? ''),
        medicine: String(data.med_name),
        time: timeLabel(String(data.scheduled_time)),
      }),
      data: { recipient: profile.id, phone: String(data.phone_number) },
      android: {
        channelId,
        importance: AndroidImportance.HIGH,
        pressAction,
        visibility: AndroidVisibility.PRIVATE,
        actions: [
          {
            title: tr(lang, 'call'),
            pressAction: { id: ACTION_CALL, launchActivity: 'default' },
          },
        ],
      },
    });
  } else return false;
  return true;
}

let registered: string | undefined;
let registering = false;
let lastRecovery = 0;
export async function registerDevice(): Promise<void> {
  const owner = currentProfile()?.id;
  if (!FCM || !owner || registering) return;
  registering = true;
  try {
    if (registered !== owner) {
      const fcm_token = await FCM.getToken(FCM.getMessaging());
      if (currentProfile()?.id !== owner) return;
      await api('/profiles/device', { fcm_token });
      if (currentProfile()?.id !== owner) return;
      registered = owner;
    }
    if (Date.now() - lastRecovery >= 25000) {
      lastRecovery = Date.now();
      const { events } = await api<{ events: Notice[] }>('/inbox');
      for (const event of events) {
        if (currentProfile()?.id !== owner) break;
        await handlePush({ data: { event_id: event.event_id } });
      }
    }
  } catch {
    // Retry on the next successful sync.
    console.warn('Unable to register this device for care circle notifications.');
  } finally {
    registering = false;
  }
}

let installed = false;
export function installBackgroundHandlers() {
  if (installed) return;
  installed = true;
  installConfirmationListener();
  notifee.onForegroundEvent(handleEvent);
  notifee.onBackgroundEvent(handleEvent);
  if (FCM) {
    const messaging = FCM.getMessaging();
    FCM.onMessage(messaging, handlePush);
    FCM.setBackgroundMessageHandler(messaging, handlePush);
    FCM.onTokenRefresh(messaging, () => {
      registered = undefined;
      return registerDevice();
    });
  }
}

export async function clearAlarms(): Promise<void> {
  const previous = currentProfile();
  selectProfile(null);
  registered = undefined;
  lastRecovery = 0;
  // The app may be offline. Recipient checks still reject a previous
  // account's FCM messages after it signs out.
  if (FCM && previous) void api('/profiles/device', { fcm_token: null }).catch(() => {});
  scheduledWork = scheduledWork
    .then(() => notifee.cancelAllNotifications())
    .catch(() => {
      console.warn('Could not remove all reminders from the notification tray.');
    });
  return scheduledWork;
}
