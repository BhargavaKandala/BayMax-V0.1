import { api, DEMO_ID } from '../services/apiClient';
import { currentProfile } from './repository';
import type { SyncResult } from './domain';
import { replicate } from './replication';

export function syncNow() {
  if (currentProfile()?.id === DEMO_ID) return Promise.resolve(false);
  return replicate((batch) => api<SyncResult>('/sync/batch', { ...batch, include_courses: true }));
}
