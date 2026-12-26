// Local administration only. Use the user's signed-in Firebase CLI, never print its credentials.
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const project = 'baymax-3a087';
const projectNumber = '551474206367';
const pkg = 'in.medsociete.companion';
const dir = path.join(process.env.LOCALAPPDATA, 'MedSociete', 'pilot');
const tools = createRequire(
  path.resolve(process.env.MS_FIREBASE_CLI_DIR || 'D:/MedSocieteBuild/firebase-cli', 'package.json'),
);
const auth = tools('firebase-tools/lib/auth');
const { requireAuth } = tools('firebase-tools/lib/requireAuth');
const { Client } = tools('firebase-tools/lib/apiv2');
const client = (service) =>
  new Client({ urlPrefix: 'https://' + service + '.googleapis.com', auth: true });
const firebase = client('firebase');
const fbPath = '/v1beta1/projects/' + project;
const mode = process.argv[2];
const apply = mode === 'configure';

async function linked() {
  try {
    const { body } = await firebase.get(fbPath);
    if (
      body.projectId !== project ||
      String(body.projectNumber) !== projectNumber ||
      body.state !== 'ACTIVE'
    )
      throw new Error('Project identity or status does not match the pilot.');
    return true;
  } catch (e) {
    if (e.status === 404) return false;
    throw e;
  }
}
async function wait(op) {
  for (let n = 0; !op.done && n < 45; n++) {
    if (!op.name || !op.name.startsWith('operations/'))
      throw new Error('Unexpected Firebase operation.');
    await new Promise((resolve) => setTimeout(resolve, 2000));
    op = (await firebase.get('/v1beta1/' + op.name)).body;
  }
  if (!op.done || op.error)
    throw new Error('Firebase operation incomplete. Check the project in the console.');
}
async function android() {
  const base = fbPath + '/androidApps';
  const getApp = async () =>
    ((await firebase.get(base + '?pageSize=100')).body.apps || []).find(
      (a) => a.packageName === pkg && a.state !== 'DELETED',
    );
  let app = await getApp();
  if (!app && apply) {
    await wait(
      (await firebase.post(base, { displayName: 'BayMax Android', packageName: pkg })).body,
    );
    app = await getApp();
  }
  if (!app) throw new Error('Android app registration is pending.');
  const route = base + '/' + app.appId;
  const getCerts = async () => (await firebase.get(route + '/sha')).body.certificates || [];
  const normal = (s) => String(s).replaceAll(':', '').toUpperCase();
  const has = (certs, hash) => certs.some((c) => normal(c.shaHash) === normal(hash));
  const certs = await getCerts();
  for (const [certType, shaHash] of [
    ['SHA_1', process.env.MS_SHA1],
    ['SHA_256', process.env.MS_SHA256],
  ]) {
    if (
      !shaHash ||
      !/^[0-9A-F:]+$/i.test(shaHash) ||
      normal(shaHash).length !== (certType === 'SHA_1' ? 40 : 64)
    )
      throw new Error('Supply the pilot signer fingerprints.');
    if (!has(certs, shaHash) && apply) await firebase.post(route + '/sha', { certType, shaHash });
  }
  const registered = await getCerts();
  if (!has(registered, process.env.MS_SHA1) || !has(registered, process.env.MS_SHA256))
    throw new Error('Pilot signing fingerprints missing.');
  console.log('Verified the Android package and both signing fingerprints.');
  if (apply) {
    const result = (await firebase.get(route + '/config', { skipLog: { body: true } })).body;
    const cfg = JSON.parse(Buffer.from(result.configFileContents, 'base64').toString('utf8'));
    const android = cfg.client.find((c) => c.client_info?.android_client_info?.package_name === pkg);
    if (
      cfg.project_info.project_id !== project ||
      android?.client_info?.mobilesdk_app_id !== app.appId ||
      !android.api_key?.[0]?.current_key
    )
      throw new Error('Unexpected Android configuration.');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'google-services.json'), JSON.stringify(cfg, null, 2));
    console.log('Saved verified Android client configuration outside the source tree.');
  }
}
async function phone() {
  const api = client('identitytoolkit');
  const uri = '/admin/v2/projects/' + project + '/config';
  const read = async () => (await api.get(uri, { skipLog: { body: true } })).body;
  let config;
  try {
    config = await read();
  } catch (e) {
    if (e.status === 404 || e.status === 400)
      throw new Error(
        'Open Authentication in the Firebase console and select Get started, then rerun setup.',
      );
    throw e;
  }
  const regions = (c) => c.smsRegionConfig?.allowlistOnly?.allowedRegions || [];
  const valid = (c) => regions(c).length === 1 && regions(c)[0] === 'IN';
  if (apply && (!config.signIn?.phoneNumber?.enabled || !valid(config))) {
    if (config.smsRegionConfig?.allowByDefault || regions(config).some((r) => r !== 'IN'))
      throw new Error('Existing SMS region policy differs. Review it before changing it.');
    await api.patch(
      uri + '?updateMask=signIn.phoneNumber.enabled,smsRegionConfig',
      {
        signIn: { phoneNumber: { enabled: true } },
        smsRegionConfig: { allowlistOnly: { allowedRegions: ['IN'] } },
      },
      { skipLog: { body: true } },
    );
    config = await read();
  }
  if (!config.signIn?.phoneNumber?.enabled || !valid(config))
    throw new Error('Phone sign-in and India-only SMS are not both enabled.');
  console.log('Verified Firebase phone sign-in and the India-only SMS policy.');
}
async function messaging() {
  const response = await client('fcm').post('/v1/projects/' + project + '/messages:send', {
    validate_only: true,
    message: {
      topic: 'medsociete-config-validation',
      data: { event_id: '00000000-0000-4000-8000-000000000000' },
      android: { priority: 'HIGH', ttl: '600s' },
    },
  });
  if (response.status !== 200) throw new Error('FCM validation failed.');
  console.log('FCM HTTP v1 validation passed without sending a notification.');
}
async function main() {
  if (!['configure', 'check'].includes(mode)) throw new Error('Choose configure or check.');
  const account = auth.selectAccount(process.env.MS_FIREBASE_ACCOUNT, process.cwd());
  if (!account) throw new Error('Sign in with firebase login first.');
  const masked = account.user.email.replace(/^(.{1,2}).*?(.{1,2})@/, '$1***$2@');
  console.log('Checking ' + project + ' with ' + masked + '.');
  const opts = { project, nonInteractive: true };
  auth.setActiveAccount(opts, account);
  await requireAuth(opts);
  let ready = await linked();
  if (!ready && apply) {
    try {
      await wait((await firebase.post(fbPath + ':addFirebase', {})).body);
      ready = await linked();
    } catch (e) {
      if (e.status !== 403) throw e;
      console.warn(
        'Google denied linking (403). In the Firebase console, choose Add Firebase to Google Cloud project using the CLI account.',
      );
    }
  }
  if (ready) console.log('Verified Firebase project ' + project + '.');
  else report('Project', new Error('The Cloud project still needs Firebase linking.'));
  // FCM can accept validation requests before the Android app has been registered.
  for (const task of ready ? [android, messaging, phone] : [messaging]) {
    try {
      await task();
    } catch (e) {
      report(task.name, e);
    }
  }
  try {
    const billing = (await client('cloudbilling').get('/v1/projects/' + project + '/billingInfo')).body;
    console.log(
      billing.billingEnabled
        ? 'Billing linked.'
        : 'Billing is not linked. Real phone SMS requires Blaze.',
    );
    if (!billing.billingEnabled && !process.exitCode) process.exitCode = 2;
  } catch {
    console.warn('Verify the Blaze plan in Firebase before sending live SMS.');
    if (!process.exitCode) process.exitCode = 2;
  }
}
function report(task, e) {
  console.error(
    task +
      ': ' +
      (e.status
        ? 'Google API returned HTTP ' + e.status
        : String(e.message).split('\n')[0].slice(0, 250)),
  );
  process.exitCode = 1;
}
main().catch((e) => report('Project', e));
