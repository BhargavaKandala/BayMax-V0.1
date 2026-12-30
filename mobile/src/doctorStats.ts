import type { Kind, Reading } from './Vitals';

export type Report = {
  vital_kinds?: Kind[];
  allow_pdf?: boolean;
  as_of: string;
  expires_at: string;
  readings: Reading[];
  doses: { name: string; taken_at: string }[] | null;
};
const day = 86400000;
const ist = 330 * 60000;
export const indiaDay = (iso: string) => Math.floor((Date.parse(iso) + ist) / day);
export const shortDate = (d: number) =>
  new Date(d * day).toISOString().slice(5, 10).split('-').reverse().join('/');

function mean(rows: Reading[]) {
  const average = (key: 'value' | 'diastolic') =>
    Math.round((rows.reduce((n, r) => n + r[key]!, 0) * 10) / rows.length) / 10;
  return { value: average('value'), diastolic: rows[0].kind === 'BP' ? average('diastolic') : null };
}

export function summarize(report: Report, kind: Kind, period: 7 | 30) {
  const end = indiaDay(report.as_of),
    start = end - period + 1;
  const within = (date: string) =>
    indiaDay(date) >= start && Date.parse(date) <= Date.parse(report.as_of);
  const items = report.readings.filter(
    (r) => (!report.vital_kinds || report.vital_kinds.includes(r.kind)) && within(r.measured_at),
  );
  const rows = items.filter((r) => r.kind === kind);
  const groups = new Map<number, Reading[]>();
  for (const r of rows) {
    const d = indiaDay(r.measured_at);
    if (!groups.has(d)) groups.set(d, []);
    groups.get(d)!.push(r);
  }
  const daily = Array.from(groups, ([date, group]) => ({ date, ...mean(group) })).sort(
    (a, b) => a.date - b.date,
  );
  const doses = report.doses?.filter((d) => within(d.taken_at)) ?? null;
  const medicines = new Map<string, number>();
  for (const d of doses ?? []) medicines.set(d.name, (medicines.get(d.name) ?? 0) + 1);
  return { start, end, items, rows, daily, average: rows.length ? mean(rows) : null, doses, medicines };
}
