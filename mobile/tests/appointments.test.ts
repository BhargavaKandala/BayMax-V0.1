import assert from 'node:assert/strict';
import test from 'node:test';
import {
  availableTimes,
  range,
  visitStart,
  visitAlarms,
  upcoming,
  type Visit,
} from '../src/services/appointments';
import { languages, tr, type Key } from '../src/i18n';

const now = Date.parse('2027-01-01T12:00:00+05:30');
const base: Visit = {
  id: 'v1',
  status: 'OPEN',
  doctor: { id: 'd', full_name: 'Sample', registration: 'ABC', council: 'Sample' },
  starts_at: '2027-01-01T12:15:00+05:30',
  ends_at: '2027-01-01T12:30:00+05:30',
  can_join: false,
  can_cancel: true,
};

test('India time entry accepts local digits and rejects invalid, past and out-of-window times', () => {
  for (const time of ['12:15', '1215', '१२१५', '౧౨:౧౫', '௧௨௧௫', '১২১৫'])
    assert.equal(visitStart('2027-01-01', time, now), '2027-01-01T06:45:00.000Z');
  for (const value of ['12:00', '00:00', '235', '24:00', '1:71', '9', ''])
    assert.equal(visitStart('2027-01-01', value, now), null);
  assert.equal(visitStart('2027-01-15', '12:01', now), null);
  assert.equal(visitStart('2027-02-30', '17:30', now), null);
  assert.equal(range(base), '01/01 · 12:15–12:30 IST');
});
test('browse open visits and only offer same-doctor moves', () => {
  const other = { ...base, id: 'v2', doctor: { ...base.doctor!, id: 'second' } };
  const list: Visit[] = [
    base,
    other,
    { ...base, status: 'BOOKED' },
    { ...base, status: 'CANCELLED' },
    { ...base, starts_at: new Date(now).toISOString() },
  ];
  assert.deepEqual(availableTimes(list, undefined, now), [[base], [other]]);
  assert.deepEqual(availableTimes(list, other, now), [[other]]);
});
test('video room controls and booking copy exist for each language', () => {
  for (const lang of languages)
    for (const key of [
      'visitConsent',
      'visitTime',
      'visitMove',
      'callTitle',
      'callWaiting',
      'callLeave',
      'callConsent',
      'visitAlert',
      'visitPublishNote',
      'callRelayLive',
      'callRelayFailed',
      'callLost',
    ]) {
      assert.ok(tr(lang.code, key as Key).trim());
    }
});

test('visit alarms leave medication slots untouched and discard stale or cancelled times', () => {
  const slot = (id: string, delay: number) => ({
    id,
    starts_at: new Date(now + delay * 60000).toISOString(),
    remind_at: new Date(now + (delay - 10) * 60000).toISOString(),
    join_at: new Date(now + (delay - 5) * 60000).toISOString(),
    ends_at: new Date(now + (delay + 15) * 60000).toISOString(),
  });
  const late = slot('late', 70),
    soon = slot('soon', 30),
    due = slot('due', 10);
  assert.deepEqual(visitAlarms([late, due, soon], now, 49), [
    { id: 'visit/soon', timestamp: now + 1200000 },
  ]);
  assert.deepEqual(visitAlarms([late, soon], now, 50), []);
  assert.deepEqual(visitAlarms([], now, 0), []);
  assert.equal(upcoming([due], now - 1), undefined);
  assert.equal(upcoming([due], now)?.id, 'due');
  assert.equal(upcoming([due], now + 25 * 60000), undefined);
});
