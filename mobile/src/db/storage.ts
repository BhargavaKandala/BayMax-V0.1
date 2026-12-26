import type { Filter, State, Store, Table, Tables } from './schema';

// Browser preview only. Metro resolves storage.native.ts to SQLite on Android/iOS.
// Keep the active identity tab-local, but retain offline changes across restarts.
const accountKey = 'medsociete.active';
const prefix = (owner: string, table: Table) => `medsociete.${owner}.${table}.`;
const memory = new Map<string, string>();
let staged: Map<string, string> | undefined;
function read(key: string) {
  return (
    staged?.get(key) ??
    (typeof localStorage !== 'undefined' ? localStorage.getItem(key) : memory.get(key))
  );
}
function write(key: string, value: string) {
  if (typeof localStorage !== 'undefined') localStorage.setItem(key, value);
  else memory.set(key, value);
}

export const store: Store = {
  account() {
    const value =
      typeof sessionStorage === 'undefined'
        ? memory.get(accountKey)
        : sessionStorage.getItem(accountKey);
    return value ? JSON.parse(value) : null;
  },
  select(profile) {
    const value = JSON.stringify(profile);
    if (typeof sessionStorage !== 'undefined') sessionStorage.setItem(accountKey, value);
    else memory.set(accountKey, value);
  },
  get(owner, table, key) {
    const value = read(prefix(owner, table) + key);
    return value ? JSON.parse(value).row : undefined;
  },
  list<K extends Table>(owner: string, table: K, where: Filter = {}) {
    const results: Tables[K][] = [];
    const keys = new Set(
      typeof localStorage === 'undefined' ? memory.keys() : Object.keys(localStorage),
    );
    staged?.forEach((_, key) => keys.add(key));
    for (const key of keys) {
      if (!key.startsWith(prefix(owner, table))) continue;
      const raw = read(key);
      if (!raw) continue;
      const { row, state } = JSON.parse(raw);
      if (where.pending && state !== 'PENDING') continue;
      if (where.elder && row.elder_id !== where.elder) continue;
      if (where.date && row.scheduled_date !== where.date) continue;
      results.push(row);
    }
    return results;
  },
  put<K extends Table>(owner: string, table: K, key: string, row: Tables[K], state: State) {
    const fullKey = prefix(owner, table) + key;
    const value = JSON.stringify({ row, state });
    if (staged) staged.set(fullKey, value);
    else write(fullKey, value);
  },
  transaction(fn) {
    staged = new Map();
    try {
      const result = fn();
      staged.forEach((value, key) => write(key, value));
      return result;
    } finally {
      staged = undefined;
    }
  },
};

export function uuid(): string {
  if (globalThis.crypto.randomUUID) return globalThis.crypto.randomUUID();
  // randomUUID requires a secure origin. LAN previews may use plain HTTP.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join(
    '-',
  );
}
