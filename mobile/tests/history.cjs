// Optional live preview check. Prepare synthetic accounts without sending SMS or placing calls.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const base = 'http://127.0.0.1:8082';
const languages = ['en-IN', 'te-IN', 'ta-IN', 'hi-IN', 'bn-IN', 'mr-IN'];
const names = ['English', 'తెలుగు', 'தமிழ்', 'हिन्दी', 'বাংলা', 'मराठी'];

async function api(route, body, token, method = 'POST') {
  const res = await fetch(base + '/api/v1/' + route, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
    body: JSON.stringify(body),
  });
  assert.equal(res.status, 200, route);
  return res.json();
}

async function profile(role, phone, language) {
  const { access_token: token } = await api('auth/verify-otp', {
    phone_number: '+91' + phone,
    otp: '123456',
  });
  const { user } = await api(
    'profiles/setup',
    { role, preferred_language: language, full_name: 'Sample ' + role },
    token,
  );
  return { user, token };
}

async function check(browser, language, index) {
  const suffix = String(Date.now()).slice(-7) + index;
  const phone = '95' + suffix;
  const elder = await profile('ELDER', '94' + suffix, language);
  const family = await profile('CARETAKER', phone, language);
  await api(
    'care-links/join',
    { invite_code: elder.user.invite_code, relationship: 'Child' },
    family.token,
  );
  const { requests } = await api('sos', {}, elder.token);
  await api('sos/' + requests[0].id, undefined, elder.token, 'DELETE');
  const page = await browser.newPage({ viewport: { width: 360, height: 740 } });
  const t = require('../src/i18n/' + language + '.json');
  const text = (key) => page.getByText(t[key], { exact: true }).filter({ visible: true }).last();
  const tap = (key) => text(key).click();
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.setDefaultTimeout(12000);
  try {
    await page.goto(base);
    await page.getByRole('radio', { name: names[index], exact: true }).click();
    await tap('continue');
    await tap('caretaker');
    await page
      .getByLabel(t.phone + '  (+91)', { exact: true })
      .last()
      .fill(phone);
    await tap('sendCode');
    await page.getByLabel(t.otp, { exact: true }).last().fill('123456');
    await tap('verify');
    await page.getByText(/SOS 1$/).last().waitFor();
    await tap('weeklyReport');
    await text('weekEmpty').waitFor();
    await text('missedAlerts').waitFor();
    await tap('weekLast');
    await text('weekBeforeLink').waitFor();
    await tap('weekCurrent');
    await text('weekNote').waitFor();
    await page.getByRole('button', { name: t.cancel, exact: true }).last().click();
    await page.getByRole('button', { name: t.alerts, exact: true }).last().click();
    await tap('failures');
    await text('sosEnded').waitFor();
    await text('NO_DEVICE').waitFor();
    await tap('callBack');
    await text('openDialer').waitFor();
    await tap('NO_ANSWER');
    await tap('followup');
    await text('callBack').waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    assert.deepEqual(errors, []);
    console.log(language, 'weekly report, closed SOS, missing device, follow-up and narrow viewport passed');
  } finally {
    await page.context().close();
  }
}

async function run() {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    for (const [index, language] of languages.entries()) await check(browser, language, index);
  } finally {
    await browser.close();
  }
}
run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
