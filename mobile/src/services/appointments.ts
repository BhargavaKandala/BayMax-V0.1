import { clock, timestamp, today } from '../db/domain';

export type Visit = {
  id: string;
  status: 'OPEN' | 'BOOKED' | 'CANCELLED' | 'ENDED' | 'UNAVAILABLE';
  starts_at: string;
  ends_at: string;
  doctor?: { id: string; full_name: string; council: string; registration: string };
  patient?: string | null;
  can_join: boolean;
  can_cancel: boolean;
};

export type Reminder = Pick<Visit, 'id' | 'starts_at' | 'ends_at'> & {
  remind_at: string;
  join_at: string;
};
export type ReturnReminder = Pick<Reminder, 'id' | 'remind_at' | 'ends_at'> & { suggested: string };
export type ReminderList = { now: string; items: Reminder[]; reviews?: ReturnReminder[] };

export function dueReviews({ now, reviews = [] }: ReminderList) {
  const at = Date.parse(now);
  return reviews.filter((r) => r.suggested <= today(1, at) && Date.parse(r.ends_at) > at);
}
export function allReminders({ items, reviews = [] }: ReminderList): Reminder[] {
  return [
    ...items,
    ...reviews.map((r) => ({
      ...r,
      id: 'review/' + r.id,
      starts_at: r.remind_at,
      join_at: r.remind_at,
    })),
  ];
}
export function upcoming(items: Reminder[], now: number) {
  return items.find((v) => Date.parse(v.remind_at) <= now && now < Date.parse(v.ends_at));
}

// Android allows 50 pending timestamp triggers. Medication doses take priority.
export function visitAlarms(items: Reminder[], now: number, otherTriggers: number) {
  return items
    .filter((v) => Date.parse(v.remind_at) > now && Date.parse(v.starts_at) > now)
    .sort((a, b) => Date.parse(a.remind_at) - Date.parse(b.remind_at))
    .slice(0, Math.max(0, 50 - otherTriggers))
    .map((v) => ({ id: 'visit/' + v.id, timestamp: Date.parse(v.remind_at) }));
}

export function visitStart(day: string, text: string, now = Date.now()) {
  const value = text.trim().replace(/[०-९০-৯௦-௯౦-౯]/g, (c) => String((c.charCodeAt(0) & 15) - 6));
  const parts = value.match(/^([01]?\d|2[0-3]):?([0-5]\d)$/);
  if (!parts) return null;
  const start = timestamp(day, parts[1].padStart(2, '0') + ':' + parts[2]);
  if (!Number.isFinite(start) || start <= now || start > now + 14 * 86400000 || today(0, start) !== day)
    return null;
  return new Date(start).toISOString();
}

export type FollowUp = Pick<Visit, 'id' | 'doctor' | 'starts_at'> & { days: number | null };

export function suggestedDate(start: string, days: number) {
  return today(days, Date.parse(start)).split('-').reverse().join('/');
}

export function availableTimes(openings: Visit[], move?: Visit, now = Date.now(), follow?: FollowUp) {
  const groups = new Map<string, Visit[]>();
  for (const slot of openings) {
    const id = slot.doctor?.id;
    if (
      !id ||
      slot.status !== 'OPEN' ||
      Date.parse(slot.starts_at) <= now ||
      (move && move.doctor?.id !== id) ||
      (follow &&
        (follow.doctor?.id !== id ||
          Date.parse(slot.starts_at) < Date.parse(follow.starts_at) + 15 * 60000))
    )
      continue;
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id)!.push(slot);
  }
  return [...groups.values()];
}

export function range(item: Pick<Visit, 'starts_at' | 'ends_at'>) {
  const start = Date.parse(item.starts_at);
  const day = today(0, start);
  return (
    day.slice(8) +
    '/' +
    day.slice(5, 7) +
    ' · ' +
    clock(item.starts_at) +
    '–' +
    clock(item.ends_at) +
    ' IST'
  );
}
