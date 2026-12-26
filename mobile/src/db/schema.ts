import type { DoseLog, Medication, Profile } from './domain';

export type Tables = { medications: Medication; dose_logs: DoseLog };
export type Table = keyof Tables;
export type Filter = { elder?: string; date?: string; pending?: boolean };
export type State = 'SYNCED' | 'PENDING';

export interface Store {
  account(): Profile | null;
  select(profile: Profile | null): void;
  get<K extends Table>(owner: string, table: K, key: string): Tables[K] | undefined;
  list<K extends Table>(owner: string, table: K, where?: Filter): Tables[K][];
  put<K extends Table>(owner: string, table: K, key: string, row: Tables[K], state: State): void;
  transaction<T>(fn: () => T): T;
}

// The JSON payload mirrors the wire format. Indexed columns make a day's schedule
// and the outgoing queue cheap to read without loading the device's full history.
export const SCHEMA = `
  PRAGMA journal_mode = WAL;
  PRAGMA busy_timeout = 3000;
  CREATE TABLE IF NOT EXISTS active_account (
    singleton INTEGER PRIMARY KEY CHECK(singleton = 1),
    profile TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS medications (
    owner_id TEXT NOT NULL,
    row_key TEXT NOT NULL,
    elder_id TEXT NOT NULL,
    payload TEXT NOT NULL,
    sync_status TEXT NOT NULL DEFAULT 'PENDING' CHECK(sync_status IN ('PENDING','SYNCED')),
    PRIMARY KEY (owner_id, row_key)
  );
  CREATE TABLE IF NOT EXISTS dose_logs (
    owner_id TEXT NOT NULL,
    row_key TEXT NOT NULL,
    elder_id TEXT NOT NULL,
    scheduled_date TEXT NOT NULL,
    payload TEXT NOT NULL,
    sync_status TEXT NOT NULL DEFAULT 'PENDING' CHECK(sync_status IN ('PENDING','SYNCED')),
    PRIMARY KEY (owner_id, row_key)
  );
  CREATE INDEX IF NOT EXISTS med_elder ON medications(owner_id, elder_id);
  CREATE INDEX IF NOT EXISTS dose_day ON dose_logs(owner_id, elder_id, scheduled_date);
  CREATE INDEX IF NOT EXISTS med_queue ON medications(owner_id, sync_status);
  CREATE INDEX IF NOT EXISTS log_queue ON dose_logs(owner_id, sync_status);
`;
