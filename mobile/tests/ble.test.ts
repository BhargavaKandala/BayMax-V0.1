import test from 'node:test';
import assert from 'node:assert/strict';
import { decode } from '../src/services/bleReading';

const frame = (...bytes: number[]) => new DataView(Uint8Array.from(bytes).buffer);
const now = Date.parse('2026-12-20T09:00:00+05:30');
const clock = [0xea, 7, 12, 20, 8, 30, 0];

test('heart rate validates contact, optional fields and 8/16-bit pulse', () => {
  assert.equal(decode('PULSE', frame(6, 72)).value, 72);
  assert.equal(decode('PULSE', frame(1, 2, 1)).value, 258);
  assert.equal(decode('PULSE', frame(16, 70, 3, 0)).value, 70);
  for (const bytes of [[4, 80], [16, 80], [1, 22], [0, 0], []])
    assert.throws(() => decode('PULSE', frame(...bytes)));
});

test('blood pressure decodes SFLOAT and IST clock, rejects flags, kPa and invalid samples', () => {
  const bp = [0xb0, 0xf4, 78, 0, 90, 0];
  assert.deepEqual(decode('BP', frame(2, ...bp, ...clock), now), {
    kind: 'BP',
    value: 120,
    diastolic: 78,
    measured_at: '2026-12-20T03:00:00.000Z',
  });
  for (const bytes of [
    [1, ...bp],
    [16, ...bp, 1, 0],
    [0, 255, 7, 78, 0, 0, 0],
    [0, 80, 0, 90, 0, 0, 0],
    [2, ...bp],
  ])
    assert.throws(() => decode('BP', frame(...bytes), now));
});

test('glucose converts kg/L, applies signed time offset and rejects old, invalid and control samples', () => {
  const packet = [2, 1, 0, ...clock, 108, 0xb0, 0x11];
  assert.equal(decode('GLUCOSE', frame(...packet), now).value, 108);
  assert.equal(
    decode('GLUCOSE', frame(3, 1, 0, ...clock, 241, 255, 108, 0xb0, 17), now).measured_at,
    '2026-12-20T02:45:00.000Z',
  );
  for (const [i, v] of [
    [0, 6],
    [0, 0],
    [5, 13],
    [6, 28],
    [12, 0xfa],
  ]) {
    const invalid = [...packet];
    invalid[i] = v;
    assert.throws(() => decode('GLUCOSE', frame(...invalid), now));
  }
  assert.throws(() => decode('GLUCOSE', frame(...packet), now + 31 * 86400000));
  assert.throws(() => decode('GLUCOSE', frame(10, ...packet.slice(1), 1, 0), now));
});
