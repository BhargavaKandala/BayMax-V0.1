export type Food = 'BEFORE_FOOD' | 'AFTER_FOOD' | 'WITH_FOOD' | 'ANYTIME';
export type Profile = {
  id: string;
  full_name: string;
  preferred_language: string;
  role: 'ELDER' | 'CARETAKER';
};

export type MedInput = {
  id?: string;
  through_date?: string | null;
  elder_id: string;
  name: string;
  dosage: string;
  food_instruction: Food;
  frequency_type: 'DAILY' | 'SPECIFIC_DAYS';
  days_of_week: number[]; // 0 = Sunday
  reminder_times: string[];
};

export type Medication = MedInput & {
  id: string;
  is_active: boolean;
  slot_starts?: Record<string, number>;
  client_updated_at: string;
  created_at: string;
};

export type DoseLog = {
  id: string;
  medication_id: string;
  elder_id: string;
  scheduled_date: string;
  scheduled_time: string;
  status: 'PENDING' | 'TAKEN' | 'SNOOZED' | 'MISSED';
  snooze_count: number;
  taken_at: string | null;
  snoozed_until: string | null;
  client_updated_at: string;
};
export type Dose = Omit<DoseLog, 'id' | 'medication_id' | 'elder_id' | 'client_updated_at'> & {
  medication: Medication;
};
export type Batch = { medications: Medication[]; dose_logs: DoseLog[] };
export type SyncResult = {
  synced_medication_ids: string[];
  synced_dose_log_ids: string[];
  server_updates: Batch;
};
export const SNOOZE_MS = 10 * 60_000;
export const MAX_SNOOZES = 3;
export const GRACE_MS = 5 * 60_000;
const IST_MS = 330 * 60_000;

// Fixed India Standard Time throughout Stage 1, including on travelling devices.
export function today(offsetDays = 0, now = Date.now()): string {
  return new Date(now + IST_MS + offsetDays * 86_400_000).toISOString().slice(0, 10);
}

export function clock(iso?: string): string {
  return new Date((iso ? Date.parse(iso) : Date.now()) + IST_MS).toISOString().slice(11, 16);
}

export function timeLabel(hhmm: string): string {
  const h = Number(hhmm.slice(0, 2));
  return `${h % 12 || 12}:${hhmm.slice(3, 5)} ${h < 12 ? 'AM' : 'PM'}`;
}

export function timestamp(day: string, hhmm: string): number {
  return Date.parse(`${day}T${hhmm.slice(0, 5)}:00+05:30`);
}

export function slotKey(id: string, day: string, hhmm: string): string {
  return `${id}/${day}/${hhmm.slice(0, 5)}`;
}

export function logKey(log: DoseLog): string {
  return slotKey(log.medication_id, log.scheduled_date, log.scheduled_time);
}

export function scheduledDays(med: Pick<MedInput, 'frequency_type' | 'days_of_week'>) {
  return med.frequency_type === 'DAILY' ? [0, 1, 2, 3, 4, 5, 6] : med.days_of_week;
}

// Mirror the API for offline edits. A newly added time must not invent a missed dose.
export function updatedStarts(previous: Medication | undefined, edit: MedInput, updated: string) {
  const starts: Record<string, number> = {};
  if (!previous) return starts;
  for (const day of scheduledDays(edit)) {
    for (const time of edit.reminder_times) {
      const key = day + '/' + time;
      if (!scheduledDays(previous).includes(day) || !previous.reminder_times.includes(time)) {
        starts[key] = Math.floor(Date.parse(updated) / 60000);
      } else if (previous.slot_starts?.[key] !== undefined) starts[key] = previous.slot_starts[key];
    }
  }
  return starts;
}

export function includesSlot(med: Medication, day: string, hhmm: string): boolean {
  const weekday = new Date(day + 'T00:00:00Z').getUTCDay();
  return (
    med.is_active &&
    (!med.through_date ||
      (day <= med.through_date && timestamp(day, hhmm) > Date.parse(med.created_at))) &&
    med.reminder_times.includes(hhmm) &&
    (med.frequency_type === 'DAILY' || med.days_of_week.includes(weekday)) &&
    timestamp(day, hhmm) / 60000 >=
      Math.max(
        Math.floor(Date.parse(med.created_at) / 60000),
        med.slot_starts?.[weekday + '/' + hhmm] ?? 0,
      )
  );
}

export function doseAt(
  medication: Medication,
  scheduled_date: string,
  scheduled_time: string,
  log?: DoseLog,
  now = Date.now(),
): Dose {
  const snoozed_until = log?.snoozed_until ?? null;
  let status: Dose['status'] = 'PENDING';
  if (log?.status === 'TAKEN') status = 'TAKEN';
  else if (log?.status === 'SNOOZED' && snoozed_until && Date.parse(snoozed_until) > now) {
    status = 'SNOOZED';
  } else if (log?.status === 'MISSED' || now >= timestamp(scheduled_date, scheduled_time) + GRACE_MS) {
    status = 'MISSED';
  }
  return {
    medication,
    scheduled_date,
    scheduled_time,
    status,
    snoozed_until: status === 'SNOOZED' ? snoozed_until : null,
    snooze_count: log?.snooze_count ?? 0,
    taken_at: log?.taken_at ?? null,
  };
}

export function timeline(meds: Medication[], logs: DoseLog[], date: string, now = Date.now()): Dose[] {
  const bySlot = new Map(logs.map((log) => [logKey(log), log]));
  return meds
    .flatMap((med) =>
      med.reminder_times
        .filter((time) => includesSlot(med, date, time))
        .map((time) => doseAt(med, date, time, bySlot.get(slotKey(med.id, date, time)), now)),
    )
    .sort(
      (a, b) =>
        a.scheduled_time.localeCompare(b.scheduled_time) ||
        a.medication.name.localeCompare(b.medication.name),
    );
}

export type Alarm = { id: string; dose: Dose; timestamp: number };

export function planAlarms(
  meds: Medication[],
  logs: DoseLog[],
  now = Date.now(),
  repeat = false,
): Alarm[] {
  const alarms: Alarm[] = [];
  // A snooze from yesterday can still be outstanding just after midnight.
  for (let d = -1; d < 7; d++) {
    for (const dose of timeline(meds, logs, today(d, now), now)) {
      const { medication, scheduled_date, scheduled_time } = dose;
      if (dose.status === 'TAKEN' || dose.status === 'MISSED') continue;
      let when = dose.snoozed_until
        ? Date.parse(dose.snoozed_until)
        : timestamp(scheduled_date, scheduled_time);
      // Keep one trigger per slot. Reconciliation after delivery reuses the same
      // ID at two and four minutes, before the five-minute family escalation.
      if (repeat && !dose.snoozed_until && when <= now) {
        const step = 2 * 60_000;
        const next = (Math.floor((now - when) / step) + 1) * step;
        if (next < GRACE_MS) when += next;
      }
      if (when > now) {
        alarms.push({
          id: 'med/' + slotKey(medication.id, scheduled_date, scheduled_time),
          dose,
          timestamp: when,
        });
      }
    }
  }
  return alarms.sort((a, b) => a.timestamp - b.timestamp);
}
