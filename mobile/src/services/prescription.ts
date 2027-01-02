export const fields = {
  name: ['medName', 120],
  strength: ['rxStrength', 60],
  dose: ['dosage', 60],
  route: ['rxRoute', 60],
  frequency: ['frequency', 100],
  duration: ['rxDuration', 80],
  instructions: ['rxDirections', 240],
} as const;
export type MedicineLine = Record<keyof typeof fields, string>;
export const keys = Object.keys(fields) as (keyof MedicineLine)[];
export const emptyLine: MedicineLine = {
  name: '',
  strength: '',
  dose: '',
  route: '',
  frequency: '',
  duration: '',
  instructions: '',
};

export function complete(line: MedicineLine) {
  return keys.every(
    (k) => (k === 'instructions' || !!line[k].trim()) && line[k].trim().length <= fields[k][1],
  );
}

export function duplicate(lines: MedicineLine[], entry: MedicineLine, index: number) {
  const normalize = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();
  return (
    !!entry.name.trim() &&
    lines.some((line, i) => i !== index && normalize(line.name) === normalize(entry.name))
  );
}

export function reviewDays(value: string) {
  const digits = value.trim().replace(/[०-९০-৯௦-௯౦-౯]/g, (c) => String((c.charCodeAt(0) & 15) - 6));
  if (!digits) return null;
  return /^([1-9]|[1-8]\d|90)$/.test(digits) ? Number(digits) : undefined;
}
