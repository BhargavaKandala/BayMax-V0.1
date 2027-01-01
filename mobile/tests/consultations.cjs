// Real API and two synthetic accounts on the isolated SQLite preview only.
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { chromium } = require('playwright');
const review = require('./review.cjs');
const base = 'http://127.0.0.1:8082';
const languages = {
  'en-IN': 'English',
  'hi-IN': 'हिन्दी',
  'te-IN': 'తెలుగు',
  'ta-IN': 'தமிழ்',
  'bn-IN': 'বাংলা',
  'mr-IN': 'मराठी',
};
async function post(path, data, token) {
  const response = await fetch(base + '/api/v1/' + path, {
    method: 'POST',
    body: JSON.stringify(data),
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
  });
  assert.equal(response.status, 200, path);
  return response.json();
}

async function exercise(browser, language, local) {
  const t = require('../src/i18n/' + language + '.json');
  const suffix = String(Date.now()).slice(-8);
  const elder = '96' + suffix,
    doctor = '97' + suffix;
  const auth = async (number, doctor_view) =>
    (await post('auth/verify-otp', { phone_number: '+91' + number, otp: '123456', doctor_view }))
      .access_token;
  const token = await auth(elder, false);
  const { user } = await post(
    'profiles/setup',
    {
      role: 'ELDER',
      preferred_language: language,
      full_name: 'Sample Elder',
      emergency_contact: '+9193' + suffix,
    },
    token,
  );
  const medications = ['Sertraline', 'Other sample'].map((name) => ({
    name,
    id: randomUUID(),
    elder_id: user.id,
    dosage: 'Sample',
    reminder_times: ['08:00'],
    client_updated_at: new Date(Date.now() - 60000).toISOString(),
  }));
  await post('sync/batch', { medications }, token);
  const application = await post(
    'doctor/credential',
    { full_name: 'Sample Doctor', council: 'Demo Council', registration: 'DEMO-' + suffix },
    await auth(doctor, true),
  );
  review(application.id, 'approve');
  const pages = [],
    errors = [],
    submitted = [];
  const label = (p, value) => p.getByText(value, { exact: true }).filter({ visible: true }).last();
  const tap = (p, key) => label(p, t[key]).click();
  const fill = (p, name, value) => p.getByLabel(name, { exact: true }).last().fill(value);
  const phone = t.phone + '  (+91)';
  async function login(role, number) {
    const p = await browser.newPage({ viewport: { width: 360, height: 760 }, serviceWorkers: 'block' });
    pages.push(p);
    p.setDefaultTimeout(17000);
    p.on('pageerror', (err) => errors.push(err.message));
    p.on('request', (r) => {
      if (r.url().endsWith('/api/v1/consultations') && r.method() === 'POST')
        submitted.push(r.postDataJSON());
      if (/^https?:/.test(r.url()) && !r.url().startsWith(base + '/')) errors.push('external request');
    });
    await p.goto(base);
    await p.getByRole('radio', { name: local, exact: true }).click();
    await tap(p, 'continue');
    await tap(p, role);
    await fill(p, phone, number);
    await tap(p, 'sendCode');
    await fill(p, t.otp, '123456');
    await tap(p, 'verify');
    return p;
  }
  async function capture(p, name) {
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (language !== 'en-IN' || !process.env.MS_SCREENSHOTS) return;
    await p.setViewportSize({ width: 430, height: 1120 });
    await p.screenshot({ path: 'tmp/s19-' + name + '.png', animations: 'disabled' });
    await p.setViewportSize({ width: 360, height: 760 });
  }
  try {
    const d = await login('doctorView', doctor);
    await tap(d, 'makeCode');
    const code = await d.getByText(/^\d{8}$/).innerText();
    const e = await login('elder', elder);
    await tap(e, 'schedule');
    await tap(e, 'manage');
    await label(e, 'Sertraline').waitFor();
    await tap(e, 'addMed');
    await fill(e, t.medName, 'Linezolid');
    await fill(e, t.dosage, 'Sample');
    await tap(e, 'chooseFood');
    await tap(e, 'ANYTIME');
    await fill(e, t.times + ' 1', '17:30');
    await tap(e, 'saveMed');
    await label(e, t.ddiSerotonin).waitFor();
    await capture(e, 'warning');
    await tap(e, 'consultAsk');
    await fill(e, phone, doctor);
    await fill(e, t.pairCode, code);
    await tap(e, 'continue');
    const question = 'Could you review this proposed combination?';
    await fill(e, t.consultQuestion, question);
    for (const name of [
      t.consultProposed + ' · Linezolid · Sample',
      'Sertraline · Sample',
      'Other sample · Sample',
    ]) {
      const chip = e.getByRole('checkbox', { name, exact: true }).last();
      assert.equal(await chip.isChecked(), false);
      if (!name.includes('Other sample')) await chip.click();
    }
    await tap(e, 'reviewShare');
    await label(e, t.consultScope).waitFor();
    assert.equal(submitted.length, 0);
    assert.equal(await label(e, 'Other sample · Sample').count(), 0);
    await tap(e, 'back');
    await tap(e, 'reviewShare');
    await label(e, question).waitFor();
    await capture(e, 'consent');
    await tap(e, 'consultSend');
    await label(e, t.consultPending).waitFor();
    assert.equal(submitted.length, 1);
    assert.deepEqual(submitted[0].medicines, [
      { name: 'Linezolid', dosage: 'Sample', proposed: true },
      { name: 'Sertraline', dosage: 'Sample', proposed: false },
    ]);
    await d.bringToFront();
    await tap(d, 'refresh');
    await label(d, t.consultWaiting.replace('{n}', '1')).click();
    await label(d, question).waitFor();
    assert.equal(await label(d, 'Other sample · Sample').count(), 0);
    const answer = 'I received your question. Please contact the clinic directly.';
    await fill(d, t.consultReply, answer);
    await tap(d, 'consultCheck');
    await tap(d, 'consultRespond');
    await label(d, answer).waitFor();
    await tap(d, 'done');
    await e.bringToFront();
    await tap(e, 'refresh');
    await label(e, answer).waitFor();
    await capture(e, 'reply');
    await tap(e, 'done');
    await label(e, t.ddiSerotonin).waitFor();
    assert.equal(await label(e, t.scheduleConfirm).count(), 0);
    await tap(e, 'back');
    await tap(e, 'cancel');
    await tap(e, 'consultTitle');
    await label(e, answer).waitFor();
    await tap(e, 'consultRemove');
    await label(e, t.consultRemoveHint).waitFor();
    await tap(e, 'remove');
    await label(e, t.consultNone).waitFor();
    await d.bringToFront();
    await tap(d, 'refresh');
    await tap(d, 'consultTitle');
    await label(d, t.consultNone).waitFor();
    assert.deepEqual(errors, []);
    console.log(language, 'warning, selected snapshot, consent, verified reply, removal passed');
  } catch (error) {
    for (const [i, p] of pages.entries()) await p.screenshot({ path: 'tmp/s19-error-' + i + '.png' });
    throw error;
  } finally {
    for (const page of pages) await page.context().close();
  }
}
async function run() {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    for (const [lang, name] of Object.entries(languages)) await exercise(browser, lang, name);
  } finally {
    await browser.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
