// The local preview authenticates a fictional doctor. Browser routes simulate DocTrace mode.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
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
  page.setDefaultTimeout(10000);
  const t = require('../src/i18n/' + language + '.json');
  const text = (key) => page.getByText(t[key], { exact: true }).filter({ visible: true }).last();
  const tap = (key) => text(key).click();
  const field = (label) => page.getByLabel(label, { exact: true }).last();
  const button = (key) => page.getByRole('button', { name: t[key], exact: true }).last();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  let status = { provider: 'DOCTRACE', status: 'NEW' };
  let submitted;
  await page.route('**/api/v1/doctor/credential', (route) => {
    if (route.request().method() === 'POST') {
      submitted = route.request().postDataJSON();
      const now = Date.now();
      status = {
        ...status,
        ...submitted,
        id: 'test-only',
        registry: 'DOCTRACE',
        status: 'PENDING',
        registry_result: 'MATCH',
        submitted_at: new Date(now).toISOString(),
        registry_checked: new Date(now).toISOString(),
        registry_until: new Date(now + 86400000).toISOString(),
      };
    }
    return route.fulfill({ json: status });
  });
  try {
    await page.goto('http://127.0.0.1:8082');
    await page.getByRole('radio', { name, exact: true }).click();
    await tap('continue');
    await tap('doctorView');
    await field(t.phone + '  (+91)').fill('96' + String(Date.now()).slice(-8));
    await tap('sendCode');
    await field(t.otp).fill('123456');
    await tap('verify');
    await text('registryNotice').waitFor();
    await field(t.name).fill('Sample Doctor');
    await field(t.council).fill('Demo Council');
    await field(t.regNumber).fill('TEST-10');
    assert.ok(await button('requestReview').isDisabled());
    await tap('allowDocTrace');
    await tap('requestReview');
    await text('identityPending').waitFor();
    assert.equal(submitted.allow_doctrace, true);
    assert.equal(await text('makeCode').count(), 0);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await tap('editApplication');
    assert.ok(await button('resubmit').isDisabled());
    await tap('cancel');
    status = {
      ...status,
      correction_field: 'registration',
      registry_result: null,
      registry_until: null,
    };
    await tap('refresh');
    await text('correctionNeeded').waitFor();
    await text('correctionHint').waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await tap('editApplication');
    await tap('allowDocTrace');
    assert.ok(await button('resubmit').isDisabled());
    await field(t.regNumber).fill('TEST-11');
    assert.ok(await button('resubmit').isEnabled());
    await tap('cancel');
    await tap('withdrawApplication');
    await text('withdrawHint').waitFor();
    await tap('cancel');
    assert.deepEqual(errors, []);
    console.log(language, 'DocTrace opt-in, correction, fresh consent and cancellation passed');
  } finally {
    await page.context().close();
  }
}

async function run() {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    for (const [language, name] of Object.entries(languages)) await check(browser, language, name);
  } finally {
    await browser.close();
  }
}
run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
