import assert from 'node:assert/strict';
import test from 'node:test';
import { includesSlot, planAlarms, type Medication } from '../src/db/domain';
import {
  courseEnd,
  courseDosage,
  alreadyScheduled,
  reviewedVersions,
  emptyLine,
} from '../src/services/prescription';
import { nextReminder } from '../src/services/schedule';
import { allReminders, dueReviews, visitAlarms, upcoming } from '../src/services/appointments';

const start = '2027-01-31T19:00:00Z',
  now = Date.parse(start);
const entry = {
  ...emptyLine,
  name: 'Sample A',
  strength: 'test strength',
  dose: 'sample',
  route: 'example',
};
const med: Medication = {
  id: 'a',
  elder_id: 'elder',
  name: ' sample   A ',
  dosage: courseDosage(entry),
  food_instruction: 'ANYTIME',
  is_active: true,
  created_at: start,
  client_updated_at: start,
  frequency_type: 'DAILY',
  days_of_week: [0, 1, 2, 3, 4, 5, 6],
  reminder_times: ['08:00', '17:00'],
  through_date: '2027-02-02',
};

test('an inclusive end date uses India time and explicitly entered local digits', () => {
  for (const input of ['2', '२', '২', '௨', '౨']) assert.equal(courseEnd(input, now), '2027-02-02');
  for (const input of ['', '0', '91', '-1', '3 days']) assert.equal(courseEnd(input, now), undefined);
  assert.equal(courseEnd('1', now), '2027-02-01');
});

test('bounded schedules stop offline, even when a weekly day falls after the end', () => {
  assert.equal(
    includesSlot({ ...med, created_at: '2027-02-02T08:00:43+05:30' }, '2027-02-02', '08:00'),
    false,
  );
  assert.equal(includesSlot(med, '2027-02-02', '17:00'), true);
  assert.equal(includesSlot(med, '2027-02-03', '08:00'), false);
  assert.equal(planAlarms([med], [], now).length, 4);
  assert.equal(nextReminder({ ...med, frequency_type: 'SPECIFIC_DAYS', days_of_week: [3] }, now), null);
  assert.equal(planAlarms([{ ...med, through_date: null }], [], now).length, 14);
});

test('the draft keeps strength, dose and route, detects duplicates and reviews each version', () => {
  assert.equal(courseDosage(entry), 'test strength · sample · example');
  assert.equal(alreadyScheduled(entry, [med]), true);
  assert.equal(alreadyScheduled(entry, [{ ...med, is_active: false }]), false);
  assert.equal(
    alreadyScheduled({ ...entry, name: 'Aspirin' }, [{ ...med, name: 'aspirin tablets' }]),
    true,
  );
  assert.deepEqual(reviewedVersions([med]), { a: start });
});

test('suggested return dates never appear as booked visits and expire at midnight IST', () => {
  const review = {
    id: 'a',
    suggested: '2027-02-02',
    remind_at: '2027-02-02T09:00:00+05:30',
    ends_at: '2027-02-03T00:00:00+05:30',
  };
  const list = { now: start, items: [], reviews: [review] };
  assert.deepEqual(dueReviews(list), [review]);
  assert.deepEqual(dueReviews({ ...list, now: '2027-01-31T18:00:00Z' }), []);
  assert.deepEqual(dueReviews({ ...list, now: review.ends_at }), []);
  assert.equal(upcoming(list.items, Date.parse(review.remind_at)), undefined);
  assert.deepEqual(visitAlarms(allReminders(list), now, 49), [
    { id: 'visit/review/a', timestamp: Date.parse(review.remind_at) },
  ]);
  assert.deepEqual(visitAlarms(allReminders(list), now, 50), []);
  assert.deepEqual(visitAlarms(allReminders({ ...list, reviews: [] }), now, 0), []);
});
