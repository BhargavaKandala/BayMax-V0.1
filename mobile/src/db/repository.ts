import {
  includesSlot,
  logKey,
  MAX_SNOOZES,
  planAlarms,
  slotKey,
  SNOOZE_MS,
  timeline,
  updatedStarts,
  timestamp,
  today,
  type Alarm,
  type Batch,
  type Dose,
  type DoseLog,
  type Medication,
  type MedInput,
  type Profile,
  type SyncResult,
} from './domain';
import { store, uuid } from './storage';

export { clock, timeLabel, today } from './domain';
export type { Dose, Food, Medication, MedInput, Profile } from './domain';

type Change = 'schedule' | 'recorded' | 'snoozed' | 'sync' | 'profile';
type Listener = (change: Change) => void;
const listeners = new Set<Listener>();
function announce(change: Change) {
  for (const listener of listeners) listener(change);
}

export function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function currentProfile() {
  return store.account();
}

export function selectProfile(profile: Profile | null) {
  // Never serialize extra fields from the API profile, e.g. phone or invite code.
  if (profile) {
    const { id, full_name, preferred_language, role } = profile;
    store.select({ id, full_name, preferred_language, role });
  } else store.select(null);
  announce('profile');
}

function requireOwner(elder: string): string {
  const profile = currentProfile();
  if (!profile || (profile.role === 'ELDER' && elder !== profile.id)) throw Error('Wrong account');
  return profile.id;
}

function nextUpdate(previous?: string): string {
  return new Date(Math.max(Date.now(), previous ? Date.parse(previous) + 1 : 0)).toISOString();
}

export function listMedications(elder: string, day = today()): Medication[] {
  const owner = currentProfile()?.id;
  return owner
    ? store
        .list(owner, 'medications', { elder })
        .filter((m) => m.is_active && (!m.through_date || m.through_date >= day))
    : [];
}

export function saveMedication(input: MedInput): Medication {
  const owner = requireOwner(input.elder_id);
  const previous = input.id ? store.get(owner, 'medications', input.id) : undefined;
  if (input.id && (!previous?.is_active || previous.elder_id !== input.elder_id)) {
    throw Error('Cannot edit this medication');
  }
  const times = [...new Set(input.reminder_times)].sort();
  const days =
    input.frequency_type === 'DAILY' ? [0, 1, 2, 3, 4, 5, 6] : [...new Set(input.days_of_week)].sort();
  const name = input.name.trim(),
    dosage = input.dosage.trim();
  if (
    (previous?.through_date && (name !== previous.name || dosage !== previous.dosage)) ||
    !name ||
    !dosage ||
    name.length > 150 ||
    dosage.length > 60 ||
    !times.length ||
    times.length > 4 ||
    times.length !== input.reminder_times.length ||
    times.some((t) => !/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) ||
    !days.length ||
    days.some((d) => !Number.isInteger(d) || d < 0 || d > 6)
  ) {
    throw Error('Invalid medication');
  }
  const updated = nextUpdate(previous?.client_updated_at);
  const medication: Medication = {
    id: previous?.id ?? uuid(),
    elder_id: input.elder_id,
    name,
    dosage,
    food_instruction: input.food_instruction,
    frequency_type: input.frequency_type,
    days_of_week: days,
    reminder_times: times,
    is_active: true,
    created_at: previous?.created_at ?? updated,
    ...(previous?.through_date ? { through_date: previous.through_date } : {}),
    slot_starts: updatedStarts(previous, input, updated),
    client_updated_at: updated,
  };
  store.put(owner, 'medications', medication.id, medication, 'PENDING');
  announce('schedule');
  return medication;
}

export function archiveMedication(id: string) {
  const owner = currentProfile()?.id;
  if (!owner) return;
  const med = store.get(owner, 'medications', id);
  if (!med?.is_active) return;
  store.put(
    owner,
    'medications',
    id,
    {
      ...med,
      is_active: false,
      client_updated_at: nextUpdate(med.client_updated_at),
    },
    'PENDING',
  );
  announce('schedule');
}

export function dosesForDay(elder: string, date = today()): Dose[] {
  const owner = currentProfile()?.id;
  if (!owner) return [];
  return timeline(listMedications(elder, date), store.list(owner, 'dose_logs', { elder, date }), date);
}

export function nextAlarms(now = Date.now()): Alarm[] {
  const profile = currentProfile();
  if (!profile || profile.role !== 'ELDER') return [];
  // A future dose can only have a log if it was recorded early, e.g. taken in advance.
  const logs = Array.from({ length: 8 }, (_, i) =>
    store.list(profile.id, 'dose_logs', { elder: profile.id, date: today(i - 1, now) }),
  ).flat();
  return planAlarms(listMedications(profile.id, today(-1, now)), logs, now, true);
}

