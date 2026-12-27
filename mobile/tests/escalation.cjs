// Use the running preview and its real minute worker. Never open the dialer.
const { chromium } = require('playwright');
const { randomUUID } = require('node:crypto');
const assert = require('node:assert/strict');
const base = 'http://127.0.0.1:8082';
const suffix = String(Date.now()).slice(-8);
const elder = '+9192' + suffix;
const family = '93' + suffix;
async function api(path, body, token) {
  const response = await fetch(base + '/api/v1/' + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
    body: body && JSON.stringify(body),
  });
  assert.equal(response.status, 200, path + ' returned ' + response.status);
  return response.json();
}
async function main() {
  const { access_token: token } = await api('auth/verify-otp', { phone_number: elder, otp: '123456' });
  const { user } = await api(
    'profiles/setup',
    { role: 'ELDER', preferred_language: 'en-IN', full_name: 'Sample Elder' },
    token,
  );
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const p = await browser.newPage({ viewport: { width: 390, height: 844 } });
    p.setDefaultTimeout(12000);
    const click = (name) => p.getByText(name, { exact: true }).filter({ visible: true }).last().click();
    const fill = (name, value) => p.getByLabel(name, { exact: true }).last().fill(value);
    await p.goto(base);
    await click('Continue');
    await click('I care for someone else');
    await fill('Mobile number  (+91)', family);
    await click('Send code');
    await fill('6-digit code', '123456');
    await click('Verify');
    await fill('Full name', 'Sample Family');
    await click('Continue');
    await fill('Invite code', user.invite_code);
    await fill('Relationship', 'Child');
    await click('Join care circle');
    await p.getByRole('button', { name: 'Refresh', exact: true }).last().waitFor();
    // The care link exists before the worker can see this overdue slot.
    const created = new Date(Date.now() - 7 * 60000).toISOString();
    const dueIST = new Date(Date.now() + (330 - 6) * 60000).toISOString();
    const scheduled_time = dueIST.slice(11, 16);
    const med = {
      id: randomUUID(),
      elder_id: user.id,
      name: 'Demo reminder',
      dosage: 'Sample',
      food_instruction: 'WITH_FOOD',
      reminder_times: [scheduled_time],
      client_updated_at: created,
    };
    await api('sync/batch', { medications: [med] }, token);
    const alert = p
      .getByText(/Sample Elder has not recorded Demo reminder scheduled for/)
      .filter({ visible: true });
    await alert.first().waitFor({ timeout: 80000 });
    await p
      .getByRole('button', { name: 'Call ' + elder, exact: true })
      .last()
      .waitFor();
    console.log('The minute worker raised a missed-dose alert with a call action.');
    const now = new Date().toISOString();
    await api(
      'sync/batch',
      {
        dose_logs: [
          {
            id: randomUUID(),
            elder_id: user.id,
            medication_id: med.id,
            scheduled_time,
            scheduled_date: dueIST.slice(0, 10),
            status: 'TAKEN',
            taken_at: now,
            client_updated_at: now,
          },
        ],
      },
      token,
    );
    await alert.first().waitFor({ state: 'hidden' });
    if (dueIST.slice(0, 10) === new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10)) {
      await p.getByRole('button', { name: 'Refresh', exact: true }).last().click();
      await p.getByText('100%', { exact: true }).last().waitFor();
    }
    console.log('The late confirmation cleared the active alert and updated the family view.');
    await p.getByRole('button', { name: 'Alerts', exact: true }).last().click();
    await p.getByText(/Dose recorded later/).last().waitFor();
    await click('Call back');
    await p.getByText('Open dialer', { exact: true }).last().waitFor();
    console.log('History retained the late confirmation and a callback option. No call placed.');
  } finally {
    await browser.close();
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
