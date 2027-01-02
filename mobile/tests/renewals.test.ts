import assert from 'node:assert/strict';
import test from 'node:test';
import {
  actions,
  extensionDates,
  renewalStates,
  type Decision,
  type Course,
} from '../src/services/renewals';
import { languages, tr } from '../src/i18n';

const instant = Date.parse('2027-01-31T19:00:00Z');
test('an extension begins after the current end date and includes its final day', () => {
  for (const input of ['4', '४', '৪', '௪', '౪']) {
    assert.deepEqual(extensionDates('2027-02-28', input, 5, instant), {
      days: 4,
      start: '2027-03-01',
      end: '2027-03-04',
    });
  }
  assert.deepEqual(extensionDates('2027-12-31', '1', 1, instant), {
    days: 1,
    start: '2028-01-01',
    end: '2028-01-01',
  });
});
test('restarting after a gap uses the current India date and rejects over-approval', () => {
  assert.deepEqual(extensionDates('2027-01-12', '2', 3, instant), {
    days: 2,
    start: '2027-02-01',
    end: '2027-02-02',
  });
  for (const input of ['', '0', '4', '-1', '3.5', '91'])
    assert.equal(extensionDates('2027-02-10', input, 3, instant), null);
});
test('only a valid approval can change reminders', () => {
  const course = (status: keyof typeof renewalStates, valid = true) =>
    ({
      status: 'ACTIVE',
      doctor: valid ? { id: 'doctor' } : null,
      renewals: [{ status, through_date: '2027-02-05' } as Decision],
    }) as Course;
  for (const status of [
    'PENDING',
    'APPROVED',
    'DECLINED',
    'EXPIRED',
    'WITHDRAWN',
    'CHANGED',
    'APPLIED',
  ] as const) {
    assert.equal(actions(course(status)).apply, status === 'APPROVED');
    assert.equal(actions(course(status)).ask, !['APPROVED', 'PENDING'].includes(status));
    assert.equal(actions(course(status, false)).apply, false);
    assert.equal(actions({ ...course(status), status: 'ARCHIVED' }).ask, false);
    for (const lang of languages) assert.ok(tr(lang.code, renewalStates[status]));
  }
});
