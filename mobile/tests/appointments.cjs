// Real API and two synthetic accounts on the isolated SQLite preview only.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const review = require('./review.cjs');
const pin = process.env.MS_RELAY_PIN;
const base = pin ? 'https://127.0.0.1:8443' : 'http://127.0.0.1:8082';
const languages = {
  'en-IN': 'English',
  'hi-IN': 'हिन्दी',
  'te-IN': 'తెలుగు',
  'ta-IN': 'தமிழ்',
  'bn-IN': 'বাংলা',
  'mr-IN': 'मराठी',
};
async function post(path, data, token) {
  const response = await fetch(base + '/api/v1/' + path, {
    method: 'POST',
    body: JSON.stringify(data),
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
  });
  assert.equal(response.status, 200, path);
  return response.json();
}

async function exercise(browser, language, local) {
  const t = require('../src/i18n/' + language + '.json');
  const suffix = String(Date.now()).slice(-8);
  const elder = '96' + suffix,
    doctor = '97' + suffix;
  const auth = async (number, doctor_view) =>
    (await post('auth/verify-otp', { phone_number: '+91' + number, otp: '123456', doctor_view }))
      .access_token;
  const token = await auth(elder, false);
  await post(
    'profiles/setup',
    {
      role: 'ELDER',
      preferred_language: language,
      full_name: 'Sample Elder',
      emergency_contact: '+9193' + suffix,
    },
    token,
  );
  const application = await post(
    'doctor/credential',
    { full_name: 'Sample Doctor', council: 'Demo Council', registration: 'DEMO-' + suffix },
    await auth(doctor, true),
  );
  review(application.id, 'approve');
  const pages = [],
    errors = [];
  const label = (p, value) => p.getByText(value, { exact: true }).filter({ visible: true }).last();
  const tap = (p, key) => label(p, t[key]).click();
  const fill = (p, name, value) => p.getByLabel(name, { exact: true }).last().fill(value);
  const phone = t.phone + '  (+91)';
  async function login(role, number) {
    const p = await browser.newPage({ viewport: { width: 360, height: 760 }, serviceWorkers: 'block' });
    pages.push(p);
    p.setDefaultTimeout(17000);
    p.on('pageerror', (err) => errors.push(err.message));
    p.on('request', (r) => {
      if (/^https?:/.test(r.url()) && !r.url().startsWith(base + '/')) errors.push('external request');
    });
    await p.goto(base);
    await p.getByRole('radio', { name: local, exact: true }).click();
    await tap(p, 'continue');
    await tap(p, role);
    await fill(p, phone, number);
    await tap(p, 'sendCode');
    await fill(p, t.otp, '123456');
    await tap(p, 'verify');
    return p;
  }
  async function capture(p, name) {
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (language !== 'en-IN' || !process.env.MS_SCREENSHOTS) return;
    await p.setViewportSize({
      width: 430,
      height: ['rx', 'received', 'prescriptions', 'imported', 'renew-review'].includes(name)
        ? 2050
        : ['form', 'extension', 'extended'].includes(name)
          ? 1500
          : 1120,
    });
    await p.screenshot({ path: 'tmp/s24-' + name + '.png', animations: 'disabled' });
    await p.setViewportSize({ width: 360, height: 760 });
  }

  // Two independent logins use generated media only. Screen sharing also uses a synthetic stream.
  async function openRoom(page) {
    await page.bringToFront();
    await tap(page, 'visitJoin');
    const opened = page.context().waitForEvent('page');
    await tap(page, 'visitLaunch');
    const room = await opened;
    room.setDefaultTimeout(20000);
    room.on('pageerror', (e) => errors.push(e.message));
    await room.setViewportSize({ width: 390, height: 800 });
    await label(room, t.callJoin).waitFor();
    assert.equal(room.url(), base + '/api/v1/video/room');
    assert.equal(await room.evaluate(() => sessionStorage.getItem('ms.token')), null);
    assert.ok(await room.evaluate(() => !document.querySelector('#self').srcObject));
    await capture(room, 'lobby');
    await room.evaluate(() => {
      // Supply independent camera and audio tracks to both tabs. No hardware access.
      Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
        value: async () => {
          const frame = document.createElement('canvas');
          frame.width = 640;
          frame.height = 360;
          const brush = frame.getContext('2d');
          const audio = new AudioContext();
          const sound = audio.createMediaStreamDestination();
          const silence = audio.createConstantSource();
          silence.offset.value = 0;
          silence.connect(sound);
          silence.start();
          await audio.resume();
          const stream = frame.captureStream(10);
          stream.addTrack(sound.stream.getAudioTracks()[0]);
          const timer = setInterval(() => {
            if (!stream.active) {
              clearInterval(timer);
              void audio.close();
              return;
            }
            brush.fillStyle = '#1c675f';
            brush.fillRect(0, 0, 640, 360);
            brush.fillStyle = '#d1f5ef';
            brush.fillRect(Math.floor(Date.now() / 8) % 580, 150, 60, 60);
          }, 100);
          return stream;
        },
      });
      const canvas = document.createElement('canvas');
      canvas.width = 480;
      canvas.height = 270;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = 'teal';
      ctx.fillRect(0, 0, 480, 270);
      Object.defineProperty(navigator.mediaDevices, 'getDisplayMedia', {
        value: async () => canvas.captureStream(1),
      });
    });
    await tap(room, 'callJoin');
    return room;
  }
  function india(ms) {
    return new Date(ms + 330 * 60000).toISOString();
  }
  function range(at) {
    return (
      india(at).slice(8, 10) +
      '/' +
      india(at).slice(5, 7) +
      ' · ' +
      india(at).slice(11, 16) +
      '–' +
      india(at + 15 * 60000).slice(11, 16) +
      ' IST'
    );
  }
  try {
    const d = await login('doctorView', doctor);
    await tap(d, 'visitTitle');
    const now = Date.now();
    const near = Math.floor(now / 60000) * 60000 + 4 * 60000;
    const later = near + 45 * 60000;
    const follow = near + 86400000;
    for (const when of [near, later, follow]) {
      await tap(d, 'visitPublish');
      const target = india(when).slice(0, 10).split('-').reverse().join('/') + ' · IST';
      if (!(await label(d, target).count())) await tap(d, 'visitNext');
      await label(d, target).waitFor();
      await fill(d, t.visitTime, india(when).slice(11, 16));
      await tap(d, 'visitOffer');
      await label(d, range(when)).waitFor();
    }
    const e = await login('elder', elder);
    await tap(e, 'visitTitle');
    await tap(e, 'visitFind');
    const first = e.getByRole('button', { name: range(later), exact: true }).last();
    await first.waitFor();
    await capture(e, 'slots');
    await first.click();
    await label(e, t.visitConsent).waitFor();
    await capture(e, 'booking');
    await tap(e, 'back');
    await first.click();
    await tap(e, 'visitBook');
    await label(e, t.visitMove).waitFor();
    await tap(e, 'visitMove');
    await label(e, range(near)).click();
    await tap(e, 'visitMove');
    await label(e, t.visitJoin).waitFor();
    await capture(e, 'calendar');
    await tap(e, 'done');
    await label(e, t.visitSoon).waitFor();
    await label(e, t.visitSoon).scrollIntoViewIfNeeded();
    await capture(e, 'reminder');
    await tap(e, 'visitTitle');
    await d.bringToFront();
    await tap(d, 'refresh');
    await label(d, 'Sample Elder').waitFor();
    const dr = await openRoom(d);
    await label(dr, t.callWaiting).waitFor();
    const er = await openRoom(e);
    for (const room of [dr, er]) {
      await label(room, pin ? t.callRelayLive : t.callLive).waitFor();
      await room.waitForFunction(() => {
        const remote = document.querySelector('#remote');
        return (
          remote.videoWidth > 0 &&
          remote.currentTime > 0 &&
          remote.srcObject.getAudioTracks()[0]?.readyState === 'live'
        );
      });
      if (pin) {
        assert.ok(
          await room.evaluate(async () => {
            const stats = await pc.getStats();
            const transport = [...stats.values()].find(
              (s) => s.type === 'transport' && s.selectedCandidatePairId,
            );
            const pair = stats.get(transport.selectedCandidatePairId);
            return (
              stats.get(pair.localCandidateId).candidateType === 'relay' &&
              stats.get(pair.remoteCandidateId).candidateType === 'relay' &&
              pair.bytesReceived > 0 &&
              pair.bytesSent > 0
            );
          }),
        );
      }
    }
    if (pin) await capture(er, 'relay');
    await tap(er, 'callMute');
    await tap(er, 'callHide');
    assert.ok(
      await er.evaluate(() =>
        document
          .querySelector('#self')
          .srcObject.getTracks()
          .every((x) => !x.enabled),
      ),
    );
    await tap(er, 'callUnmute');
    await tap(er, 'callShow');
    await tap(er, 'callShare');
    await label(er, t.callStop).waitFor();
    await tap(er, 'callStop');
    await label(er, t.callShare).waitFor();
    const notes = pin || language === 'en-IN';
    if (notes) await tap(er, 'callLeave');
    else {
      await e.bringToFront();
      await tap(e, 'visitCancel');
      await tap(e, 'visitRemove');
      await label(e, t.visitCancelled).waitFor();
    }
    for (const room of [dr, er]) {
      await label(room, t.callEnded).waitFor();
      assert.ok(
        await room.evaluate(
          () =>
            !document.querySelector('#self').srcObject && !document.querySelector('#remote').srcObject,
        ),
      );
    }
    if (notes) {
      await d.bringToFront();
      await tap(d, 'visitNotes');
      await tap(d, 'visitWrite');
      const discussion = 'We reviewed the sample reading log and questions about the next visit.';
      const plan = 'Bring the updated log to the next appointment.';
      await fill(d, t.visitDiscussion, discussion);
      await fill(d, t.visitSteps, plan);
      await fill(d, t.rxDays, '1');
      await tap(d, 'rxAdd');
      for (const [field, value] of Object.entries({
        medName: 'Sample medicine A',
        rxStrength: 'Sample strength A',
        dosage: 'Sample dose A',
        rxRoute: 'Sample route',
        frequency: 'Sample frequency',
        rxDuration: 'Sample course',
        rxDirections: 'Fictional entry for software testing only.',
      }))
        await fill(d, t[field], value);
      await capture(d, 'form');
      await tap(d, 'save');
      await tap(d, 'visitPreviewNote');
      await label(d, plan).waitFor();
      await capture(d, 'preview');
      await tap(d, 'back');
      await tap(d, 'visitPreviewNote');
      assert.ok(await d.getByRole('button', { name: t.visitPublishNote, exact: true }).isDisabled());
      await tap(d, 'rxCheck');
      await label(d, t.rxChecked).waitFor();
      await capture(d, 'rx');
      await tap(d, 'visitPublishNote');
      await label(d, discussion).waitFor();
      await label(d, t.visitWrite).waitFor({ state: 'hidden' });
      await e.bringToFront();
      await tap(e, 'visitNotes');
      await label(e, discussion).waitFor();
      await label(e, plan).waitFor();
      await label(e, 'Sample dose A').waitFor();
      await capture(e, 'received');
      await tap(e, 'courseHistory');
      await label(e, t.courseAdd).waitFor();
      await fill(e, t.courseSearch, 'no match');
      await label(e, t.courseEmpty).waitFor();
      await fill(e, t.courseSearch, 'doctor');
      await label(e, t.courseAdd).waitFor();
      await capture(e, 'prescriptions');
      await tap(e, 'courseAdd');
      await tap(e, 'chooseFood');
      await tap(e, 'ANYTIME');
      await fill(e, t.courseDays, '3');
      await tap(e, 'daily');
      await fill(e, t.times + ' 1', '11:45');
      await tap(e, 'scheduleReview');
      await label(e, t.courseConsent).waitFor();
      await tap(e, 'back');
      const fetchSchedule = async () =>
        (await post('sync/batch', { include_courses: true }, token)).server_updates.medications;
      assert.equal((await fetchSchedule()).length, 0);
      await tap(e, 'scheduleReview');
      await label(e, t.courseConsent).waitFor();
      await capture(e, 'approval');
      await tap(e, 'courseApprove');
      await label(e, t.courseAdded).waitFor();
      await capture(e, 'imported');
      const [course] = await fetchSchedule();
      assert.equal(course.name, 'Sample medicine A');
      assert.ok(course.through_date);
      await tap(e, 'done');
      await tap(e, 'renewTracker');
      await label(e, t.renewActive).waitFor();
      await capture(e, 'tracker');
      await tap(e, 'renewAsk');
      await fill(e, t.renewAskDays, '5');
      await capture(e, 'request');
      await tap(e, 'renewSend');
      await label(e, t.renewWithdraw).waitFor();
      await d.bringToFront();
      await tap(d, 'renewInbox');
      await tap(d, 'renewReview');
      await fill(d, t.renewDays, '6');
      assert.ok(await d.getByRole('button', { name: t.renewCheck, exact: true }).last().isDisabled());
      await fill(d, t.renewDays, '4');
      await capture(d, 'renew-review');
      await tap(d, 'renewCheck');
      await label(d, t.renewNoChange).waitFor();
      await capture(d, 'decision');
      await tap(d, 'renewApprove');
      await label(d, t.renewNone).waitFor();
      await tap(d, 'done');
      assert.equal((await fetchSchedule())[0].through_date, course.through_date);
      await e.bringToFront();
      await tap(e, 'refresh');
      await tap(e, 'renewCheck');
      await label(e, t.renewReminderConsent).waitFor();
      await capture(e, 'extension');
      await tap(e, 'renewApply');
      await label(e, t.renewApplied).waitFor();
      await label(e, t.renewAsk).waitFor();
      const [extended] = await fetchSchedule();
      assert.equal(extended.id, course.id);
      assert.equal(Date.parse(extended.through_date) - Date.parse(course.through_date), 4 * 86400000);
      await capture(e, 'extended');
      await tap(e, 'done');
      await tap(e, 'back');
      await tap(e, 'done');
      await label(e, t.courseDue).waitFor();
      await label(e, t.courseDue).scrollIntoViewIfNeeded();
      await capture(e, 'due');
      await tap(e, 'visitNotes');
      await label(e, discussion).waitFor();
      async function download(page, doctor) {
        await tap(page, 'downloadPdf');
        await label(page, t.rxSaveHint).waitFor();
        const ready = page.waitForEvent('download');
        await tap(page, 'save');
        const file = await ready;
        assert.equal(file.suggestedFilename(), 'BayMax-consultation.pdf');
        assert.equal(await file.failure(), null);
        const bytes = require('node:fs').readFileSync(await file.path());
        assert.equal(bytes.subarray(0, 4).toString(), '%PDF');
        if (language === 'en-IN' && process.env.MS_SCREENSHOTS && !doctor) {
          await file.saveAs('tmp/s24-browser-sample.pdf');
        }
        await label(page, discussion).waitFor();
      }
      await download(e, false);
      assert.equal(await label(d, t.downloadPdf).count(), 0);
      await tap(e, 'rxAllow');
      await label(e, t.rxAllowHint).waitFor();
      await capture(e, 'grant');
      await tap(e, 'approveShare');
      await label(e, t.rxStop).waitFor();
      await d.bringToFront();
      await tap(d, 'refresh');
      await download(d, true);
      await e.bringToFront();
      await tap(e, 'rxStop');
      await tap(e, 'stopPdf');
      await label(e, t.rxAllow).waitFor();
      await tap(e, 'rxBook');
      await label(e, range(follow)).waitFor();
      await capture(e, 'follow');
      await label(e, range(follow)).click();
      await tap(e, 'rxBook');
      await label(e, t.visitMove).waitFor();
      await label(e, range(follow)).waitFor();
      await tap(e, 'visitNotes');
      await label(e, discussion).waitFor();
      assert.equal(await label(e, t.rxBook).count(), 0);
      assert.equal(await label(e, t.courseDue).count(), 0);
      await tap(e, 'visitRemoveNote');
      await tap(e, 'visitErase');
      await label(e, t.visitNoNotes).waitFor();
      await tap(e, 'courseHistory');
      await label(e, t.courseEmpty).waitFor();
      assert.equal((await fetchSchedule()).length, 1);
      await d.bringToFront();
      await tap(d, 'refresh');
      await label(d, t.visitNoNotes).waitFor();
    }
    assert.deepEqual(errors, []);
    console.log(
      language,
      'booking, reminder, WebRTC media, controls, teardown',
      pin ? 'TURN both ways' : 'direct',
      notes
        ? 'course tracker, renewal, doctor review, elder acceptance, follow-up, PDF and erasure passed'
        : 'and cancellation passed',
    );
  } catch (error) {
    for (const [i, p] of pages.flatMap((p) => p.context().pages()).entries()) {
      await p.screenshot({ path: 'tmp/s24-error-' + i + '.png' });
    }
    throw error;
  } finally {
    for (const page of pages) await page.context().close();
  }
}
async function run() {
  const browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: [
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      ...(pin ? ['--ignore-certificate-errors-spki-list=' + pin] : []),
    ],
  });
  try {
    for (const [lang, name] of Object.entries(languages)) await exercise(browser, lang, name);
  } finally {
    await browser.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
