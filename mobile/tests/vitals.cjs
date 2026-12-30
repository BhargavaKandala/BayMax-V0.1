const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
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

// Only the local SQLite preview and a freshly created fictional application.
function review(id, action) {
  assert.match(id, /^[a-f0-9-]{36}$/);
  const cwd = path.resolve(__dirname, '../../backend');
  const python = path.join(
    cwd,
    '.venv',
    process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python',
  );
  const args = ['review_doctor.py', action, id, '--reviewer', 'browser-test'];
  if (action === 'correct') args.push('--field', 'registration');
  if (action === 'approve')
    args.push(
      '--identity-checked',
      '--register-checked',
      '--source',
      'Fictional register',
      '--until',
      new Date(Date.now() + 10 * 86400000).toISOString(),
    );
  execFileSync(python, args, {
    cwd,
    env: { ...process.env, DATABASE_URL: 'sqlite+aiosqlite:///./preview.db', FIREBASE_ENABLED: 'false' },
  });
}

async function mockMeter(page) {
  await page.evaluate(() => {
    let disconnected = 0;
    Object.defineProperty(navigator, 'bluetooth', {
      value: {
        async requestDevice({ filters }) {
          const expected = filters[0].services[0];
          const device = new EventTarget();
          const measurement = new EventTarget();
          const emit = (c, bytes) => {
            c.value = new DataView(Uint8Array.from(bytes).buffer);
            c.dispatchEvent(new Event('characteristicvaluechanged'));
          };
          measurement.startNotifications = async () => {
            if (expected === 0x180d) emit(measurement, [6, 73]);
            if (expected === 0x1810) emit(measurement, [1, 120, 0, 80, 0, 90, 0]);
          };
          const control = new EventTarget();
          control.startNotifications = async () => {};
          control.writeValueWithResponse = async (bytes) => {
            if (String(bytes) !== '1,6') throw Error('Unexpected request');
            const time = new Date(Date.now() + 330 * 60000);
            const year = time.getUTCFullYear();
            emit(measurement, [
              2,
              1,
              0,
              year & 255,
              year >> 8,
              time.getUTCMonth() + 1,
              time.getUTCDate(),
              time.getUTCHours(),
              time.getUTCMinutes(),
              0,
              106,
              0xb0,
              17,
            ]);
            emit(control, [6, 0, 1, 1]);
          };
          device.gatt = {
            async connect() {
              return this;
            },
            disconnect() {
              disconnected++;
              window.disconnects = disconnected;
            },
            async getPrimaryService(service) {
              if (service !== expected) throw Error();
              return {
                async getCharacteristic(id) {
                  if (id === 0x2a52) return control;
                  if (id === 0x2a34) throw new DOMException('Absent', 'NotFoundError');
                  if (![0x2a35, 0x2a37, 0x2a18].includes(id)) throw Error();
                  return measurement;
                },
              };
            },
          };
          return device;
        },
      },
    });
  });
}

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
    const rows = [
      'BP,123,80',
      'BP,118,74',
      'BP,117,77',
      'GLUCOSE,102,',
      'PULSE,70,',
      'BP,126,82',
      'BP,122,80',
    ];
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
    assert.equal(csv.split('\n').length, rows.length + 2);
    assert.match(csv, /,GLUCOSE,102,/);
    assert.ok(!csv.includes(elder));
    await tap(e, 'PULSE');
    await text(e, '70 bpm').waitFor();
    await tap(e, 'remove');
    await tap(e, 'deleteReading');
    await text(e, t.noReadings).waitFor();

    await mockMeter(e);
    await tap(e, 'bluetooth');
    await text(e, t.checkMeter).waitFor();
    await text(e, '73 bpm').waitFor();
    if (process.env.MS_SCREENSHOTS)
      await e.screenshot({ path: 'tmp/s6-ble.png', animations: 'disabled' });
    await tap(e, 'cancel');
    await text(e, t.noReadings).waitFor();
    await tap(e, 'bluetooth');
    await text(e, t.checkMeter).waitFor();
    await tap(e, 'save');
    await text(e, '73 bpm').waitFor();
    await tap(e, 'BP');
    await tap(e, 'bluetooth');
    await text(e, t.bleError).waitFor();
    await tap(e, 'cancel');
    await tap(e, 'GLUCOSE');
    await tap(e, 'bluetooth');
    await text(e, t.checkMeter).waitFor();
    await tap(e, 'save');
    await text(e, '106 mg/dL').waitFor();
    assert.equal(await e.evaluate(() => window.disconnects), 4);

    const d = await login(browser, 'doctorView', doctor);
    await field(d, t.name).fill('Test Applicant');
    await field(d, t.council).fill('Demo council');
    await field(d, t.regNumber).fill('TEST-' + suffix);
    await tap(d, 'requestReview');
    await tap(d, 'withdrawApplication');
    await tap(d, 'cancel');
    await tap(d, 'withdrawApplication');
    await tap(d, 'confirmWithdrawal');
    await text(d, t.withdrawn).waitFor();
    assert.equal(await field(d, t.name).inputValue(), '');
    await field(d, t.name).fill('Sample Doctor');
    await field(d, t.council).fill('Demo council');
    await field(d, t.regNumber).fill('OLD-' + suffix);
    const original = d.waitForResponse(
      (r) => r.url().endsWith('/doctor/credential') && r.request().method() === 'POST',
    );
    await tap(d, 'requestReview');
    const old = await (await original).json();
    await text(d, t.reviewPending).waitFor();
    review(old.id, 'correct');
    await tap(d, 'refresh');
    await text(d, t.correctionNeeded).waitFor();
    await text(d, t.regNumber).waitFor();
    if (process.env.MS_SCREENSHOTS)
      await d.screenshot({ path: 'tmp/s11-correction.png', animations: 'disabled' });
    await tap(d, 'editApplication');
    assert.equal(await field(d, t.regNumber).inputValue(), 'OLD-' + suffix);
    assert.ok(await d.getByRole('button', { name: t.resubmit, exact: true }).isDisabled());
    await field(d, t.regNumber).fill('SIM-' + suffix);
    const submitted = d.waitForResponse(
      (r) => r.url().endsWith('/doctor/credential') && r.request().method() === 'POST',
    );
    await tap(d, 'resubmit');
    const info = await (await submitted).json();
    assert.equal(info.status, 'PENDING');
    assert.equal(info.registration, 'SIM-' + suffix);
    assert.notEqual(info.id, old.id);
    await text(d, t.reviewPending).waitFor();
    await text(d, t.manualReview).waitFor();
    if (process.env.MS_SCREENSHOTS)
      await d.screenshot({ path: 'tmp/s10-pending.png', animations: 'disabled' });
    assert.equal(await text(d, t.makeCode).count(), 0);
    review(info.id, 'approve');
    await tap(d, 'refresh');
    await text(d, t.verifiedDoctor).waitFor();
    await tap(d, 'applicationHistory');
    await text(d, t.applicationReplaced).waitFor();
    await text(d, t.applicationWithdrawn).waitFor();
    await text(d, 'DEMO COUNCIL · OLD-' + suffix).waitFor();
    if (process.env.MS_SCREENSHOTS)
      await d.screenshot({ path: 'tmp/s11-history.png', animations: 'disabled' });
    await d.getByRole('button', { name: t.cancel, exact: true }).last().click();
    if (process.env.MS_SCREENSHOTS)
      await d.screenshot({ path: 'tmp/s6-review.png', animations: 'disabled' });
    await tap(d, 'makeCode');
    const code = await d.getByText(/^[0-9]{8}$/).innerText();
    await tap(e, 'doctorShare');
    await tap(e, 'doctorHistory');
    await text(e, t.noActivity).waitFor();
    await tap(e, 'back');
    await tap(e, 'pair');
    await field(e, phone).last().fill(doctor);
    await field(e, t.pairCode).fill(code);
    await tap(e, 'continue');
    const next = e.getByRole('button', { name: t.reviewShare, exact: true });
    await next.waitFor();
    assert.ok(await next.isDisabled());
    await tap(e, 'BP');
    await tap(e, 'GLUCOSE');
    const three = t.daysWindow.replace('{n}', '3');
    await text(e, three).click();
    await tap(e, 'includeDoses');
    await tap(e, 'allowPdf');
    if (process.env.MS_SCREENSHOTS)
      await e.screenshot({ path: 'tmp/s12-scope.png', animations: 'disabled' });
    await tap(e, 'reviewShare');
    await text(e, t.accessFor.replace('{duration}', three)).waitFor();
    await tap(e, 'edit');
    await tap(e, 'reviewShare');
    await text(e, t.BP + ' · ' + t.GLUCOSE).waitFor();
    await text(e, t.accessFor.replace('{duration}', three)).waitFor();
    await text(e, t.pdfAllowed).waitFor();
    await text(e, t.withDoses).waitFor();
    await text(e, 'Sample Doctor').waitFor();
    await text(e, t.verifiedDoctor).waitFor();
    if (process.env.MS_SCREENSHOTS)
      await e.screenshot({ path: 'tmp/s12-approval.png', animations: 'disabled' });
    await tap(d, 'refresh');
    await text(d, t.noShares).waitFor();
    await tap(e, 'approveShare');
    await text(e, t.removeAccess).waitFor();
    await tap(d, 'refresh');
    await text(d, 'Sample Elder').click();
    await text(d, t.analytics).waitFor();
    await text(d, '5/7').waitFor();
    await text(d, '121/78.2 mmHg').waitFor();
    assert.equal(await text(d, t.PULSE).count(), 0);
    await d.getByText(/Recorded doses/).waitFor();
    await tap(e, 'stopDoses');
    await text(e, t.vitalsOnly).waitFor();
    await d.getByText(/Recorded doses/).waitFor({ state: 'hidden' });
    if (process.env.MS_SCREENSHOTS) {
      await d.setViewportSize({ width: 820, height: 900 });
      await d.waitForFunction(() =>
        [...document.querySelectorAll('svg')].some((s) => s.viewBox.baseVal.width > 500),
      );
      await d.screenshot({ path: 'tmp/s7-dashboard.png', animations: 'disabled' });
      await d.setViewportSize({ width: 390, height: 844 });
      await d.waitForFunction(() =>
        [...document.querySelectorAll('svg')].some(
          (s) =>
            s.viewBox.baseVal.width > 260 &&
            s.viewBox.baseVal.width < 330 &&
            s.viewBox.baseVal.height === 150,
        ),
      );
      await d.screenshot({ path: 'tmp/s7-mobile.png', animations: 'disabled' });
    }
    await text(d, t.daysWindow.replace('{n}', '30')).click();
    await text(d, '6/30').waitFor();
    const pending = d.waitForEvent('download');
    await tap(d, 'downloadPdf');
    const report = await pending;
    assert.equal(report.suggestedFilename(), 'BayMax-report-30d.pdf');
    assert.equal(
      require('node:fs')
        .readFileSync(await report.path())
        .subarray(0, 5)
        .toString(),
      '%PDF-',
    );
    assert.equal(await d.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    assert.equal(await d.getByText(/Recorded doses/).count(), 0);
    await text(d, '121/78 mmHg').waitFor();
    for (const key of ['remove', 'doseRecords', 'myRange', 'outsideRange', 'exportCSV'])
      assert.equal(await text(d, t[key]).count(), 0, key);
    await tap(d, 'GLUCOSE');
    await text(d, '102 mg/dL').waitFor();
    await tap(e, 'stopPdf');
    await text(e, t.viewOnly).waitFor();
    await text(d, t.downloadPdf).waitFor({ state: 'hidden' });
    await text(d, t.analytics).waitFor();
    await tap(e, 'doctorHistory');
    for (const key of ['pdfStopped', 'pdfIssued', 'dosesStopped', 'firstAccess', 'shareStarted']) {
      await text(e, t[key]).waitFor();
      assert.equal(await e.getByText(t[key], { exact: true }).count(), 1);
    }
    assert.equal(await e.getByText('102 mg/dL').count(), 0);
    assert.equal(await e.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    if (process.env.MS_SCREENSHOTS)
      await e.screenshot({ path: 'tmp/s9-activity.png', animations: 'disabled' });
    await tap(e, 'back');
    await tap(e, 'removeAccess');
    await text(e, t.noShares).waitFor();
    await tap(e, 'doctorHistory');
    await text(e, t.sharingEnded).waitFor();
    await text(d, t.noShares).waitFor();
    assert.equal(await text(d, t.analytics).count(), 0);
    assert.equal(await text(d, t.downloadPdf).count(), 0);
    assert.equal(await text(d, '102 mg/dL').count(), 0);
    review(info.id, 'revoke');
    await tap(d, 'refresh');
    await text(d, t.reviewEnded).waitFor();
    assert.equal(await text(d, t.makeCode).count(), 0);
    await tap(d, 'signOut');
    await text(d, t.continue).waitFor();
    assert.deepEqual(errors, []);
    console.log(
      'Vitals, application review, scoped consent, dose withdrawal, PDF download and revocation passed',
    );
  } finally {
    await browser.close();
  }
}
run().catch((e) => {
  console.error(e, errors);
  process.exitCode = 1;
});
