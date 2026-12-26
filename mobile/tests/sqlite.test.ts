import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { sqliteStore } from '../src/db/sqliteStore';
import { logKey, type DoseLog } from '../src/db/domain';

test('SQLite stores a dose per account/slot, rolls back failures, and filters pending rows', (t) => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  // Use real SQLite statements with the same synchronous contract as expo-sqlite.
  const store = sqliteStore(() => ({
    execSync: (sql) => db.exec(sql),
    runSync: (sql, ...args) => db.prepare(sql).run(...args),
    getFirstSync: <T>(sql: string, ...args: string[]) =>
      (db.prepare(sql).get(...args) as T) ?? null,
    getAllSync: <T>(sql: string, ...args: string[]) => db.prepare(sql).all(...args) as T[],
    withTransactionSync(callback) {
      db.exec('BEGIN');
      try {
        callback();
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
  }));
  store.select({ id: 'alice', full_name: 'Alice', preferred_language: 'en-IN', role: 'ELDER' });
  assert.equal(store.account()?.id, 'alice');
  const log: DoseLog = {
    id: 'local',
    medication_id: 'med',
    elder_id: 'alice',
    scheduled_date: '2026-12-25',
    scheduled_time: '08:00',
    status: 'TAKEN',
    snooze_count: 0,
    snoozed_until: null,
    taken_at: '2026-12-25T02:32:00Z',
    client_updated_at: '2026-12-25T02:32:00Z',
  };
  const key = logKey(log);
  store.put('alice', 'dose_logs', key, log, 'PENDING');
  assert.deepEqual(store.list('alice', 'dose_logs', { pending: true }), [log]);
  assert.deepEqual(store.list('bob', 'dose_logs'), []);
  assert.deepEqual(store.list('alice', 'dose_logs', { date: '2026-12-24' }), []);
  assert.throws(() =>
    store.transaction(() => {
      store.put('alice', 'dose_logs', key, { ...log, id: 'rollback' }, 'SYNCED');
      throw new Error('rollback');
    }),
  );
  assert.equal(store.get('alice', 'dose_logs', key)?.id, 'local');
  store.put('alice', 'dose_logs', key, { ...log, id: 'server' }, 'SYNCED');
  assert.equal(store.list('alice', 'dose_logs', { pending: true }).length, 0);
  assert.equal(store.list('alice', 'dose_logs', { elder: 'alice' }).length, 1);
  assert.equal(store.get('alice', 'dose_logs', key)?.id, 'server');
  store.select(null);
  assert.equal(store.account(), null);
});
