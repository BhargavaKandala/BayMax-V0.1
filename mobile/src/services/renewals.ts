import { today, type Medication } from '../db/domain';
import type { Key } from '../i18n';
import type { Visit } from './appointments';
import { reviewDays, type MedicineLine } from './prescription';

export const renewalStates = {
  PENDING: 'reviewPending',
  APPROVED: 'renewApproved',
  DECLINED: 'renewDeclined',
  EXPIRED: 'applicationExpired',
  WITHDRAWN: 'applicationWithdrawn',
  CHANGED: 'scheduleChanged',
  APPLIED: 'renewApplied',
} as const satisfies Record<string, Key>;

export type Request = {
  id: string;
  days: number;
  prior_end: string;
  requested_at: string;
  expires_at: string;
};
export type Pending = Request & { line: MedicineLine; patient: string };
export type Decision = Request & {
  status: keyof typeof renewalStates;
  approved_days: number | null;
  starts_on: string | null;
  through_date: string | null;
  decided_at: string | null;
  applied_at: string | null;
};
export type Course = {
  medicine: Medication;
  status: 'ACTIVE' | 'ENDED' | 'ARCHIVED';
  due: number;
  taken: number;
  total: number;
  doctor: Visit['doctor'] | null;
  renewals: Decision[];
};

export const localDay = (iso: string) => iso.split('-').reverse().join('/');

export function extensionDates(prior: string, input: string, maximum = 90, now = Date.now()) {
  const days = reviewDays(input);
  if (!days || days > maximum) return null;
  const after = today(1, Date.parse(prior + 'T00:00:00+05:30'));
  const start = after > today(0, now) ? after : today(0, now);
  return { days, start, end: today(days - 1, Date.parse(start + 'T00:00:00+05:30')) };
}

export function actions(course: Course) {
  const current = course.renewals[0];
  const open = current && (current.status === 'APPROVED' || current.status === 'PENDING');
  const available = !!course.doctor && course.status !== 'ARCHIVED';
  return {
    ask: available && !open,
    withdraw: !!open,
    apply: available && current?.status === 'APPROVED' && !!current.through_date,
  };
}
