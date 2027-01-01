// Optional full-stack check against the isolated localhost preview using Playwright + Chrome.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const base = 'http://127.0.0.1:8082';
const run = String(Date.now()).slice(-8);
const elderPhone = '90' + run,
  familyPhone = '91' + run;
async function main() {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const errors = [];
  let current;
  const text = (p, name) => p.getByText(name, { exact: true }).filter({ visible: true }).last();
  const click = async (p, name) => {
    current = p;
    await text(p, name).click();
  };
  const field = async (p, label, value) => {
    current = p;
    await p.getByLabel(label, { exact: true }).last().fill(value);
  };
  const button = async (p, label) => {
    current = p;
    await p.getByRole('button', { name: label, exact: true }).last().click();
  };
  async function setup(role, phone, name) {
    const p = await browser.newPage({ viewport: { width: 390, height: 844 } });
    current = p;
    p.setDefaultTimeout(7000);
    p.on('pageerror', (e) => errors.push(e.message.slice(0, 180)));
    p.on('response', (r) => {
      if (r.status() >= 400 && r.url().includes('/api/'))
        console.log('HTTP', r.status(), new URL(r.url()).pathname);
    });
    await p.goto(base);
    if (role.startsWith('My family')) {
      for (const [code, name] of [
        ['te-IN', 'తెలుగు'],
        ['ta-IN', 'தமிழ்'],
        ['bn-IN', 'বাংলা'],
        ['hi-IN', 'हिन्दी'],
        ['mr-IN', 'मराठी'],
        ['en-IN', 'English'],
      ]) {
        await p.getByRole('radio', { name, exact: true }).click();
        await text(p, require('../src/i18n/' + code + '.json').chooseLanguage).waitFor();
      }
      console.log('All six language choices updated the welcome page');
    }
    await click(p, 'Continue');
    await click(p, role);
    await field(p, 'Mobile number  (+91)', phone);
    await click(p, 'Send code');
    await field(p, '6-digit code', '123456');
    await click(p, 'Verify');
    await field(p, 'Full name', name);
    return p;
  }
  try {
    const elder = await setup('My family will help me set up', elderPhone, 'Sample Elder');
    await field(elder, 'Age', '67');
    await click(elder, 'Female');
    await click(elder, 'Continue');
    await click(elder, 'Skip');
    await click(elder, 'Add medicine');
    await field(elder, 'Medicine name', 'Telm');
    await click(elder, 'Telma 40');
    await field(elder, 'Dose', '1 tablet');
    await click(elder, 'Choose a meal instruction');
    await click(elder, 'After food');
    const now = new Date(Date.now() + 330 * 60000).toISOString().slice(11, 16);
    await field(elder, 'Reminder times 1', now);
    await click(elder, 'Save medicine');
    await click(elder, 'Continue');
    await field(elder, 'Emergency contact  (+91)', familyPhone);
    await click(elder, 'Continue');
    await text(elder, 'Hand the phone back').waitFor();
    const invite = await elder
      .getByText(/^\d{6}$/)
      .last()
      .innerText();
    await click(elder, 'Later');
    await click(elder, 'Finish setup');
    await text(elder, 'Yes, I took it').waitFor();
    if (process.env.MS_SCREENSHOTS) await elder.screenshot({ path: 'tmp/elder.png' });
    console.log('Assisted onboarding, medicine autocomplete and scheduling passed');
    const carer = await setup('I care for someone else', familyPhone, 'Sample Family');
    await click(carer, 'Continue');
    await field(carer, 'Invite code', invite);
    await field(carer, 'Relationship', 'Child');
    await click(carer, 'Join care circle');
    await text(carer, 'Telma 40').waitFor();
    if (process.env.MS_SCREENSHOTS) await carer.screenshot({ path: 'tmp/carer.png' });
    await click(carer, 'Send gentle reminder');
    await text(carer, 'Reminder queued. Delivery isn’t confirmed.').waitFor();
    await elder
      .getByText(/Your family sent a reminder for Telma 40/)
      .filter({ visible: true })
      .first()
      .waitFor({ timeout: 15000 });
    await click(elder, 'OK');
    console.log('New family member, invite, dashboard and development nudge passed');
    await click(elder, 'Hold SOS for 3 seconds');
    await text(elder, 'Send SOS without location').waitFor();
    assert.equal(await text(carer, 'Let them know I’ve seen this').count(), 0);
    await click(elder, 'Send SOS without location');
    await text(elder, 'SOS queued · No reply yet').waitFor();
    await click(carer, 'Let them know I’ve seen this');
    await text(elder, 'SOS seen by a contact').waitFor({ timeout: 12000 });
    await click(elder, 'End this SOS');
    await text(carer, 'SOS seen by a contact').waitFor({ state: 'hidden', timeout: 12000 });
    console.log('SOS review, linked delivery, human acknowledgement and closure passed');
    await button(carer, 'Alerts');
    await text(carer, 'SOS ended').waitFor();
    await text(carer, 'Marked as seen').waitFor();
    await button(carer, 'Push issues');
    await text(carer, 'No device was registered for push.').waitFor();
    if (process.env.MS_SCREENSHOTS) await carer.screenshot({ path: 'tmp/history.png' });
    await button(carer, 'Call back');
    await text(carer, 'Open dialer').waitFor();
    if (process.env.MS_SCREENSHOTS)
      await carer.screenshot({ path: 'tmp/callback.png', animations: 'disabled' });
    // A synthetic outcome exercises persistence. Never hand a number to the OS here.
    await button(carer, 'No one answered');
    await carer.getByText(/^No one answered ·/).last().waitFor();
    await button(carer, 'No answer');
    await button(carer, 'Call back');
    await button(carer, 'Spoke with them');
    await text(carer, 'No alerts match this filter.').waitFor();
    await button(carer, 'All');
    await carer.getByText(/^Spoke with them ·/).last().waitFor();
    await carer.reload();
    await carer.getByText(/^Spoke with them ·/).last().waitFor();
    await button(carer, 'Back');
    console.log('SOS history, missing push device, manual callbacks, filters and reload passed');
    await elder.context().setOffline(true);
    await elder.reload();
    await text(elder, 'Yes, I took it').waitFor();
    await click(elder, 'Snooze 10 min');
    await elder
      .getByText(/^Reminder at /)
      .last()
      .waitFor();
    await click(elder, 'Yes, I took it');
    await text(elder, 'Thank you, dose recorded!').waitFor();
    await elder
      .getByRole('button', { name: /Taken at/ })
      .last()
      .click();
    await elder
      .getByText(/You already recorded/)
      .last()
      .waitFor();
    await click(elder, 'OK');
    await elder.reload();
    await text(elder, 'All doses recorded for today').waitFor();
    await elder.context().setOffline(false);
    await elder.reload();
    await text(elder, 'All doses recorded for today').waitFor();
    for (let i = 0; i < 8; i++) {
      await button(carer, 'Refresh');
      if (await text(carer, '100%').isVisible()) break;
      await carer.waitForTimeout(500);
    }
    await text(carer, '100%').waitFor();
    await click(carer, 'Manage medicines');
    await click(carer, 'Telma 40');
    await field(carer, 'Dose', 'Sample dose');
    await click(carer, 'Save medicine');
    await click(carer, 'Confirm schedule');
    await text(carer, 'Saved').waitFor();
    await click(carer, 'Back');
    await carer
      .getByText(/Sample dose/)
      .filter({ visible: true })
      .last()
      .waitFor({ timeout: 16000 });
    await button(carer, 'Alerts');
    await click(carer, 'Settings');
    await click(carer, 'Quiet hours');
    await click(carer, 'Save');
    await text(carer, 'Saved').waitFor();
    console.log(
      'Offline snooze, confirmation, duplicate guard, reconnection, edit and quiet hours passed',
    );
    await elder.route(
      '**/api/v1/sync/batch',
      (route) => route.fulfill({ status: 401, json: { detail: 'Session expired' } }),
      { times: 1 },
    );
    await elder.reload();
    await text(elder, 'All doses recorded for today').waitFor();
    await click(elder, 'Sign in again to sync changes.');
    await click(elder, 'Send code');
    await field(elder, '6-digit code', '123456');
    await click(elder, 'Verify');
    await text(elder, 'All doses recorded for today').waitFor();
    await button(elder, 'Settings');
    await click(elder, 'Care circle');
    await click(elder, 'Allow schedule edits');
    await text(elder, 'Saved').waitFor();
    await click(elder, 'Remove access');
    await click(elder, 'Remove access');
    await text(elder, 'Access removed. Your invite code has changed.').waitFor();
    await click(elder, 'Back');
    await click(elder, 'Sign out');
    await click(elder, 'Sign out');
    await text(elder, 'Choose your language').waitFor();
    console.log('Session renewal, edit permissions, access revocation and sign-out passed');
    const requests = [];
    elder.on('request', (r) => {
      if (r.url().includes('/api/')) requests.push(r.url());
    });
    await elder.context().setOffline(true);
    await click(elder, 'Continue');
    await click(elder, 'Try the offline demo');
    await text(elder, 'Offline demo').waitFor();
    await click(elder, 'Add medicine');
    await field(elder, 'Medicine name', 'Demo reminder');
    await field(elder, 'Dose', 'Sample');
    await click(elder, 'Choose a meal instruction');
    await click(elder, 'Any time');
    await field(
      elder,
      'Reminder times 1',
      new Date(Date.now() + 330 * 60000).toISOString().slice(11, 16),
    );
    await click(elder, 'Save medicine');
    await text(elder, 'Yes, I took it').waitFor();
    await elder.reload();
    await text(elder, 'Demo reminder').waitFor();
    await click(elder, 'Yes, I took it');
    await text(elder, 'Thank you, dose recorded!').waitFor();
    await elder.reload();
    await text(elder, 'All doses recorded for today').waitFor();
    assert.deepEqual(requests, []);
    const cached = await elder.evaluate(async () =>
      (
        await Promise.all(
          (await caches.keys())
            .filter((name) => name.startsWith('ms-static-'))
            .map(async (name) => (await (await caches.open(name)).keys()).map((r) => r.url)),
        )
      ).flat(),
    );
    assert.ok(cached.some((url) => url.endsWith('/index.html')));
    assert.ok(!cached.some((url) => url.includes('/api/')));
    console.log('Offline reload, local-only sample schedule and API cache exclusion passed');
    assert.deepEqual(errors, []);
  } catch (e) {
    if (current)
      console.log(current.url(), (await current.locator('body').innerText()).slice(-800), errors);
    throw e;
  } finally {
    await browser.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
