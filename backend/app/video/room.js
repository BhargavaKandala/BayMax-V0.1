// Single-use fragment, never a BayMax login token. Do not cache or log call data.
const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.hash.slice(1));
let ticket = params.get('ticket');
const lang = params.get('lang') || 'en-IN';
params.delete('ticket');
history.replaceState(null, '', location.pathname);
let t,
  pc,
  local,
  display,
  session,
  role,
  until,
  timer,
  pollTimer,
  ended = false;
const label = (id, value) => {
  ($(id).querySelector('span') || $(id)).textContent = value;
};
const statusText = (value) => {
  $('status').textContent = value;
};

async function send(path, token, body) {
  const response = await fetch(path, {
    method: 'POST',
    credentials: 'omit',
    cache: 'no-store',
    signal: AbortSignal.timeout(8000),
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(String(response.status));
  return response.json();
}

const stop = (stream) => stream?.getTracks().forEach((track) => track.stop());
function finish(message) {
  if (ended) return;
  ended = true;
  clearInterval(timer);
  clearTimeout(pollTimer);
  stop(display);
  stop(local);
  pc?.close();
  $('self').srcObject = null;
  $('remote').srcObject = null;
  if (session)
    void fetch('signal', {
      method: 'POST',
      credentials: 'omit',
      keepalive: true,
      headers: { Authorization: 'Bearer ' + session, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'leave' }),
    }).catch(() => {});
  ticket = session = null;
  $('stage').hidden = $('controls').hidden = $('join').hidden = true;
  $('intro').hidden = $('close').hidden = false;
  $('timer').textContent = '';
  $('title').textContent = t.callEnded;
  $('hint').textContent = message;
  label('close', t.callClose);
}
window.addEventListener('pagehide', () => {
  if (t) finish(t.callReturn);
});
$('close').onclick = () => window.close();
$('end').onclick = () => finish(t.callReturn);
function toggle(id, track, on, off) {
  track.enabled = !track.enabled;
  label(id, track.enabled ? off : on);
  $(id).setAttribute('aria-pressed', String(!track.enabled));
}

function controls() {
  const mic = local.getAudioTracks()[0],
    camera = local.getVideoTracks()[0];
  label('mic', t.callMute);
  label('camera', t.callHide);
  label('share', t.callShare);
  label('end', t.callLeave);
  label('me', t.callMe);
  $('mic').onclick = () => toggle('mic', mic, t.callUnmute, t.callMute);
  $('camera').onclick = () => toggle('camera', camera, t.callShow, t.callHide);
  const sender = pc.getSenders().find((s) => s.track === camera);
  async function restore() {
    stop(display);
    display = null;
    if (ended) return;
    try {
      await sender.replaceTrack(camera);
    } catch {
      finish(t.callLost);
      return;
    }
    $('self').srcObject = local;
    $('self').classList.remove('display');
    $('camera').disabled = false;
    label('share', t.callShare);
  }
  $('share').onclick = async () => {
    if (display) {
      await restore();
      return;
    }
    $('share').disabled = true;
    try {
      display = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      if (ended) {
        stop(display);
        return;
      }
      const track = display.getVideoTracks()[0];
      track.onended = restore;
      await sender.replaceTrack(track);
      $('self').srcObject = display;
      $('self').classList.add('display');
      $('camera').disabled = true;
      label('share', t.callStop);
    } catch {
      await restore();
    } finally {
      $('share').disabled = false;
    }
  };
  label('sound', t.callSound);
  $('sound').onclick = async () => {
    await $('remote').play();
    $('sound').hidden = true;
  };
}

async function describe(offer) {
  await pc.setLocalDescription(offer ? await pc.createOffer() : await pc.createAnswer());
  // Send a complete SDP, including local and optional relay candidates.
  if (pc.iceGatheringState !== 'complete')
    await new Promise((resolve) => {
      const timeout = setTimeout(resolve, 10000);
      pc.onicegatheringstatechange = () => {
        if (pc.iceGatheringState === 'complete') {
          clearTimeout(timeout);
          resolve();
        }
      };
    });
  if (ended) return;
  if (
    pc.getConfiguration().iceTransportPolicy === 'relay' &&
    !/ typ relay\b/.test(pc.localDescription.sdp)
  ) {
    finish(t.callRelayFailed);
    return;
  }
  await send('signal', session, { action: pc.localDescription.type, sdp: pc.localDescription.sdp });
}
async function poll() {
  if (ended) return;
  try {
    const state = await send('signal', session, { action: 'poll' });
    if (ended) return;
    if (state.peer && !pc.localDescription) {
      statusText(t.callConnecting);
      if (role === 'doctor') await describe(true);
      else if (state.sdp) {
        await pc.setRemoteDescription({ type: 'offer', sdp: state.sdp });
        await describe(false);
      }
    } else if (role === 'doctor' && state.sdp && !pc.remoteDescription) {
      await pc.setRemoteDescription({ type: 'answer', sdp: state.sdp });
    }
    if (!ended) pollTimer = setTimeout(poll, pc.connectionState === 'connected' ? 2200 : 900);
  } catch (e) {
    finish(e.message === '401' || e.message === '404' ? t.callReturn : t.callLost);
  }
}

async function join() {
  $('join').disabled = true;
  try {
    local = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
      audio: { echoCancellation: true },
    });
    if (ended) {
      stop(local);
      return;
    }
    const info = await send('connect', ticket, {});
    ticket = null;
    session = info.session;
    if (ended) {
      stop(local);
      return;
    }
    role = info.role;
    until = Date.now() + (Date.parse(info.until) - Date.parse(info.now));
    $('intro').hidden = true;
    $('controls').hidden = $('stage').hidden = false;
    $('self').srcObject = local;
    statusText(t.callWaiting);
    pc = new RTCPeerConnection({
      iceServers: info.ice,
      iceTransportPolicy: info.ice.length ? 'relay' : 'all',
    });
    pc.ontrack = (event) => {
      if (ended || $('remote').srcObject === event.streams[0]) return;
      $('remote').srcObject = event.streams[0];
      $('remote')
        .play()
        .then(() => {
          $('sound').hidden = true;
        })
        .catch(() => {
          if (!ended && $('remote').paused) $('sound').hidden = false;
        });
    };
    let confirmed = false;
    pc.onconnectionstatechange = () => {
      if (ended) return;
      const live = pc.connectionState === 'connected';
      if (pc.connectionState === 'failed') {
        finish(t.callLost);
        return;
      }
      $('status').classList.toggle('live', live);
      statusText(live ? (info.ice.length ? t.callRelayLive : t.callLive) : t.callConnecting);
      if (live && !confirmed) {
        confirmed = true;
        void send('signal', session, { action: 'connected' }).catch(() => finish(t.callLost));
      }
      $('share').hidden = !live || !navigator.mediaDevices.getDisplayMedia;
    };
    for (const track of local.getTracks()) pc.addTrack(track, local);
    controls();
    const tick = () => {
      const seconds = Math.ceil((until - Date.now()) / 1000);
      if (seconds <= 0) {
        finish(t.callReturn);
        return;
      }
      $('timer').textContent =
        t.callLeft + ' · ' + Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
    };
    timer = setInterval(tick, 1000);
    tick();
    void poll();
  } catch (e) {
    if (!local) {
      $('hint').textContent = t.callPermission;
      $('join').disabled = false;
    } else finish(t.callLost);
  }
}

async function init() {
  const response = await fetch('messages?lang=' + encodeURIComponent(lang), { cache: 'no-store' });
  if (!response.ok) throw Error();
  t = await response.json();
  document.documentElement.lang = lang;
  document.title = 'BayMax · ' + t.callTitle;
  $('title').textContent = t.callTitle;
  $('hint').textContent = t.callConsent;
  if (
    !ticket ||
    !isSecureContext ||
    !navigator.mediaDevices?.getUserMedia ||
    !window.RTCPeerConnection
  ) {
    finish(t.callLost);
    return;
  }
  label('join', t.callJoin);
  $('join').hidden = false;
  $('join').onclick = join;
}
init().catch(() => {
  $('hint').textContent = 'Return to BayMax and reopen your appointment.';
});
