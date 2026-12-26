import type { Batch, SyncResult } from './domain';
import { currentProfile, mergeReply, pendingBatch } from './repository';

type SendBatch = (batch: Batch) => Promise<SyncResult>;
const flights = new Map<string, Promise<boolean>>();

async function drain(owner: string, send: SendBatch): Promise<boolean> {
  try {
    while (currentProfile()?.id === owner) {
      const queued = pendingBatch(owner);
      // Upload parents first when a long offline period exceeds the batch limit.
      const outgoing = {
        medications: queued.medications.slice(0, 250),
        dose_logs: queued.medications.length > 250 ? [] : queued.dose_logs.slice(0, 1500),
      };
      // Even an empty request fetches edits made by other members of the care circle.
      const result = await send(outgoing);
      if (currentProfile()?.id !== owner) return false;
      mergeReply(owner, outgoing, result);
      const left = pendingBatch(owner);
      if (!left.medications.length && !left.dose_logs.length) return true;
      const unsent = new Set(
        [...outgoing.medications, ...outgoing.dose_logs].map((row) => row.id + row.client_updated_at),
      );
      // Don't loop forever on a partial acknowledgement. Retry on the next sync.
      if (
        [...left.medications, ...left.dose_logs].some((row) =>
          unsent.has(row.id + row.client_updated_at),
        )
      )
        return false;
    }
  } catch {
    // Persistence is the retry queue. Leave each unacknowledged version intact.
    return false;
  }
  return false;
}

export function replicate(send: SendBatch): Promise<boolean> {
  const owner = currentProfile()?.id;
  if (!owner) return Promise.resolve(false);
  const existing = flights.get(owner);
  if (existing) return existing;
  const promise = drain(owner, send).finally(() => flights.delete(owner));
  flights.set(owner, promise);
  return promise;
}
