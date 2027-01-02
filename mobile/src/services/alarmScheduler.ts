import { currentProfile, nextAlarms, selectProfile } from '../db/repository';
import { tr, type Language } from '../i18n';
import { announceReminder, installConfirmationListener, lookupDose, reminderText } from './reminders';

import type { Reminder } from './appointments';

export async function syncVisitAlarms(
  _items: Reminder[],
  _lang: Language,
  _token: string,
  _ask = false,
) {
  return 'browser' as 'browser' | 'allowed' | 'limited' | 'blocked';
}

// Browser preview only. Open tabs can announce a dose, but the browser cannot
// wake a locked phone. Native builds use alarmScheduler.native.ts instead.
const timers = new Map<string, ReturnType<typeof setTimeout>>();

function cancelTimers() {
  for (const timer of timers.values()) clearTimeout(timer);
  timers.clear();
}

export function installBackgroundHandlers() {
  installConfirmationListener();
}

export async function hasAlarmPermission(_family: boolean): Promise<boolean> {
  return typeof Notification !== 'undefined' && Notification.permission === 'granted';
}

export async function requestAlarmPermission(): Promise<boolean> {
  if (typeof Notification === 'undefined') return false;
  try {
    return (await Notification.requestPermission()) === 'granted';
  } catch {
    return false;
  }
}

export async function refreshAlarms(): Promise<void> {
  cancelTimers();
  const profile = currentProfile();
  if (profile?.role !== 'ELDER') return;
  const lang = profile.preferred_language as Language;
  for (const { id, dose, timestamp } of nextAlarms()) {
    const timer = setTimeout(
      () => {
        timers.delete(id);
        if (currentProfile()?.id !== profile.id) return;
        const current = lookupDose(
          profile.id,
          dose.scheduled_date,
          dose.medication.id,
          dose.scheduled_time,
        );
        if (!current || current.status === 'TAKEN' || current.status === 'SNOOZED') return;
        const body = reminderText(profile, current, timestamp);
        void announceReminder(profile, current, body);
        if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
          try {
            new Notification(tr(lang, 'reminder'), { body, tag: id });
          } catch {
            /* Some mobile browsers only support service worker notifications. */
          }
        }
      },
      Math.max(0, timestamp - Date.now()),
    );
    timers.set(id, timer);
  }
}

export async function clearAlarms(): Promise<void> {
  cancelTimers();
  selectProfile(null);
}

export async function registerDevice(): Promise<void> {
  // FCM registration is restricted to the native app.
}
