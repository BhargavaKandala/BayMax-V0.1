import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  clock,
  doseAt,
  planAlarms,
  timeLabel,
  timestamp,
  today,
  type Medication,
} from '../src/db/domain';
import {
  archiveMedication,
  dosesForDay,
  logDose,
  nextAlarms,
  pendingBatch,
  pendingCount,
  saveMedication,
  selectProfile,
  type MedInput,
} from '../src/db/repository';

const day = '2026-12-25'; // Friday
const input: MedInput = {
  elder_id: 'elder',
  name: 'Example',
  dosage: 'as directed',
  frequency_type: 'DAILY',
  food_instruction: 'ANYTIME',
  reminder_times: ['08:00', '20:00'],
  days_of_week: [0, 1, 2, 3, 4, 5, 6],
};
const medication: Medication = {
  ...input,
  id: '1',
  is_active: true,
  created_at: '2026-12-01T00:00:00Z',
  client_updated_at: '2026-12-01T00:00:00Z',
};

function elder(id: string) {
  selectProfile({ id, role: 'ELDER', preferred_language: 'en-IN', full_name: 'Test' });
}

test('Indian local midnight, 12-hour display, and explicit UTC timestamps', () => {
  const midnight = Date.parse('2026-12-24T18:30:00Z');
  assert.equal(today(0, midnight - 1), '2026-12-24');
  assert.equal(today(0, midnight), day);
  assert.equal(timestamp(day, '00:00'), midnight);
  assert.equal(clock('2026-12-24T18:30:00Z'), '00:00');
  assert.equal(timeLabel('00:01'), '12:01 AM');
  assert.equal(timeLabel('12:05'), '12:05 PM');
  assert.equal(timeLabel('23:59'), '11:59 PM');
});

test('rolling calendar creates exactly seven days and honours specific weekdays', () => {
  const now = timestamp(day, '07:59');
  const alarms = planAlarms([medication], [], now);
  assert.equal(alarms.length, 14);
  assert.equal(alarms[0].timestamp, now + 60_000);
  assert.equal(alarms.at(-1)?.dose.scheduled_date, '2026-12-31');
  const sundays = planAlarms(
    [{ ...medication, frequency_type: 'SPECIFIC_DAYS', days_of_week: [0] }],
    [],
    now,
  );
  assert.deepEqual(
    sundays.map((a) => a.dose.scheduled_date),
    ['2026-12-27', '2026-12-27'],
  );
  assert.equal(planAlarms([{ ...medication, is_active: false }], [], now).length, 0);
});

test('a new prescription does not generate misses before its first minute', (t) => {
  const now = timestamp(day, '08:01');
  t.mock.method(Date, 'now', () => now);
  elder('late');
  const med = saveMedication({ ...input, elder_id: 'late' });
  assert.deepEqual(
    dosesForDay('late').map((d) => d.scheduled_time),
    ['20:00'],
  );
  assert.equal(nextAlarms().length, 13);
  archiveMedication(med.id);
  assert.equal(nextAlarms().length, 0);
  assert.throws(() => saveMedication({ ...input, elder_id: 'late', id: med.id }));
});

test('missed transitions exactly five minutes after a scheduled slot', () => {
  const boundary = timestamp(day, '08:05');
  assert.equal(doseAt(medication, day, '08:00', undefined, boundary - 1).status, 'PENDING');
  assert.equal(doseAt(medication, day, '08:00', undefined, boundary).status, 'MISSED');
});

test('snoozes move one alarm by 10 minutes each and cannot be duplicated or exceed three', (t) => {
  let now = timestamp(day, '08:00');
  t.mock.method(Date, 'now', () => now);
  elder('snooze');
  saveMedication({ ...input, elder_id: 'snooze' });
  const original = dosesForDay('snooze')[0];
  for (let i = 1; i <= 3; i++) {
    assert.equal(logDose(original, 'SNOOZED'), 'ok');
    const snoozed = dosesForDay('snooze')[0];
    assert.equal(snoozed.status, 'SNOOZED');
    assert.equal(snoozed.snooze_count, i);
    const planned = nextAlarms();
    assert.equal(planned.length, 14);
    assert.equal(planned[0].timestamp, now + 600_000);
    if (i < 3) assert.equal(logDose(original, 'SNOOZED'), 'unavailable');
    now += 600_000;
  }
  assert.equal(logDose(original, 'SNOOZED'), 'limit');
  assert.equal(dosesForDay('snooze')[0].status, 'MISSED');
  assert.equal(logDose(original, 'TAKEN'), 'ok');
  assert.equal(logDose(original, 'TAKEN'), 'duplicate');
  assert.equal(logDose(original, 'SNOOZED'), 'duplicate');
  assert.equal(dosesForDay('snooze')[0].taken_at, new Date(now).toISOString());
  assert.equal(nextAlarms().length, 13);
  assert.equal(pendingCount(), 2);
  assert.equal(pendingBatch('snooze').dose_logs.length, 1);
});

test('previous-day snoozes survive midnight and taking one cancels its alarm', (t) => {
  let now = timestamp(day, '23:56');
  t.mock.method(Date, 'now', () => now);
  elder('midnight');
  saveMedication({ ...input, elder_id: 'midnight', reminder_times: ['23:56'] });
  const dose = dosesForDay('midnight')[0];
  assert.equal(logDose(dose, 'SNOOZED'), 'ok');
  now += 300_000;
  assert.equal(nextAlarms()[0].timestamp, timestamp('2026-12-26', '00:06'));
  assert.equal(logDose(dose, 'TAKEN'), 'ok');
  assert.equal(nextAlarms()[0].timestamp, timestamp('2026-12-26', '23:56'));
});

test('invalid schedules cannot poison the offline upload queue', () => {
  elder('elder');
  for (const reminder_times of [
    [],
    ['09:99'],
    ['24:01'],
    ['08:00', '08:00'],
    ['01:00', '02:00', '03:00', '04:00', '05:00'],
  ]) {
    assert.throws(() => saveMedication({ ...input, reminder_times }));
  }
  assert.throws(() =>
    saveMedication({ ...input, frequency_type: 'SPECIFIC_DAYS', days_of_week: [] }),
  );
  assert.throws(() => saveMedication({ ...input, name: ' ' }));
  assert.equal(pendingCount(), 0);
});

test('a stale screen cannot confirm a dosage changed by another device', (t) => {
  t.mock.method(Date, 'now', () => timestamp(day, '08:00'));
  elder('edited');
  const med = saveMedication({ ...input, elder_id: 'edited' });
  const stale = dosesForDay('edited')[0];
  saveMedication({ ...med, dosage: 'updated instructions' });
  assert.equal(logDose(stale, 'TAKEN'), 'unavailable');
  assert.equal(logDose(dosesForDay('edited')[0], 'TAKEN'), 'ok');
});
