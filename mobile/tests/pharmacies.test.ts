import test from 'node:test';
import assert from 'node:assert/strict';
import {
  findPharmacies,
  valid,
  directory,
  parse,
  lookup,
  numberText,
  pins,
  distance,
  dial,
  destination,
} from '../src/services/pharmacies';

const origin = { latitude: 20, longitude: 75 };
const rows = [
  'n1|2000000|7501000|Sample|Bengaluru North, Karnātaka, 560001|+919000000000|1',
  'w2|2001000|7500000|Demo|Bangalore South, 560001||',
  'n3|2005000|7500000|Sample|City|+919000000001|',
  'n4|2010000|7500000|Distant|Far||1',
];

test('refill plans resolve exact listings only and keep fractional input invalid', () => {
  const shop = parse(directory().rows[0]);
  assert.deepEqual(lookup(shop.id), shop);
  assert.equal(lookup('n999999999999999'), undefined);
  assert.equal(lookup(''), undefined);
  assert.equal(numberText('१.৫'), '1.5');
  assert.equal(numberText('౧௪०'), '140');
});

test('offline directory has unique OSM ids, India coordinates and safe optional phone links', () => {
  const snapshot = directory();
  assert.match(snapshot.date, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(snapshot.rows.length > 0);
  const unique = new Set<string>();
  for (const row of snapshot.rows) {
    const data = row.split('|');
    assert.equal(data.length, 7);
    const p = parse(row);
    assert.match(p.id, /^[nwr]\d+$/);
    assert.ok(valid(p) && p.latitude > 6 && p.latitude < 38 && p.longitude > 67 && p.longitude < 99);
    assert.equal(p.phone, data[5]);
    assert.ok(['', '1'].includes(data[6]));
    assert.ok(!unique.has(p.id));
    unique.add(p.id);
  }
});
test('nearby search uses straight-line km and combines explicit 24/7 and phone filters', () => {
  const hits = findPharmacies(origin, false, false, rows);
  assert.deepEqual(
    hits.map((p) => p.id),
    ['n1', 'w2', 'n3'],
  );
  assert.ok(Math.abs(hits[0].km! - 1.045) < 0.003);
  assert.deepEqual(
    findPharmacies(origin, true, true, rows).map((p) => p.id),
    ['n1'],
  );
  assert.equal(findPharmacies(origin, false, true, rows).length, 2);
  assert.equal(distance(origin, origin), 0);
  assert.deepEqual(findPharmacies({ ...origin, latitude: NaN }, false, false, rows), []);
});
test('manual search supports accents, aliases, local digits, PIN and no-result cases', () => {
  assert.equal(findPharmacies('bangalore karnataka', false, false, rows)[0].id, 'n1');
  assert.equal(findPharmacies('BENGALURU', false, false, rows).length, 2);
  assert.equal(findPharmacies('౫౬౦౦౦౧', false, false, rows).length, 2);
  assert.equal(findPharmacies('sample', true, false, rows).length, 1);
  for (const q of ['  ', ',', 'unknown']) assert.deepEqual(findPharmacies(q, false, false, rows), []);
});
test('links allow only shop coordinates and a validated Indian phone number', () => {
  const p = parse(rows[0]);
  assert.equal(destination(p), 'https://www.google.com/maps/search/?api=1&query=20%2C75.01');
  assert.throws(() => destination({ latitude: 100, longitude: 2 }));
  assert.equal(dial(p.phone), 'tel:+919000000000');
  for (const raw of ['+919000000000,1', '*123#', 'javascript:alert(1)', '+91888', '+919000000000;']) {
    assert.equal(parse(rows[0].replace(p.phone, raw)).phone, '');
    assert.throws(() => dial(raw));
  }
});
test('map keeps true dots and separates labels for collocated shops', () => {
  const { labels } = pins(origin, Array(5).fill({ ...parse(rows[0]), ...origin }));
  for (const [i, p] of labels.entries()) {
    assert.equal(p.px, 150);
    assert.equal(p.py, 95);
    assert.ok(p.x >= 16 && p.x <= 284 && p.y >= 16 && p.y <= 174);
    assert.ok(labels.slice(0, i).every((q) => Math.hypot(q.x - p.x, q.y - p.y) >= 29.99));
  }
});
