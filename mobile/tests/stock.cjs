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
    await page.screenshot({ path: 'tmp/s18-' + name + '.png', animations: 'disabled' });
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
    let partner, link;
    if (language === 'en-IN') {
      const carer = await account('95' + suffix, 'CARETAKER', language);
      link = await post(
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
      await tap(c, 'done');
      partner = c;
      await e.bringToFront();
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
    const updates = [];
    const outside = [];
    for (const p of pages) {
      p.on('request', (req) => {
        if (req.url().includes('/stock/') && req.method() === 'POST') updates.push(req.postDataJSON());
        if (/^https?:/.test(req.url()) && !req.url().startsWith(base + '/')) outside.push(req.url());
      });
    }
    await tap(e, 'planNew');
    await tap(e, 'pharmTitle');
    await field(e, 'pharmArea').fill('Vardhman Medicare Indore');
    await tap(e, 'pharmSearch');
    await tap(e, 'planSelect');
    await field(e, 'planAmount').fill('1.5');
    assert.ok(await e.getByRole('button', { name: t.planSave, exact: true }).last().isDisabled());
    await field(e, 'planAmount').fill(language === 'bn-IN' ? '১৫' : '15');
    await capture(e, 'plan');
    await tap(e, 'planSave');
    await label(e, t.planPlanned).waitFor();
    assert.deepEqual(Object.keys(updates[0]).sort(), [
      'action',
      'pharmacy_id',
      'quantity',
      'revision',
      'schedule_at',
    ]);
    assert.equal(updates[0].quantity, 15);
    assert.ok(/^n\d+$/.test(updates[0].pharmacy_id));
    await narrow(e);
    if (partner) {
      await tap(partner, 'stockTitle');
      await tap(partner, 'planTitle');
      await tap(partner, 'planPlace');
      await label(partner, t.planPlaced).waitFor();
      await tap(partner, 'done');
      // The elder's open plan should follow the caregiver's change on the next refresh.
      await e.bringToFront();
      await label(e, t.planPlaced + ' · ' + t.planPills.replace('{n}', '15')).waitFor();
      await label(e, med.dosage + ' · ' + t.stockTotal.replace('{n}', '3')).waitFor();
    } else await tap(e, 'planPlace');
    await tap(e, 'planMarkReady');
    await label(e, t.planReady).waitFor();
    await narrow(e);
    await capture(e, 'ready');
    await tap(e, 'planReceive');
    assert.equal(await field(e, 'planActual').inputValue(), '');
    await field(e, 'planActual').fill('9999');
    assert.ok(await e.getByRole('button', { name: t.planConfirm, exact: true }).last().isDisabled());
    await field(e, 'planActual').fill('10');
    await label(e, t.planTotal.replace('{n}', '13')).waitFor();
    await capture(e, 'receipt');
    await tap(e, 'planConfirm');
    await label(e, t.planReceived).waitFor();
    await capture(e, 'history');
    await tap(e, 'planAgain');
    await label(e, t.planPlanned + ' · ' + t.planPills.replace('{n}', '15')).waitFor();
    assert.equal(updates.at(-1).pharmacy_id, updates[0].pharmacy_id);
    assert.equal(updates.at(-1).quantity, 15);
    await tap(e, 'planCancel');
    await label(e, t.planCancelHint).waitFor();
    await tap(e, 'planCancel');
    await label(e, t.planCancelled).waitFor();
    await tap(e, 'done');
    await total(e, 13);
    await label(e, '+10').waitFor();
    assert.deepEqual(
      updates.map((u) => u.action),
      ['PLAN', 'PLACED', 'READY', 'RECEIVE', 'PLAN', 'CANCEL'],
    );
    assert.deepEqual(outside, []);
    await tap(e, 'priceTitle');
    await label(e, t.priceEmpty).waitFor();
    const countShops = (n) => label(e, t.priceCount.replace('{n}', String(n))).waitFor();
    async function addPrice(name, units, value, option = false) {
      await tap(e, 'priceAdd');
      await tap(e, 'pharmTitle');
      await field(e, 'pharmArea').fill(name + ' Indore');
      await tap(e, 'pharmSearch');
      await tap(e, 'planSelect');
      if (option) {
        await tap(e, 'priceGeneric');
        await field(e, 'priceName').fill('Fictional option');
      }
      await field(e, 'priceUnits').fill(units);
      await field(e, 'priceAmount').fill('1.222');
      assert.ok(await e.getByRole('button', { name: t.priceSave, exact: true }).last().isDisabled());
      await field(e, 'priceAmount').fill(value);
      await tap(e, 'priceSave');
      await label(e, t.priceAdd).waitFor();
      assert.equal(updates.at(-1).action, 'QUOTE');
      assert.ok(!('latitude' in updates.at(-1)) && !('phone' in updates.at(-1)));
    }
    await addPrice('Vardhman Medicare', '15', '75');
    await countShops(1);
    assert.equal(await label(e, t.priceLow).count(), 0);
    await addPrice('Medicine Corner', '20', language === 'te-IN' ? '౯౨.౦౦' : '92.00');
    await addPrice('Yatika Medical Store', '10', '48');
    await countShops(3);
    await label(e, '₹4.60 ' + t.priceEach).waitFor();
    assert.equal(await label(e, t.priceLow).count(), 1);
    await narrow(e);
    await capture(e, 'prices');
    await addPrice('Medicine Corner', '10', '20', true);
    await countShops(3);
    await label(e, 'Fictional option').click();
    await label(e, t.priceCaution).waitFor();
    assert.equal(await label(e, t.pricePlan).count(), 0);
    await tap(e, 'remove');
    await label(e, t.priceDelete).waitFor();
    await tap(e, 'remove');
    await label(e, t.priceAdd).waitFor();
    assert.equal(await label(e, 'Fictional option').count(), 0);
    await label(e, 'Vardhman Medicare').click();
    await tap(e, 'priceUpdate');
    assert.equal(await field(e, 'priceAmount').inputValue(), '');
    await field(e, 'priceAmount').fill('80.25');
    await tap(e, 'priceSave');
    await countShops(3);
    assert.equal(updates.at(-1).paise, 8025);
    const buyer = partner || e;
    if (partner) {
      await tap(e, 'done');
      await tap(partner, 'priceTitle');
      await label(partner, t.priceCount.replace('{n}', '3')).waitFor();
    }
    await tap(buyer, 'priceLow');
    await label(buyer, 'Medicine Corner').waitFor();
    await label(buyer, t.pricePlan).waitFor();
    await narrow(buyer);
    await capture(buyer, 'price-detail');
    await tap(buyer, 'pricePlan');
    await label(buyer, t.planPlanned + ' · ' + t.planPills.replace('{n}', '20')).waitFor();
    assert.ok(updates.at(-1).quote_id);
    await tap(buyer, 'planCancel');
    await label(buyer, t.planCancelHint).waitFor();
    await tap(buyer, 'planCancel');
    await label(buyer, t.planNew).waitFor();
    await tap(buyer, 'done');
    await total(buyer, 13);
    if (partner) {
      await tap(e, 'done');
      await tap(e, 'stockTitle');
      await total(e, 13);
    }
    assert.deepEqual(outside, []);
    await tap(e, 'stockStop');
    await label(e, t.stockDelete).waitFor();
    await tap(e, 'cancel');
    await total(e, 13);
    await tap(e, 'stockStop');
    await tap(e, 'stockStop');
    await label(e, t.stockStart).waitFor();
    await tap(e, 'done');
    await tap(e, 'schedule');
    await tap(e, 'manage');
    await tap(e, 'addMed');
    await field(e, 'medName').fill('Sample overlap');
    await field(e, 'dosage').fill('Sample dose');
    await tap(e, 'chooseFood');
    await tap(e, 'ANYTIME');
    await e
      .getByLabel(t.times + ' 1', { exact: true })
      .last()
      .fill(time);
    await tap(e, 'saveMed');
    await label(e, t.scheduleOverlap).waitFor();
    await narrow(e);
    await capture(e, 'overlap');
    await tap(e, 'back');
    await tap(e, 'cancel');
    await label(e, med.name).click();
    await field(e, 'dosage').fill('Updated sample');
    await tap(e, 'saveMed');
    await label(e, t.scheduleReset).waitFor();
    await narrow(e);
    await capture(e, 'review');
    const waitSync = () =>
      e.waitForResponse(
        (r) =>
          r.url().endsWith('/sync/batch') &&
          r
            .request()
            .postDataJSON()
            ?.medications?.some((m) => m.id === med.id),
      );
    const change = waitSync();
    await tap(e, 'scheduleConfirm');
    assert.ok((await change).ok());
    await label(e, med.name).click();
    await tap(e, 'archive');
    await label(e, t.scheduleArchiveHint).waitFor();
    await tap(e, 'cancel');
    await tap(e, 'archive');
    await label(e, t.scheduleArchiveHint).waitFor();
    const archive = waitSync();
    await tap(e, 'archive');
    assert.ok((await archive).ok());
    await tap(e, 'scheduleHistory');
    await label(e, t.scheduleArchived).waitFor();
    await label(e, t.scheduleEdited).waitFor();
    await label(e, t.scheduleAdded).waitFor();
    await label(e, t.scheduleBefore).waitFor();
    await narrow(e);
    await capture(e, 'schedule-history');
    await tap(e, 'done');
    await label(e, t.noMedicines).waitFor();
    async function add(name, clock) {
      await tap(e, 'addMed');
      await field(e, 'medName').fill('Fictional brand');
      await label(e, t.ddiMissing).waitFor();
      await field(e, 'medName').fill(name);
      await field(e, 'dosage').fill('Sample');
      await tap(e, 'chooseFood');
      await tap(e, 'ANYTIME');
      await e
        .getByLabel(t.times + ' 1', { exact: true })
        .last()
        .fill(clock);
      await tap(e, 'saveMed');
    }
    await add('Simvastatin', '08:00');
    await label(e, 'Simvastatin').waitFor();
    await e.context().setOffline(true);
    await add('Clarithromycin', '19:00');
    await label(e, t.ddiContra).waitFor();
    await label(e, t.ddiMuscle).waitFor();
    await label(e, 'DailyMed §7.1 · v11').waitFor();
    assert.equal(await label(e, t.scheduleConfirm).count(), 0);
    await narrow(e);
    await capture(e, 'interaction');
    await tap(e, 'back');
    await tap(e, 'cancel');
    assert.equal(await label(e, 'Clarithromycin').count(), 0);
    await e.context().setOffline(false);
    await add('Clarithromycin', '19:00');
    await tap(e, 'ddiRead');
    await label(e, t.scheduleReview).waitFor();
    const savedPair = e.waitForResponse(
      (r) =>
        r.url().endsWith('/sync/batch') &&
        r
          .request()
          .postDataJSON()
          ?.medications?.some((m) => m.name === 'Clarithromycin'),
    );
    await tap(e, 'scheduleConfirm');
    assert.ok((await savedPair).ok());
    await label(e, t.ddiCount.replace('{n}', '1')).click();
    await label(e, 'Simvastatin + Clarithromycin').waitFor();
    await label(e, t.ddiLimit).waitFor();
    await narrow(e);
    await tap(e, 'done');
    if (partner) {
      const response = await fetch(base + '/api/v1/care-links/' + link.link_id + '/permissions', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + elder.token },
        body: JSON.stringify({ can_edit_schedule: false }),
      });
      assert.ok(response.ok);
      await partner.bringToFront();
      await partner.reload();
      await tap(partner, 'ddiTitle');
      await label(partner, 'Simvastatin + Clarithromycin').waitFor();
      await label(partner, t.ddiLimit).waitFor();
      await narrow(partner);
      await capture(partner, 'interaction-family');
      await tap(partner, 'done');
    }
    assert.deepEqual(outside, []);
    assert.deepEqual(errors, []);
    console.log(language, 'stock, prices, refill, schedules, history and interaction review passed');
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
