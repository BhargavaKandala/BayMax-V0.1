import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { api, firebaseEnabled, get, type User } from './apiClient';
import { syncNow } from '../db/syncEngine';
import { currentProfile, timeLabel, today } from '../db/repository';
import { announceReminder, lookupDose } from './reminders';
import { tr } from '../i18n';

type Event = {
  event_id: string;
  type: 'NUDGE' | 'MISSED_DOSE' | 'SCHEDULE_CHANGED';
  recipient_id: string;
  elder_id: string;
  elder_name?: string;
  phone_number?: string;
  medication_id: string;
  med_name: string;
  scheduled_date: string;
  scheduled_time: string;
  expires_at: string;
};

function acceptable(event: Event, user: User) {
  if (event.recipient_id !== user.id || Date.parse(event.expires_at) <= Date.now()) return false;
  if (event.type === 'MISSED_DOSE') return user.role === 'CARETAKER';
  if (event.type !== 'NUDGE' || user.role !== 'ELDER' || event.scheduled_date !== today()) return false;
  const dose = lookupDose(user.id, event.scheduled_date, event.medication_id, event.scheduled_time);
  return (
    !!dose &&
    dose.status !== 'TAKEN' &&
    dose.status !== 'SNOOZED' &&
    dose.medication.name === event.med_name
  );
}

export function useInbox(user: User | null, enabled: boolean) {
  const [current, show] = useState<Event | null>(null);
  const announced = useRef('');
  const dismissals = useRef(new Set<string>());
  useEffect(() => {
    show(null);
    if (!user || !enabled || firebaseEnabled) return;
    let stopped = false;
    let running = false;
    function active() {
      return (
        !stopped &&
        AppState.currentState === 'active' &&
        !!get('token') &&
        currentProfile()?.id === user?.id
      );
    }
    async function read() {
      if (running || !user || !active()) return;
      running = true;
      try {
        const { events } = await api<{ events: Event[] }>('/inbox');
        if (!active()) return;
        const changes = events.filter((e) => e.type === 'SCHEDULE_CHANGED');
        if (changes.length && (await syncNow()) && active()) {
          for (const e of changes) dismissals.current.add(e.event_id);
        }
        if (!active()) return;
        const pending = events.find((e) => !dismissals.current.has(e.event_id) && acceptable(e, user));
        show((old) => (old?.event_id === pending?.event_id ? old : (pending ?? null)));
        if (pending && pending.event_id !== announced.current) {
          announced.current = pending.event_id;
          if (pending.type === 'NUDGE') {
            const d = lookupDose(
              user.id,
              pending.scheduled_date,
              pending.medication_id,
              pending.scheduled_time,
            );
            if (d)
              void announceReminder(
                user,
                d,
                tr(user.preferred_language, 'familyReminder', {
                  medicine: d.medication.name,
                  time: timeLabel(d.scheduled_time),
                }),
              );
          }
        }
        for (const id of dismissals.current) {
          if (!active()) return;
          await api('/inbox/' + id + '/ack', {});
          dismissals.current.delete(id);
        }
      } catch {
        // Keep the offline dose queue independent of foreground notices.
      } finally {
        running = false;
      }
    }
    void read();
    const timer = setInterval(read, 4000);
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') void read();
    });
    return () => {
      stopped = true;
      clearInterval(timer);
      listener.remove();
      dismissals.current.clear();
      announced.current = '';
    };
  }, [user?.id, user?.preferred_language, enabled]);

  const event = user && current && enabled && acceptable(current, user) ? current : null;
  function dismiss() {
    if (!event) return;
    const id = event.event_id;
    dismissals.current.add(id);
    show(null);
    void api('/inbox/' + id + '/ack', {}).catch(() => {
      /* retry on the next poll */
    });
  }
  return { event, dismiss };
}
