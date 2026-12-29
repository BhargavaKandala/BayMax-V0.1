import type { Kind, Reading } from '../Vitals';

export type Sample = Omit<Reading, 'id'>;

// Bluetooth SIG 11073 SFLOAT, little endian. Reserved words include NaN and infinities.
function decimal(d: DataView, offset: number) {
  const raw = d.getUint16(offset, true);
  if (raw >= 0x07fe && raw <= 0x0802) throw Error();
  return ((raw << 20) >> 20) * 10 ** ((raw << 16) >> 28);
}

// Meters report local wall time. BayMax expects the meter clock set to India time.
function localTime(d: DataView, i: number, offset = 0) {
  const year = d.getUint16(i, true);
  const parts = Array.from({ length: 5 }, (_, j) => d.getUint8(i + 2 + j));
  const [m, day, h, min, s] = parts;
  const date = new Date(Date.UTC(year, m - 1, day, h, min, s));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== m - 1 ||
    date.getUTCDate() !== day ||
    h > 23 ||
    min > 59 ||
    s > 59
  )
    throw Error();
  return date.getTime() + (offset - 330) * 60000;
}

export function decode(kind: Kind, d: DataView, now = Date.now()): Sample {
  const flags = d.getUint8(0);
  let time = now,
    value: number,
    diastolic: number | null = null;
  if (kind === 'PULSE') {
    const end = 2 + (flags & 1) + (flags & 8 ? 2 : 0);
    if (
      flags & 0xe0 ||
      (flags & 6) === 4 ||
      (flags & 16 ? d.byteLength < end + 2 || (d.byteLength - end) % 2 : d.byteLength !== end)
    )
      throw Error();
    value = flags & 1 ? d.getUint16(1, true) : d.getUint8(1);
  } else if (kind === 'BP') {
    // Reject kPa and device warning flags rather than labeling them as mmHg.
    const end = 7 + (flags & 2 ? 7 : 0) + (flags & 4 ? 2 : 0) + (flags & 8 ? 1 : 0);
    if (
      flags & 0xe1 ||
      d.byteLength !== end + (flags & 16 ? 2 : 0) ||
      (flags & 16 && d.getUint16(end, true))
    )
      throw Error();
    if (flags & 2) time = localTime(d, 7);
    value = Math.round(decimal(d, 1));
    diastolic = Math.round(decimal(d, 3));
    if (diastolic < 1 || diastolic >= value) throw Error();
  } else {
    const pos = flags & 1 ? 12 : 10;
    // Require a mass concentration, reject control solution and sensor warnings.
    if (
      flags & 0xe4 ||
      !(flags & 2) ||
      d.byteLength !== pos + 3 + (flags & 8 ? 2 : 0) ||
      (d.getUint8(pos + 2) & 15) === 10 ||
      (flags & 8 && d.getUint16(pos + 3, true))
    )
      throw Error();
    time = localTime(d, 3, flags & 1 ? d.getInt16(10, true) : 0);
    value = Math.round(decimal(d, pos) * 100000); // kg/L to mg/dL
  }
  if (value < 1 || value > 9999 || time > now + 60000 || time < now - 30 * 86400000) throw Error();
  return { kind, value, diastolic, measured_at: new Date(time).toISOString() };
}
