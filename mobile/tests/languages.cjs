// Run the short demo offline on a narrow screen, including regional number input.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const languages = [
  ['en-IN', 'English', '0'],
  ['te-IN', 'తెలుగు', '౦'],
  ['ta-IN', 'தமிழ்', '௦'],
  ['hi-IN', 'हिन्दी', '०'],
  ['bn-IN', 'বাংলা', '০'],
  ['mr-IN', 'मराठी', '०'],
];

async function check(browser, [locale, language, zero]) {
  const text = require('../src/i18n/' + locale + '.json');
  const page = await browser.newPage({ viewport: { width: 360, height: 740 } });
  const errors = [];
  const label = (key) => page.getByText(text[key], { exact: true }).filter({ visible: true }).last();
  const tap = (key) => label(key).click();
  page.setDefaultTimeout(12000);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (req) => {
    if (req.url().includes('/api/')) errors.push('Unexpected API request');
  });
  try {
    await page.goto('http://127.0.0.1:8082');
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await page.context().setOffline(true);
    await page.getByRole('radio', { name: language, exact: true }).click();
    await tap('continue');
    await tap('tryDemo');
    await tap('addMed');
    await page.getByLabel(text.medName, { exact: true }).last().fill('Demo');
    await page.getByLabel(text.dosage, { exact: true }).last().fill('Sample');
    await tap('chooseFood');
    await tap('ANYTIME');
    const now = new Date(Date.now() + 330 * 60000).toISOString().slice(11, 16);
    const digits = now
      .replace(':', '')
      .replace(/[0-9]/g, (n) => String.fromCharCode(zero.charCodeAt(0) + Number(n)));
    await page
      .getByLabel(text.times + ' 1', { exact: true })
      .last()
      .fill(digits);
    await tap('saveMed');
    await label('taken').waitFor();
    await tap('snooze');
    await label('taken').waitFor();
    await tap('taken');
    await label('recorded').waitFor();
    await page.reload();
    await label('allDone').waitFor();
    assert.deepEqual(errors, []);
    console.log(locale, 'offline demo, time entry, snooze, confirmation and reload passed');
  } catch (e) {
    console.log(locale, (await page.locator('body').innerText()).slice(-450), errors);
    throw e;
  } finally {
    await page.context().close();
  }
}
async function main() {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    for (const language of languages) await check(browser, language);
  } finally {
    await browser.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
