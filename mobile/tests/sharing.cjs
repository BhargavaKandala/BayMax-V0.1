// Run against the local preview. Only the pairing response is simulated.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const base = 'http://127.0.0.1:8082';
const languages = {
  'en-IN': 'English',
  'te-IN': 'తెలుగు',
  'ta-IN': 'தமிழ்',
  'hi-IN': 'हिन्दी',
  'bn-IN': 'বাংলা',
  'mr-IN': 'मराठी',
};

async function check(browser, language, name) {
  const page = await browser.newPage({ viewport: { width: 360, height: 740 }, serviceWorkers: 'block' });
  page.setDefaultTimeout(12000);
  const t = require('../src/i18n/' + language + '.json');
  const text = (key) => page.getByText(t[key], { exact: true }).filter({ visible: true }).last();
  const tap = (key) => text(key).click();
  const field = (label) => page.getByLabel(label, { exact: true }).last();
  const withinScreen = async () => {
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  };
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const number = '98' + String(Date.now()).slice(-8);
  const phone = t.phone + '  (+91)';
  const shot = process.env.MS_SCREENSHOTS && language === 'en-IN';
  async function pair() {
    await tap('pair');
    await field(phone).fill('9000000000');
    await field(t.pairCode).fill('12345678');
    await tap('continue');
    await text('chooseVitals').waitFor();
    assert.ok(await page.getByRole('button', { name: t.reviewShare, exact: true }).isDisabled());
    for (const key of ['BP', 'GLUCOSE', 'PULSE', 'oneDay', 'includeDoses', 'allowPdf']) {
      const chip = page
        .getByRole(key === 'oneDay' ? 'radio' : 'checkbox', { name: t[key], exact: true })
        .last();
      assert.equal(await chip.isChecked(), key === 'oneDay', key);
    }
  }
  try {
    const auth = await page.request.post(base + '/api/v1/auth/verify-otp', {
      data: { phone_number: '+91' + number, otp: '123456' },
    });
    const setup = await page.request.post(base + '/api/v1/profiles/setup', {
      headers: { Authorization: 'Bearer ' + (await auth.json()).access_token },
      data: {
        role: 'ELDER',
        full_name: 'Sample Elder',
        preferred_language: language,
        emergency_contact: '+9193' + number.slice(-8),
      },
    });
    assert.equal(setup.status(), 200);
    await page.route('**/api/v1/doctor/preview', (route) =>
      route.fulfill({
        json: {
          id: 'demo',
          full_name: 'Sample Doctor',
          council: 'Demo Council',
          registration: 'TEST-12',
          expires_at: '2027-01-09T12:00:00Z',
        },
      }),
    );
    await page.goto(base);
    await page.getByRole('radio', { name, exact: true }).click();
    await tap('continue');
    await tap('elder');
    await field(phone).fill(number);
    await tap('sendCode');
    await field(t.otp).fill('123456');
    await tap('verify');
    await tap('vitals');
    await tap('doctorShare');
    await pair();
    await tap('BP');
    await tap('GLUCOSE');
    await page.getByText(t.daysWindow.replace('{n}', '3'), { exact: true }).last().click();
    await tap('includeDoses');
    await tap('allowPdf');
    assert.equal(await page.getByRole('radio', { name: t.oneDay, exact: true }).isChecked(), false);
    assert.equal(
      await page.getByRole('radio', { name: t.daysWindow.replace('{n}', '3'), exact: true }).isChecked(),
      true,
    );
    await withinScreen();
    if (shot) {
      await page.setViewportSize({ width: 430, height: 1180 });
      await text('chooseVitals').evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await page.screenshot({ path: 'tmp/s12-options.png', animations: 'disabled' });
      await page.setViewportSize({ width: 360, height: 740 });
    }
    await tap('reviewShare');
    await text('withDoses').waitFor();
    await text('pdfAllowed').waitFor();
    await withinScreen();
    if (shot) {
      await page.setViewportSize({ width: 430, height: 1180 });
      await text('approveShare').scrollIntoViewIfNeeded();
      await page.screenshot({ path: 'tmp/s12-review.png', animations: 'disabled' });
      await page.setViewportSize({ width: 360, height: 740 });
    }
    await tap('cancel');
    await text('noShares').waitFor();
    await pair();
    await tap('PULSE');
    await tap('reviewShare');
    await text('vitalsOnly').waitFor();
    await text('viewOnly').waitFor();
    await tap('cancel');
    assert.deepEqual(errors, []);
    console.log(language, 'sharing defaults, selection, cancellation and reset passed');
  } finally {
    await page.context().close();
  }
}

async function run() {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    for (const [lang, name] of Object.entries(languages)) await check(browser, lang, name);
  } finally {
    await browser.close();
  }
}
run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
