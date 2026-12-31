// Local preview only. All users, pills and schedules are fictional.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { randomUUID } = require('node:crypto');
const base = 'http://127.0.0.1:8082';
const languages = {
  'en-IN': 'English',
  'te-IN': 'తెలుగు',
  'ta-IN': 'தமிழ்',
  'hi-IN': 'हिन्दी',
  'bn-IN': 'বাংলা',
  'mr-IN': 'मराठी',
};

async function post(route, data, token) {
  const response = await fetch(base + '/api/v1/' + route, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token && { Authorization: 'Bearer ' + token }),
    },
    body: JSON.stringify(data),
  });
  assert.equal(response.status, 200, route);
  return response.json();
}
async function account(number, role, language) {
  const { access_token: token } = await post('auth/verify-otp', {
    phone_number: '+91' + number,
    otp: '123456',
  });
  const { user } = await post(
    'profiles/setup',
    {
      role,
      preferred_language: language,
      full_name: 'Sample ' + role,
      ...(role === 'ELDER' && { emergency_contact: '+9193' + number.slice(-8) }),
    },
    token,
  );
  return { user, token, number };
}

async function exercise(browser, language, languageName) {
  const t = require('../src/i18n/' + language + '.json');
  const suffix = String(Date.now()).slice(-8);
  const elder = await account('94' + suffix, 'ELDER', language);
  const loggedAt = new Date();
  const time = new Date(loggedAt.getTime() + 330 * 60000).toISOString().slice(11, 16);
  const med = {
    id: randomUUID(),
    elder_id: elder.user.id,
    name: 'Sample tablets',
    dosage: '1 tablet',
    reminder_times: [time],
    client_updated_at: new Date(loggedAt.getTime() - 60000).toISOString(),
  };
  await post('sync/batch', { medications: [med] }, elder.token);
  const errors = [];
  const pages = [];
  const label = (page, value) => page.getByText(value, { exact: true }).filter({ visible: true }).last();
  const tap = (page, key) => label(page, t[key]).click();
  const field = (page, key) => page.getByLabel(t[key], { exact: true }).last();
  const total = (page, count) => label(page, t.stockTotal.replace('{n}', String(count))).waitFor();
  const narrow = async (page) =>
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  async function login(account, role) {
    const page = await browser.newPage({
      viewport: { width: 360, height: 760 },
      serviceWorkers: 'block',
    });
    pages.push(page);
    page.on('pageerror', (e) => errors.push(e.message));
    page.setDefaultTimeout(18000);
    await page.goto(base);
    await page.getByRole('radio', { name: languageName, exact: true }).click();
    await tap(page, 'continue');
    await tap(page, role);
    await page
      .getByLabel(t.phone + '  (+91)', { exact: true })
      .last()
      .fill(account.number);
    await tap(page, 'sendCode');
    await field(page, 'otp').fill('123456');
    await tap(page, 'verify');
    return page;
  }
  async function capture(page, name) {
    if (!process.env.MS_SCREENSHOTS || language !== 'en-IN') return;
    await page.setViewportSize({ width: 420, height: 1060 });
    await page.screenshot({ path: 'tmp/s13-' + name + '.png', animations: 'disabled' });
    await page.setViewportSize({ width: 360, height: 760 });
  }
  try {
    const e = await login(elder, 'elder');
    await tap(e, 'stockTitle');
    await tap(e, 'stockStart');
    assert.equal(await field(e, 'stockDays').inputValue(), '7');
    await field(e, 'stockCount').fill('8');
    await field(e, 'stockUnits').fill('1.5');
    assert.ok(await e.getByRole('button', { name: t.save, exact: true }).last().isDisabled());
    await field(e, 'stockUnits').fill('1');
    await narrow(e);
    await tap(e, 'save');
    await total(e, 8);
    await tap(e, 'done');
    if (language === 'en-IN') {
      const carer = await account('95' + suffix, 'CARETAKER', language);
      await post(
        'care-links/join',
        { invite_code: elder.user.invite_code, relationship: 'Child' },
        carer.token,
      );
      const c = await login(carer, 'caretaker');
      await tap(c, 'pharmTitle');
      await label(c, t.pharmPrivacy).waitFor();
      await tap(c, 'done');
      await tap(c, 'stockTitle');
      await total(c, 8);
      await tap(c, 'stockAdd');
      await field(c, 'stockAdded').fill('12');
      const synced = e.waitForResponse(
        (r) =>
          r.url().endsWith('/sync/batch') &&
          r
            .request()
            .postDataJSON()
            ?.dose_logs?.some((d) => d.status === 'TAKEN'),
      );
      await tap(e, 'taken');
      assert.ok((await synced).ok());
      await tap(e, 'stockTitle');
      await total(e, 7);
      await label(e, t.stockLow).waitFor();
      await capture(e, 'low');
      await tap(e, 'pharmTitle');
      assert.equal(await field(e, 'pharmArea').inputValue(), '');
      await tap(e, 'done');
      await total(e, 7);
      await tap(c, 'save');
      await label(c, t.stockChanged).waitFor();
      await total(c, 7);
      await tap(c, 'stockAdd');
      await field(c, 'stockAdded').fill('12');
      await tap(c, 'save');
      await total(c, 19);
      await label(c, '+12').waitFor();
      await narrow(c);
      await capture(c, 'refilled');
      await total(e, 19);
    } else {
      await tap(e, 'stockTitle');
    }
    await tap(e, 'stockAdjust');
    await field(e, 'stockCount').fill(language === 'te-IN' ? '౩' : '3');
    await tap(e, 'save');
    await total(e, 3);
    await label(e, t.stockRefill).waitFor();
    await narrow(e);
    await tap(e, 'stockStop');
    await label(e, t.stockDelete).waitFor();
    await tap(e, 'cancel');
    await total(e, 3);
    await tap(e, 'stockStop');
    await tap(e, 'stockStop');
    await label(e, t.stockStart).waitFor();
    assert.deepEqual(errors, []);
    console.log(language, 'inventory and refill screens passed');
  } finally {
    for (const page of pages) await page.context().close();
  }
}
async function run() {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    for (const [code, name] of Object.entries(languages)) await exercise(browser, code, name);
  } finally {
    await browser.close();
  }
}
run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
