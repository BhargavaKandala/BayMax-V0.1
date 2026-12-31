// Synthetic geolocation only. No calls or external map requests.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const base = 'http://127.0.0.1:8082';
const locales = {
  'en-IN': 'English',
  'hi-IN': 'हिन्दी',
  'te-IN': 'తెలుగు',
  'ta-IN': 'தமிழ்',
  'bn-IN': 'বাংলা',
  'mr-IN': 'मराठी',
};

async function visit(browser, language, name) {
  const p = await browser.newPage({ viewport: { width: 360, height: 760 }, serviceWorkers: 'block' });
  const t = require('../src/i18n/' + language + '.json');
  const label = (key) => p.getByText(t[key], { exact: true }).filter({ visible: true }).last();
  const button = (key) =>
    p.getByRole('button', { name: t[key], exact: true }).filter({ visible: true }).last();
  const tap = (key) => button(key).click();
  const errors = [],
    traffic = [];
  p.setDefaultTimeout(11500);
  p.on('pageerror', (e) => errors.push(e.message));
  await p.addInitScript(() => {
    window.attempts = 0;
    window.maps = [];
    window.open = (url) => {
      window.maps.push(url);
      return null;
    };
    Object.defineProperty(navigator, 'geolocation', {
      value: {
        getCurrentPosition(ok, fail) {
          window.attempts++;
          if (window.attempts === 1) fail({ code: 1 });
          else if (window.attempts === 2) ok({ coords: { latitude: 22.72, longitude: 75.86 } });
          else window.delayed = ok;
        },
      },
    });
  });
  async function shot(id) {
    if (language !== 'en-IN' || !process.env.MS_SCREENSHOTS) return;
    await p.setViewportSize({ width: 430, height: 1180 });
    await p.screenshot({ path: 'tmp/s14-' + id + '.png', animations: 'disabled' });
    await p.setViewportSize({ width: 360, height: 760 });
  }
  try {
    await p.goto(base);
    await p.getByRole('radio', { name, exact: true }).click();
    await label('continue').click();
    await label('tryDemo').click();
    await button('pharmTitle').waitFor();
    await p.context().setOffline(true);
    p.on('request', (request) => {
      if (request.url().includes('/api/') || request.url().startsWith('https://'))
        traffic.push(request.url());
    });
    await tap('pharmTitle');
    assert.equal(await p.evaluate(() => window.attempts), 0);
    await shot('search');
    await tap('pharmGPS');
    await label('pharmDenied').waitFor();
    const input = p.getByLabel(t.pharmArea, { exact: true });
    await input.fill('Indore');
    await tap('pharmSearch');
    await label('pharmOpen').first().waitFor();
    await p.getByRole('checkbox', { name: t.pharmOpen, exact: true }).click();
    await p.getByRole('checkbox', { name: t.pharmHasPhone, exact: true }).click();
    await button('call').waitFor();
    await tap('pharmNext');
    await tap('pharmPrevious');
    await p.getByRole('button', { name: t.call, exact: true }).first().click();
    await button('openDialer').waitFor();
    await tap('cancel');
    await p.getByRole('button', { name: t.pharmMap, exact: true }).first().click();
    const urls = await p.evaluate(() => window.maps);
    assert.equal(urls.length, 1);
    assert.match(urls[0], /^https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=[.\d]+%2C[.\d]+$/);
    await tap('pharmNew');
    await tap('pharmGPS');
    await label('pharmDistance').waitFor();
    await p.getByRole('checkbox', { name: t.pharmOpen, exact: true }).click();
    await p.getByRole('checkbox', { name: t.pharmHasPhone, exact: true }).click();
    await label('pharmDistance').waitFor();
    assert.equal(await p.locator('svg[viewBox="0 0 300 190"] g').count(), 5);
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await shot('nearby');
    await tap('done');
    await tap('pharmTitle');
    assert.equal(await input.inputValue(), '');
    await tap('pharmGPS');
    await tap('done');
    await p.evaluate(() => window.delayed({ coords: { latitude: 12, longitude: 73 } }));
    await tap('pharmTitle');
    await input.fill('unknownzzzzz');
    await tap('pharmSearch');
    await label('pharmNone').waitFor();
    await tap('done');
    assert.deepEqual(traffic, []);
    assert.deepEqual(errors, []);
    console.log(
      language,
      'offline pharmacy search, filters, map, dialer preview, location denial and close passed',
    );
  } finally {
    await p.context().close();
  }
}
async function run() {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    for (const [lang, name] of Object.entries(locales)) await visit(browser, lang, name);
  } finally {
    await browser.close();
  }
}
run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
