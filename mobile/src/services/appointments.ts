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

export function visitStart(day: string, text: string, now = Date.now()) {
  const value = text.trim().replace(/[०-९০-৯௦-௯౦-౯]/g, (c) => String((c.charCodeAt(0) & 15) - 6));
  const parts = value.match(/^([01]?\d|2[0-3]):?([0-5]\d)$/);
  if (!parts) return null;
  const start = timestamp(day, parts[1].padStart(2, '0') + ':' + parts[2]);
  if (!Number.isFinite(start) || start <= now || start > now + 14 * 86400000 || today(0, start) !== day)
    return null;
  return new Date(start).toISOString();
}

export function availableTimes(openings: Visit[], move?: Visit, now = Date.now()) {
  const groups = new Map<string, Visit[]>();
  for (const slot of openings) {
    const id = slot.doctor?.id;
    if (
      !id ||
      slot.status !== 'OPEN' ||
      Date.parse(slot.starts_at) <= now ||
      (move && move.doctor?.id !== id)
    )
      continue;
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id)!.push(slot);
  }
  return [...groups.values()];
}

export function range(item: Visit) {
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
