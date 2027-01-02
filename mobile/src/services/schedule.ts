import { scheduledDays, today, timestamp, type Medication, type MedInput } from '../db/domain';

export const weekdays = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;

export function suggestions(names: string[], input: string) {
  const term = input.trim().toLowerCase();
  if (term.length < 2) return [];
  const found = names.filter((item) => item.toLowerCase() !== term && item.toLowerCase().includes(term));
  return found
    .sort((a, b) => Number(b.toLowerCase().startsWith(term)) - Number(a.toLowerCase().startsWith(term)))
    .slice(0, 5);
}

export function overlaps(edit: MedInput, medicines: Medication[]) {
  const days = scheduledDays(edit);
  return medicines.flatMap((m) => {
    if (!m.is_active || m.id === edit.id || m.elder_id !== edit.elder_id) return [];
    const shared = scheduledDays(m).filter((d) => days.includes(d));
    const times = m.reminder_times.filter((h) => edit.reminder_times.includes(h));
    return shared.length && times.length ? [{ id: m.id, name: m.name, days: shared, times }] : [];
  });
}

export function nextReminder(
  edit: MedInput,
  now = Date.now(),
  recorded: (day: string, time: string) => boolean = () => false,
) {
  const times = [...edit.reminder_times].sort();
  for (let offset = 0; offset <= 7; offset++) {
    const date = today(offset, now);
    if (edit.through_date && date > edit.through_date) break;
    if (!scheduledDays(edit).includes(new Date(date + 'T00:00:00Z').getUTCDay())) continue;
    for (const time of times) {
      const at = timestamp(date, time);
      const eligible = edit.through_date ? at > now : at >= Math.floor(now / 60000) * 60000;
      if (eligible && !recorded(date, time)) return new Date(at).toISOString();
    }
  }
  return null;
}
