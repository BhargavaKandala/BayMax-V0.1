import test from 'node:test';
import assert from 'node:assert/strict';
import { summarize, shortDate, type Report } from '../src/doctorStats';

const report: Report = {
  as_of: '2026-01-03T19:00:00Z',
  expires_at: '2026-01-09T21:00:00Z',
  doses: null,
  readings: [
    '2026-01-03T18:59:00Z',
    '2026-01-03T18:31:00Z',
    '2025-12-28T18:30:00Z',
    '2025-12-28T18:29:59Z',
  ].map((measured_at, i) => ({
    measured_at,
    id: String(i),
    kind: 'BP',
    value: 120 + i * 3,
    diastolic: 70 + i,
  })),
};
test('doctor periods include today in India, leave gaps and weight each reading once', () => {
  const week = summarize(report, 'BP', 7);
  assert.equal(shortDate(week.start), '29/12');
  assert.equal(shortDate(week.end), '04/01');
  assert.equal(week.rows.length, 3);
  assert.deepEqual(
    week.daily.map((d) => d.value),
    [126, 121.5],
  );
  assert.deepEqual(week.average, { value: 123, diastolic: 71 });
  assert.equal(summarize(report, 'BP', 30).rows.length, 4);
  assert.equal(week.doses, null);
});
test('excluded vitals cannot enter dashboard cards, averages or trends', () => {
  const scoped = summarize({ ...report, vital_kinds: ['PULSE'] }, 'BP', 30);
  assert.deepEqual(scoped.items, []);
  assert.equal(scoped.average, null);
  assert.deepEqual(scoped.daily, []);
});
test('empty metrics stay empty and shared doses count records within the selected dates only', () => {
  const doses = report.readings.map((r) => ({ taken_at: r.measured_at, name: 'Sample' }));
  const summary = summarize({ ...report, doses }, 'PULSE', 7);
  assert.equal(summary.average, null);
  assert.equal(summary.daily.length, 0);
  assert.equal(summary.medicines.get('Sample'), 3);
  assert.equal(report.readings.length, 4);
});
