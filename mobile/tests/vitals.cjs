const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const t = require('../src/i18n/en-IN.json');
const base = 'http://127.0.0.1:8082';
const suffix = String(Date.now()).slice(-8);
const elder = '91' + suffix;
const doctor = '92' + suffix;
const errors = [];
const text = (page, label) => page.getByText(label, { exact: true }).filter({ visible: true }).last();
const tap = (page, key) => text(page, t[key]).click();
const field = (page, label) => page.getByLabel(label, { exact: true }).filter({ visible: true });
const phone = t.phone + '  (+91)';

async function login(browser, role, number) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(12000);
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base);
  await tap(page, 'continue');
  await tap(page, role);
  await field(page, phone).last().fill(number);
  await tap(page, 'sendCode');
  await field(page, t.otp).last().fill('123456');
  await tap(page, 'verify');
  return page;
}

async function run() {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const api = await browser.newContext();
    const res = await api.request.post(base + '/api/v1/auth/verify-otp', {
      data: { phone_number: '+91' + elder, otp: '123456' },
    });
    assert.equal(res.status(), 200);
    const setup = await api.request.post(base + '/api/v1/profiles/setup', {
      headers: { Authorization: 'Bearer ' + (await res.json()).access_token },
      data: {
        role: 'ELDER',
        full_name: 'Sample Elder',
        emergency_contact: '+9193' + suffix,
      },
    });
    assert.equal(setup.status(), 200);
    const e = await login(browser, 'elder', elder);
    await tap(e, 'vitals');
    await tap(e, 'addVital');
    await field(e, t.upper + ' · mmHg').fill('121');
    await field(e, t.lower + ' · mmHg').fill('78');
    await tap(e, 'save');
    await text(e, '121/78 mmHg').waitFor();
    await tap(e, 'importCSV');
    const rows = ['BP,123,80', 'BP,118,74', 'BP,117,77', 'GLUCOSE,102,', 'PULSE,70,'];
    await field(e, 'measured_at,kind,value,diastolic').fill(
      rows.map((r, i) => new Date(Date.now() - (i + 1) * 86400000).toISOString() + ',' + r).join('\n'),
    );
    await tap(e, 'save');
    await text(e, t.trend).waitFor();
    await tap(e, 'myRange');
    for (const [i, pair] of [
      ['100', '120'],
      ['60', '85'],
    ].entries()) {
      await field(e, t.minimum).nth(i).fill(pair[0]);
      await field(e, t.maximum).nth(i).fill(pair[1]);
    }
    await tap(e, 'save');
    await text(e, t.outsideRange).waitFor();
    if (process.env.MS_SCREENSHOTS) {
      await text(e, t.trend).evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await e.screenshot({ path: 'tmp/s5-vitals.png', animations: 'disabled' });
    }
    await tap(e, 'exportCSV');
    await text(e, t.exportHint).waitFor();
    const download = e.waitForEvent('download');
    await tap(e, 'exportCSV');
    const csv = require('node:fs').readFileSync(await (await download).path(), 'utf8');
    assert.equal(csv.split('\n').length, 7);
    assert.match(csv, /,GLUCOSE,102,/);
    assert.ok(!csv.includes(elder));
    await tap(e, 'PULSE');
    await text(e, '70 bpm').waitFor();
    await tap(e, 'remove');
    await tap(e, 'deleteReading');
    await text(e, t.noReadings).waitFor();

    const d = await login(browser, 'doctorView', doctor);
    await tap(d, 'makeCode');
    const code = await d.getByText(/^[0-9]{8}$/).innerText();
    await tap(e, 'doctorShare');
    await tap(e, 'pair');
    await field(e, phone).last().fill(doctor);
    await field(e, t.pairCode).fill(code);
    await tap(e, 'continue');
    await text(e, t.vitalsOnly).waitFor();
    await tap(d, 'refresh');
    await text(d, t.noShares).waitFor();
    await tap(e, 'approveShare');
    await text(e, t.removeAccess).waitFor();
    await tap(d, 'refresh');
    await text(d, 'Sample Elder').click();
    await text(d, '121/78 mmHg').waitFor();
    for (const key of ['remove', 'doseRecords', 'myRange', 'outsideRange', 'exportCSV'])
      assert.equal(await text(d, t[key]).count(), 0, key);
    await tap(d, 'GLUCOSE');
    await text(d, '102 mg/dL').waitFor();
    await tap(e, 'removeAccess');
    await text(e, t.noShares).waitFor();
    await text(d, t.noShares).waitFor();
    assert.equal(await text(d, '102 mg/dL').count(), 0);
    await tap(d, 'signOut');
    await text(d, t.continue).waitFor();
    assert.deepEqual(errors, []);
    console.log(
      'Vitals, range, CSV, deletion, explicit consent, read-only view, revocation and logout passed',
    );
  } finally {
    await browser.close();
  }
}
run().catch((e) => {
  console.error(e, errors);
  process.exitCode = 1;
});
