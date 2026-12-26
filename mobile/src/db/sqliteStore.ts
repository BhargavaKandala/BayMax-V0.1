import type { Profile } from './domain';
import { SCHEMA, type Filter, type State, type Store, type Table, type Tables } from './schema';

type Database = {
  execSync(sql: string): void;
  runSync(sql: string, ...args: string[]): unknown;
  getFirstSync<T>(sql: string, ...args: string[]): T | null;
  getAllSync<T>(sql: string, ...args: string[]): T[];
  withTransactionSync(callback: () => void): void;
};

export function sqliteStore(open: () => Database): Store {
  let connection: Database | undefined;
  function db() {
    if (!connection) {
      const database = open();
      database.execSync(SCHEMA);
      connection = database;
    }
    return connection;
  }
  return {
    account(): Profile | null {
      const row = db().getFirstSync<{ profile: string }>('SELECT profile FROM active_account');
      return row ? JSON.parse(row.profile) : null;
    },
    select(profile) {
      if (!profile) db().runSync('DELETE FROM active_account');
      else db().runSync('INSERT OR REPLACE INTO active_account VALUES (1, ?)', JSON.stringify(profile));
    },
    get(owner, table, key) {
      const row = db().getFirstSync<{ payload: string }>(
        `SELECT payload FROM ${table} WHERE owner_id = ? AND row_key = ?`,
        owner,
        key,
      );
      return (row && JSON.parse(row.payload)) || undefined;
    },
    list(owner, table, where: Filter = {}) {
      const args = [owner];
      let sql = `SELECT payload FROM ${table} WHERE owner_id = ?`;
      if (where.elder) {
        sql += ' AND elder_id = ?';
        args.push(where.elder);
      }
      if (where.date && table === 'dose_logs') {
        sql += ' AND scheduled_date = ?';
        args.push(where.date);
      }
      if (where.pending) sql += " AND sync_status = 'PENDING'";
      return db()
        .getAllSync<{ payload: string }>(sql, ...args)
        .map((row) => JSON.parse(row.payload));
    },
    put<K extends Table>(owner: string, table: K, key: string, row: Tables[K], state: State) {
      if ('scheduled_date' in row) {
        db().runSync(
          'INSERT OR REPLACE INTO dose_logs VALUES (?, ?, ?, ?, ?, ?)',
          owner,
          key,
          row.elder_id,
          row.scheduled_date,
          JSON.stringify(row),
          state,
        );
      } else {
        db().runSync(
          'INSERT OR REPLACE INTO medications VALUES (?, ?, ?, ?, ?)',
          owner,
          key,
          row.elder_id,
          JSON.stringify(row),
          state,
        );
      }
    },
    transaction<T>(fn: () => T): T {
      let result!: T;
      db().withTransactionSync(() => {
        result = fn();
      });
      return result;
    },
  };
}
