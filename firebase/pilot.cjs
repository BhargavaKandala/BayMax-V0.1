// Local USB pilot only. Use the active Firebase CLI account inside this process.
// No credentials, registration tokens, ID tokens or provider error details go to stdout.
'use strict';
const { createRequire } = require('node:module');
const path = require('node:path');
const fs = require('node:fs');
const tools = createRequire(path.resolve('D:/MedSocieteBuild/firebase-cli/package.json'));
const project = 'baymax-3a087';
const { initializeApp, deleteApp } = tools('firebase-admin/app');
const { getAuth } = tools('firebase-admin/auth');
const { getMessaging } = tools('firebase-admin/messaging');
const cli = tools('firebase-tools/lib/auth');
const { requireAuth } = tools('firebase-tools/lib/requireAuth');
const { getAccessToken } = tools('firebase-tools/lib/apiv2');
const { randomUUID } = require('node:crypto');

async function main() {
  if (process.env.FIREBASE_AUTH_EMULATOR_HOST || process.env.DEV_OTP || process.env.FIREBASE_TOKEN)
    throw Error('Use a clean login environment');
  const request = JSON.parse(fs.readFileSync(0, 'utf8'));
  const opts = { project, nonInteractive: true };
  const account = cli.selectAccount(undefined, process.cwd());
  if (!account) throw Error('Missing CLI login');
  cli.setActiveAccount(opts, account);
  await requireAuth(opts);
  const app = initializeApp({
    projectId: project,
    credential: {
      async getAccessToken() {
        return { access_token: await getAccessToken(), expires_in: 60 };
      },
    },
  });
  try {
    if (request.action === 'preflight') {
      await getMessaging(app).send({
        topic: 'baymax-validation', data: { event_id: randomUUID() },
        android: { priority: 'high', ttl: 600000 },
      }, true);
      try {
        await getAuth(app).getUser('preflight-' + randomUUID());
      } catch (err) {
        if (err.code !== 'auth/user-not-found') return { status: 'auth_unavailable', messaging: 'validated' };
      }
      return { status: 'ok', messaging: 'validated' };
    }
    if (request.action === 'verify') {
      const claims = await getAuth(app).verifyIdToken(request.proof, true);
      return {
        status: 'ok', claims: { phone_number: claims.phone_number, auth_time: claims.auth_time,
          firebase: { sign_in_provider: claims.firebase?.sign_in_provider } },
      };
    }
    if (request.action === 'send' && typeof request.registration === 'string' &&
        /^[a-f0-9-]{36}$/i.test(request.event_id)) {
      await getMessaging(app).send({
        token: request.registration, data: { event_id: request.event_id },
        android: { priority: 'high', ttl: 600000 },
      });
      return { status: 'ok' };
    }
    throw Error('Unsupported request');
  } finally {
    await deleteApp(app);
  }
}
main().catch((err) => {
  if (['messaging/registration-token-not-registered','messaging/invalid-registration-token'].includes(err.code))
    return { status: 'expired' };
  if (/^auth\/(argument-error|id-token-expired|id-token-revoked|invalid-id-token|user-disabled|user-not-found)$/.test(err.code))
    return { status: 'invalid' };
  return { status: 'unavailable' };
}).then((response) => process.stdout.write(JSON.stringify(response)));