export type LogResult = 'ok' | 'duplicate' | 'limit' | 'unavailable';

export function logDose(dose: Dose, action: 'TAKEN' | 'SNOOZED'): LogResult {
  const profile = currentProfile();
  if (!profile || profile.role !== 'ELDER' || profile.id !== dose.medication.elder_id)
    return 'unavailable';
  const owner = profile.id;
  const { medication, scheduled_time: time, scheduled_date: date } = dose;
  const key = slotKey(medication.id, date, time);
  const result = store.transaction<LogResult>(() => {
    // Reread inside the transaction. A notification and the screen can race.
    const med = store.get(owner, 'medications', medication.id);
    const old = store.get(owner, 'dose_logs', key);
    if (old?.status === 'TAKEN') return 'duplicate';
    if (
      !med ||
      !includesSlot(med, date, time) ||
      med.elder_id !== owner ||
      med.client_updated_at !== medication.client_updated_at
    )
      return 'unavailable';
    const now = Date.now();
    const count = old?.snooze_count ?? 0;
    if (action === 'SNOOZED') {
      if (count >= MAX_SNOOZES) return 'limit';
      if (
        now + SNOOZE_MS < timestamp(date, time) ||
        (old?.snoozed_until && Date.parse(old.snoozed_until) > now)
      )
        return 'unavailable';
    }
    const updated = nextUpdate(old?.client_updated_at);
    store.put(
      owner,
      'dose_logs',
      key,
      {
        id: old?.id ?? uuid(),
        medication_id: med.id,
        elder_id: owner,
        scheduled_date: date,
        scheduled_time: time,
        status: action,
        snooze_count: count + Number(action === 'SNOOZED'),
        taken_at: action === 'TAKEN' ? new Date(now).toISOString() : null,
        snoozed_until: action === 'SNOOZED' ? new Date(now + SNOOZE_MS).toISOString() : null,
        client_updated_at: updated,
      },
      'PENDING',
    );
    return 'ok';
  });
  if (result === 'ok') announce(action === 'TAKEN' ? 'recorded' : 'snoozed');
  return result;
}

export function pendingBatch(owner: string): Batch {
  return {
    medications: store.list(owner, 'medications', { pending: true }),
    dose_logs: store.list(owner, 'dose_logs', { pending: true }),
  };
}

export function pendingCount(): number {
  const owner = currentProfile()?.id;
  if (!owner) return 0;
  const batch = pendingBatch(owner);
  return batch.medications.length + batch.dose_logs.length;
}

function newer(a: Medication | DoseLog, b: Medication | DoseLog) {
  return Date.parse(a.client_updated_at) > Date.parse(b.client_updated_at);
}

export function mergeReply(owner: string, sent: Batch, result: SyncResult): void {
  if (currentProfile()?.id !== owner) return;
  const ackMeds = new Set(result.synced_medication_ids);
  const ackLogs = new Set(result.synced_dose_log_ids);
  let changed = false;
  store.transaction(() => {
    // Only acknowledge the exact version transmitted. The user can edit the
    // schedule or take a snoozed dose while the network request is in flight.
    for (const med of sent.medications) {
      const local = store.get(owner, 'medications', med.id);
      if (ackMeds.has(med.id) && local?.client_updated_at === med.client_updated_at) {
        // Several edits can collapse into a single offline upload. Use the server's
        // effective starts for this exact revision without overwriting a newer edit.
        const accepted = result.server_updates.medications.find(
          (m) =>
            m.id === med.id && Date.parse(m.client_updated_at) === Date.parse(med.client_updated_at),
        );
        store.put(owner, 'medications', med.id, accepted ?? med, 'SYNCED');
        changed = true;
      }
    }
    for (const log of sent.dose_logs) {
      const key = logKey(log);
      const local = store.get(owner, 'dose_logs', key);
      if (ackLogs.has(log.id) && local?.client_updated_at === log.client_updated_at) {
        store.put(owner, 'dose_logs', key, log, 'SYNCED');
        changed = true;
      }
    }
    for (const med of result.server_updates.medications) {
      const local = store.get(owner, 'medications', med.id);
      if (local && !newer(med, local)) continue;
      store.put(owner, 'medications', med.id, med, 'SYNCED');
      changed = true;
    }
    for (const log of result.server_updates.dose_logs) {
      const key = logKey(log);
      const local = store.get(owner, 'dose_logs', key);
      // An overdue worker must never undo an offline confirmation.
      if (local?.status === 'TAKEN' && log.status !== 'TAKEN') continue;
      if (local && !newer(log, local) && !(log.status === 'TAKEN' && local.status !== 'TAKEN')) continue;
      store.put(owner, 'dose_logs', key, log, 'SYNCED');
      changed = true;
    }
  });
  if (changed) announce('sync');
}
