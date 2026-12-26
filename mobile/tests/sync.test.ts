import { test } from 'node:test';
import assert from 'node:assert/strict';
import { replicate } from '../src/db/replication';
import { timestamp, type Batch, type MedInput, type SyncResult } from '../src/db/domain';
import {
  dosesForDay,
  listMedications,
  logDose,
  mergeReply,
  nextAlarms,
  pendingBatch,
  pendingCount,
  saveMedication,
  selectProfile,
} from '../src/db/repository';

const now = timestamp('2026-12-25', '08:00');
const input: MedInput = {
  elder_id: 'alice',
  name: 'Test',
  dosage: 'as directed',
  food_instruction: 'AFTER_FOOD',
  frequency_type: 'DAILY',
  days_of_week: [],
  reminder_times: ['08:00', '20:00'],
};
function login(id: string, role: 'ELDER' | 'CARETAKER' = 'ELDER') {
  selectProfile({ id, role, preferred_language: 'en-IN', full_name: 'Test' });
}
function ack(batch: Batch): SyncResult {
  return {
    synced_medication_ids: batch.medications.map((m) => m.id),
    synced_dose_log_ids: batch.dose_logs.map((d) => d.id),
    server_updates: batch,
  };
}

test('connectivity failure persists the queue and retries with identical UUIDs', async (t) => {
  t.mock.method(Date, 'now', () => now);
  login('alice');
  saveMedication(input);
  logDose(dosesForDay('alice')[0], 'TAKEN');
  const offline = pendingBatch('alice');
  assert.match(offline.dose_logs[0].id, /^[a-f0-9-]{36}$/);
  assert.equal(
    await replicate(async () => {
      throw Error('Disconnected');
    }),
    false,
  );
  assert.equal(pendingCount(), 2);
  const calls: Batch[] = [];
  const send = async (batch: Batch) => {
    calls.push(batch);
    return ack(batch);
  };
  await Promise.all([replicate(send), replicate(send)]);
  assert.deepEqual(calls, [offline]);
  assert.equal(pendingCount(), 0);
  assert.equal(dosesForDay('alice')[0].status, 'TAKEN');
});

test('an older in-flight acknowledgement cannot clear a newly changed version', async (t) => {
  t.mock.method(Date, 'now', () => now);
  login('bob');
  const med = saveMedication({ ...input, elder_id: 'bob' });
  const calls: Batch[] = [];
  assert.equal(
    await replicate(async (batch) => {
      calls.push(batch);
      if (calls.length === 1) saveMedication({ ...med, name: 'Edited' });
      return ack(batch);
    }),
    true,
  );
  assert.deepEqual(
    calls.map((call) => call.medications[0].name),
    ['Test', 'Edited'],
  );
  assert.equal(listMedications('bob')[0].name, 'Edited');
  assert.equal(pendingCount(), 0);
});

test('authoritative schedule edits reach an elder without a local write', async (t) => {
  t.mock.method(Date, 'now', () => now);
  login('family', 'CARETAKER');
  saveMedication({ ...input, elder_id: 'parent' });
  const fromFamily = pendingBatch('family');
  assert.equal(nextAlarms().length, 0);
  assert.equal(logDose(dosesForDay('parent')[0], 'TAKEN'), 'unavailable');
  login('parent');
  assert.equal(listMedications('parent').length, 0);
  await replicate(async (sent) => ({ ...ack(sent), server_updates: fromFamily }));
  assert.equal(listMedications('parent').length, 1);
  // At the exact first slot, the newly synced dose still gets a follow-up.
  assert.equal(nextAlarms().length, 14);
  assert.equal(nextAlarms()[0].timestamp, now + 120_000);
  assert.equal(pendingCount(), 0);
  login('family', 'CARETAKER');
  assert.equal(pendingCount(), 1);
});

test('sign-out isolates pending queues and late replies from a new session', async (t) => {
  t.mock.method(Date, 'now', () => now);
  login('old');
  saveMedication({ ...input, elder_id: 'old' });
  const original = dosesForDay('old')[0];
  const ok = await replicate(async (batch) => {
    selectProfile(null);
    assert.equal(pendingCount(), 0);
    login('new');
    return ack(batch);
  });
  assert.equal(ok, false);
  assert.equal(logDose(original, 'TAKEN'), 'unavailable');
  assert.equal(listMedications('old').length, 0);
  assert.equal(pendingCount(), 0);
  login('old');
  assert.equal(pendingCount(), 1);
});

test('a worker-generated missed event cannot undo an offline confirmation', (t) => {
  t.mock.method(Date, 'now', () => now);
  login('charlie');
  saveMedication({ ...input, elder_id: 'charlie' });
  const slot = dosesForDay('charlie')[0];
  logDose(slot, 'TAKEN');
  const sent = pendingBatch('charlie');
  mergeReply('charlie', sent, {
    ...ack(sent),
    server_updates: {
      medications: [],
      dose_logs: [
        {
          ...sent.dose_logs[0],
          status: 'MISSED',
          taken_at: null,
          client_updated_at: new Date(now + 360_000).toISOString(),
        },
      ],
    },
  });
  assert.equal(logDose(slot, 'TAKEN'), 'duplicate');
  assert.equal(dosesForDay('charlie')[0].status, 'TAKEN');
});

test('partial acknowledgement leaves work pending without a busy retry loop', async () => {
  login('partial');
  saveMedication({ ...input, elder_id: 'partial' });
  const empty: Batch = { medications: [], dose_logs: [] };
  assert.equal(await replicate(async () => ack(empty)), false);
  assert.equal(pendingCount(), 1);
});
