import test from 'node:test';
import assert from 'node:assert/strict';
import { complete, duplicate, emptyLine, keys, reviewDays } from '../src/services/prescription';
import { availableTimes, suggestedDate, type Visit } from '../src/services/appointments';

const entry = {
  ...emptyLine,
  name: 'Sample A',
  strength: 'Example',
  dose: 'Sample',
  route: 'Demo',
  duration: 'Demo',
  frequency: 'Demo',
};

test('each prescription field is required except instructions', () => {
  assert.ok(complete(entry));
  for (const key of keys.filter((k) => k !== 'instructions')) {
    assert.equal(complete({ ...entry, [key]: '  ' }), false);
  }
  assert.equal(complete({ ...entry, instructions: 'x'.repeat(241) }), false);
  assert.equal(duplicate([entry], { ...entry, name: ' sample    A ' }, 1), true);
  assert.equal(duplicate([entry], entry, 0), false);
});
test('optional review interval accepts local digits and uses Indian calendar dates', () => {
  for (const n of ['15', '१५', '১৫', '௧௫', '౧౫']) assert.equal(reviewDays(n), 15);
  for (const n of ['0', '00', '2.5', '91', '-2']) assert.equal(reviewDays(n), undefined);
  assert.equal(reviewDays(''), null);
  assert.equal(reviewDays('90'), 90);
  assert.equal(suggestedDate('2026-12-30T20:00:00Z', 1), '01/01/2027');
});
test('follow-up openings belong to the original doctor after the first visit', () => {
  const now = Date.parse('2027-01-02T14:00:00+05:30');
  const opening: Visit = {
    id: 'a',
    doctor: { id: 'd1', full_name: 'A', council: 'A', registration: 'A' },
    status: 'OPEN',
    starts_at: new Date(now + 15 * 60000).toISOString(),
    ends_at: new Date(now + 30 * 60000).toISOString(),
    can_join: false,
    can_cancel: true,
  };
  const source = {
    id: 'visit',
    doctor: opening.doctor,
    starts_at: new Date(now).toISOString(),
    days: 2,
  };
  const other = { ...opening, doctor: { ...opening.doctor!, id: 'd2' } };
  assert.deepEqual(
    availableTimes(
      [other, { ...opening, starts_at: new Date(now + 60000).toISOString() }, opening],
      undefined,
      now,
      source,
    ),
    [[opening]],
  );
});
