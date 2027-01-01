import test from 'node:test';
import assert from 'node:assert/strict';
import { includesSlot, timestamp, updatedStarts, type Medication } from '../src/db/domain';
import { nextReminder, overlaps, suggestions } from '../src/services/schedule';
import { dosesForDay, logDose, saveMedication, selectProfile, nextAlarms } from '../src/db/repository';

const day = '2026-12-25'; // Friday
const early = new Date(timestamp(day, '06:00')).toISOString();
const base: Medication = {
  id: 'one',
  elder_id: 'owner',
  name: 'Sample',
  dosage: 'Example',
  food_instruction: 'ANYTIME',
  frequency_type: 'DAILY',
  days_of_week: [0, 1, 2, 3, 4, 5, 6],
  reminder_times: ['08:00', '20:00'],
  created_at: early,
  client_updated_at: early,
  is_active: true,
};

test('autocomplete prioritizes prefixes and finds a name in the middle', () => {
  const names = ['One Sample', 'Sample One', 'Sample', 'Other'];
  assert.deepEqual(suggestions(names, ' Sample '), ['Sample One', 'One Sample']);
  assert.deepEqual(suggestions(names, 's'), []);
});
test('shared times must overlap on a weekday for the same elder', () => {
  const edit: Medication = {
    ...base,
    id: 'two',
    frequency_type: 'SPECIFIC_DAYS',
    days_of_week: [2, 5],
    reminder_times: ['08:00'],
  };
  assert.deepEqual(
    overlaps(edit, [
      base,
      edit,
      { ...base, id: 'three', is_active: false },
      { ...base, id: 'four', elder_id: 'other' },
      { ...edit, id: 'five', days_of_week: [1] },
    ]),
    [{ id: 'one', name: 'Sample', days: [2, 5], times: ['08:00'] }],
  );
});
test('preview skips confirmed slots, crosses India midnight and can roll seven days ahead', () => {
  const now = timestamp(day, '19:00');
  assert.equal(
    nextReminder(base, now, (_, time) => time === '20:00'),
    new Date(timestamp('2026-12-26', '08:00')).toISOString(),
  );
  assert.equal(
    nextReminder(
      { ...base, frequency_type: 'SPECIFIC_DAYS', days_of_week: [5], reminder_times: ['08:00'] },
      now,
    ),
    new Date(timestamp('2027-01-01', '08:00')).toISOString(),
  );
});
test('new weekdays start at the edit, including when the clock time already exists', () => {
  const prev: Medication = { ...base, frequency_type: 'SPECIFIC_DAYS', days_of_week: [1] };
  const slots = updatedStarts(prev, base, new Date(timestamp(day, '14:00')).toISOString());
  assert.equal(includesSlot({ ...base, slot_starts: slots }, day, '08:00'), false);
  assert.equal(includesSlot({ ...base, slot_starts: slots }, day, '20:00'), true);
  assert.equal(slots['1/08:00'], undefined);
});
test('offline editing preserves the taken slot and does not backfill a missed or repeated alarm', (t) => {
  let now = timestamp(day, '08:00');
  t.mock.method(Date, 'now', () => now);
  selectProfile({ id: base.elder_id, role: 'ELDER', full_name: 'Test', preferred_language: 'en-IN' });
  const med = saveMedication({ ...base, id: undefined });
  assert.equal(logDose(dosesForDay(base.elder_id)[0], 'TAKEN'), 'ok');
  now = timestamp(day, '12:00');
  const changed = saveMedication({ ...med, reminder_times: ['08:00', '10:00', '18:00'] });
  now = timestamp(day, '13:00');
  saveMedication({ ...changed, dosage: 'Updated example' });
  assert.deepEqual(
    dosesForDay(base.elder_id).map((d) => [d.scheduled_time, d.status]),
    [
      ['08:00', 'TAKEN'],
      ['18:00', 'PENDING'],
    ],
  );
  assert.equal(nextAlarms(now)[0].timestamp, timestamp(day, '18:00'));
  assert.equal(dosesForDay(base.elder_id, '2026-12-26').length, 3);
});
