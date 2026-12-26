// Optional full-stack check. From mobile/ after installing backend/.venv:
//   npx tsx --test tests/api.contract.ts
// Only a throwaway SQLite database on a loopback port is used.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { randomBytes } from 'node:crypto';
import { replicate } from '../src/db/replication';
import type { Batch, Profile, SyncResult } from '../src/db/domain';
import {
  archiveMedication,
  clock,
  dosesForDay,
  listMedications,
  logDose,
  pendingCount,
  saveMedication,
  selectProfile,
  today,
} from '../src/db/repository';

test(
  'a real FastAPI instance shares mobile edits, snoozes, confirmations and archives',
  {
    timeout: 60_000,
  },
  async (t) => {
    const backend = resolve('../backend');
    const python = resolve(
      backend,
      '.venv',
      process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python',
    );
    const otp = '123456';
    const runner = `
import sys, threading, uvicorn
server = uvicorn.Server(uvicorn.Config("app.main:app", host="127.0.0.1", port=0, access_log=False))
def watch_parent():
    sys.stdin.read()
    server.should_exit = True
threading.Thread(target=watch_parent, daemon=True).start()
server.run()
`;
    const server = spawn(python, ['-c', runner], {
      cwd: backend,
      windowsHide: true,
      env: {
        ...process.env,
        PYTHONDONTWRITEBYTECODE: '1',
        DATABASE_URL: 'sqlite+aiosqlite:///:memory:',
        WORKER_ENABLED: 'false',
        FIREBASE_ENABLED: 'false',
        DEV_OTP: otp,
        JWT_SECRET: randomBytes(48).toString('hex'),
      },
    });
    t.after(() => {
      server.stdin.end();
    });
    const base = await new Promise<string>((ready, reject) => {
      let logs = '';
      server.on('error', reject);
      server.once('exit', (code) => reject(Error('Test server exited ' + code + ': ' + logs)));
      server.stderr.on('data', (line) => {
        logs += line;
        const url = logs.match(/http:\/\/127\.0\.0\.1:\d+/);
        if (url) ready(url[0] + '/api/v1');
      });
    });
    async function request<T>(path: string, token: string, body?: unknown): Promise<T> {
      const response = await fetch(base + path, {
        method: body ? 'POST' : 'GET',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: body ? JSON.stringify(body) : undefined,
      });
      assert.equal(response.status, 200, path + ' ' + response.status);
      return response.json();
    }
    async function setup(phone_number: string, role: Profile['role']) {
      const { access_token: token } = await request<{ access_token: string }>(
        '/auth/verify-otp',
        '',
        { phone_number, otp },
      );
      const { user } = await request<{ user: Profile & { invite_code: string | null } }>(
        '/profiles/setup',
        token,
        { full_name: role, role, preferred_language: 'te-IN' },
      );
      const sync = async () => {
        const send = (batch: Batch) => request<SyncResult>('/sync/batch', token, batch);
        assert.equal(await replicate(send), true);
      };
      return { user, token, sync };
    }

    const elder = await setup('+919000000001', 'ELDER');
    const family = await setup('+919000000002', 'CARETAKER');
    await request('/care-links/join', family.token, {
      invite_code: elder.user.invite_code,
      relationship: 'Son',
    });

    // Anchor to one minute, even if the test crosses midnight.
    const now = Date.now();
    t.mock.method(Date, 'now', () => now);
    const id = elder.user.id;
    selectProfile(family.user);
    const med = saveMedication({
      elder_id: id,
      name: 'Example',
      dosage: 'as directed',
      food_instruction: 'WITH_FOOD',
      frequency_type: 'DAILY',
      days_of_week: [],
      reminder_times: [clock()],
    });
    await family.sync();
    selectProfile(elder.user);
    await elder.sync();
    const slot = dosesForDay(id)[0];
    assert.equal(slot.medication.id, med.id);
    assert.equal(logDose(slot, 'SNOOZED'), 'ok');
    await elder.sync();
    const status = () =>
      request<{ adherence_pct: number; doses: { status: string }[] }>(
        '/elders/' + id + '/today?date=' + today(),
        family.token,
      );
    assert.equal((await status()).doses[0].status, 'SNOOZED');
    assert.equal(logDose(slot, 'TAKEN'), 'ok');
    assert.equal(logDose(slot, 'TAKEN'), 'duplicate');
    assert.equal(pendingCount(), 1);
    await elder.sync();
    assert.equal((await status()).adherence_pct, 100);
    selectProfile(family.user);
    await family.sync();
    assert.equal(dosesForDay(id)[0].status, 'TAKEN');
    archiveMedication(med.id);
    await family.sync();
    selectProfile(elder.user);
    await elder.sync();
    assert.deepEqual(listMedications(id), []);
  },
);
