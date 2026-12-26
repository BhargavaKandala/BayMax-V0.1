import { openDatabaseSync } from 'expo-sqlite';
import { randomUUID } from 'expo-crypto';
import { sqliteStore } from './sqliteStore';

export const uuid = randomUUID;
export const store = sqliteStore(() => openDatabaseSync('med-societe.db'));
