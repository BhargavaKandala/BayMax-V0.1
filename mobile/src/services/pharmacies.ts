import type { Point } from './location';

export type Pharmacy = Point & {
  id: string;
  name: string;
  area: string;
  phone: string;
  allDay: boolean;
};
export type Match = Pharmacy & { km?: number };
export type Search = string | Point;
export const radius = 10;
export const pageSize = 5;

// Load the offline snapshot only when the directory opens. Never index a user's search.
export function directory(): { date: string; rows: string[] } {
  return require('../data/pharmacies.json');
}

export function parse(row: string): Pharmacy {
  const [id, lat, lon, name, area, number, always] = row.split('|');
  return {
    id,
    name,
    area,
    latitude: Number(lat) / 100000,
    longitude: Number(lon) / 100000,
    phone: /^\+91[1-9]\d{9}$/.test(number) ? number : '',
    allDay: always === '1',
  };
}

export function lookup(id: string) {
  const row = directory().rows.find((entry) => entry.startsWith(id + '|'));
  return row ? parse(row) : undefined;
}

// Preserve decimal points and other invalid input so "1.5" can never become "15".
export function numberText(value: string) {
  return value.replace(/[०-९০-৯௦-௯౦-౯]/g, (c) => String((c.charCodeAt(0) & 15) - 6));
}

function normalize(s: string) {
  return numberText(s)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\bbangalore\b/g, 'bengaluru')
    .replace(/\bbombay\b/g, 'mumbai');
}

const radians = Math.PI / 180;
export function valid(point: Point) {
  return (
    Number.isFinite(point.latitude) &&
    Number.isFinite(point.longitude) &&
    Math.abs(point.latitude) <= 90 &&
    Math.abs(point.longitude) <= 180
  );
}
export function distance(a: Point, b: Point) {
  const lat = (a.latitude - b.latitude) * radians,
    lon = (a.longitude - b.longitude) * radians;
  const h =
    Math.sin(lat / 2) ** 2 +
    Math.cos(a.latitude * radians) * Math.cos(b.latitude * radians) * Math.sin(lon / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function findPharmacies(
  search: Search,
  allDay: boolean,
  withPhone: boolean,
  rows = directory().rows,
) {
  const terms =
    typeof search === 'string'
      ? normalize(search)
          .split(/[\s,]+/)
          .filter(Boolean)
      : [];
  const result: Match[] = [];
  if (typeof search === 'string' ? !terms.length : !valid(search)) return result;
  for (const row of rows) {
    const item = parse(row);
    if (!valid(item) || (allDay && !item.allDay) || (withPhone && !item.phone)) continue;
    if (typeof search === 'string') {
      const haystack = normalize(item.name + ' ' + item.area);
      if (terms.every((term) => haystack.includes(term))) result.push(item);
    } else {
      if (Math.abs(item.latitude - search.latitude) > 0.1) continue;
      const km = distance(search, item);
      if (km <= radius) result.push({ ...item, km });
    }
  }
  return result.sort(
    (a, b) =>
      (a.km ?? 0) - (b.km ?? 0) ||
      Number(!a.name) - Number(!b.name) ||
      a.name.localeCompare(b.name) ||
      a.id.localeCompare(b.id),
  );
}

export function destination(item: Point) {
  if (!valid(item)) throw Error('Invalid coordinates');
  return (
    'https://www.google.com/maps/search/?api=1&query=' +
    encodeURIComponent(item.latitude + ',' + item.longitude)
  );
}
export function dial(number: string) {
  if (!/^\+91[1-9]\d{9}$/.test(number)) throw Error('Invalid phone');
  return 'tel:' + number;
}

// North-up, equal scale on both axes. Displace labels only, never the location dots.
export function pins(origin: Point, results: Match[]) {
  const farthest = Math.max(0.1, ...results.map((p) => distance(origin, p)));
  const occupied = [{ x: 150, y: 95 }];
  const labels = results.map((p) => {
    const px =
      150 +
      (74 * 111.195 * (p.longitude - origin.longitude) * Math.cos(origin.latitude * radians)) / farthest;
    const py = 95 - (74 * 111.195 * (p.latitude - origin.latitude)) / farthest;
    for (let r = 0; r <= 126; r += 7) {
      for (let i = 0; i < 16; i++) {
        const angle = (i * Math.PI) / 8;
        const x = px + r * Math.cos(angle),
          y = py + r * Math.sin(angle);
        if (
          x < 16 ||
          x > 284 ||
          y < 16 ||
          y > 174 ||
          occupied.some((q) => Math.hypot(q.x - x, q.y - y) < 30)
        )
          continue;
        occupied.push({ x, y });
        return { px, py, x, y };
      }
    }
    return { px, py, x: px, y: py };
  });
  return { labels, farthest };
}
