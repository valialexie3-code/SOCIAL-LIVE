
'use strict';

const $ = selector => document.querySelector(selector);

let token = localStorage.getItem('stll_token') || '';
let me = null;
let mode = 'login';
let socket = null;

let localStream = null;
let currentLive = null;

let viewerRoom = null;
let viewerHostSocket = null;
let guestStream = null;
let guestPeer = null;
let guestApproved = false;

const peers = new Map();
const viewerPeers = new Map();
const guestPeers = new Map();
const guestRequests = new Map();

const ICE_SERVERS = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' }
  ]
};

const authView = $('#authView');
const appView = $('#appView');

function api(url, options = {}) {
  return fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {})
    }
  }).then(async response => {
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'A apărut o eroare.');
    return data;
  });
}

function showError(message) {
  $('#authError').textContent = message || '';
}

function updateLivePoints(total) {
  const points = Math.max(0, Number(total) || 0);
  const a = $('#livePointsTotal');
  const b = $('#viewerLivePointsTotal');

  if (a) a.textContent = points.toLocaleString('ro-RO');
  if (b) b.textContent = points.toLocaleString('ro-RO');
}

function resetLivePoints() {
  updateLivePoints(0);
}

// AUTENTIFICARE

function setMode(newMode) {
  mode = newMode;

  document.querySelectorAll('.tab').forEach(button => {
    button.classList.toggle('active', button.dataset.tab === mode);
  });

  $('#authSubmit').innerHTML = mode === 'login'
    ? 'Intră în cont <span>→</span>'
    : 'Creează cont <span>→</span>';

  $('#emailLabel').classList.toggle('hidden', mode === 'login');
  $('#email').required = mode === 'register';

  $('#password').autocomplete = mode === 'login'
    ? 'current-password'
    : 'new-password';

  $('#forgotArea').classList.toggle('hidden', mode !== 'login');
  showError('');
}

document.querySelectorAll('.tab').forEach(button => {
  button.addEventListener('click', () => setMode(button.dataset.tab));
});

$('#authForm').addEventListener('submit', async event => {
  event.preventDefault();
  showError('');

  const username = $('#username').value.trim();
  const password = $('#password').value;
  const email = $('#email').value.trim().toLowerCase();

  try {
    const data = await api('/api/' + mode, {
      method: 'POST',
      body: JSON.stringify({ username, password, email })
    });

    saveSession(data);
    await enterApp();
  } catch (error) {
    showError(error.message);
  }
});

function saveSession(data) {
  token = data.token;
  me = data.user;
  localStorage.setItem('stll_token', token);
}

// RECUPERARE PAROLĂ

$('#forgotButton').addEventListener('click', () => {
  $('#authForms').classList.add('hidden');
  $('#forgotForm').classList.remove('hidden');
  $('#forgotMessage').textContent = '';
});

$('#backToLogin').addEventListener('click', () => {
  $('#forgotForm').classList.add('hidden');
  $('#authForms').classList.remove('hidden');
});

$('#forgotForm').addEventListener('submit', async event => {
  event.preventDefault();

  const email = $('#forgotEmail').value.trim().toLowerCase();
  const message = $('#forgotMessage');

  message.textContent = 'Se trimite...';

  try {
    const data = await api('/api/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email })
    });

    message.textContent = data.message || 'Verifică emailul.';
  } catch (error) {
    message.textContent = error.message;
  }
});

// SCHIMBARE PAROLĂ

const resetParams = new URLSearchParams(location.search);
const resetToken = resetParams.get('token');

if (location.pathname === '/reset-password' && resetToken) {
  $('#authForms').classList.add('hidden');
  $('#forgotForm').classList.add('hidden');
  $('#resetForm').classList.remove('hidden');
}

$('#resetForm').addEventListener('submit', async event => {
  event.preventDefault();

  const password = $('#newPassword').value;
  const message = $('#resetMessage');

  message.textContent = 'Se verifică linkul...';

  try {
    const data = await api('/api/reset-password', {
      method: 'POST',
      body: JSON.stringify({ token: resetToken, password })
    });

    message.textContent = data.message || 'Parola a fost schimbată.';
  } catch (error) {
    message.textContent = error.message;
  }
});

// AUTENTIFICARE GOOGLE

window.handleGoogleCredential = async response => {
  const message = $('#googleError');

  try {
    message.textContent = 'Se verifică autentificarea Google...';

    const data = await api('/api/auth/google', {
      method: 'POST',
      body: JSON.stringify({ credential: response.credential })
    });

    saveSession(data);
    await enterApp();
  } catch (error) {
    message.textContent = error.message;
  }
};

const googleConfigPromise = fetch('/api/config')
  .then(response => {
    if (!response.ok) throw new Error('Configurația Google nu este disponibilă.');
    return response.json();
  })
  .catch(() => ({ googleClientId: '' }));

async function initializeGoogle() {
  const meta = document.querySelector('meta[name="google-client-id"]');
  let clientId = meta?.content || '';

  if (!clientId || clientId === 'PUNE_AICI_GOOGLE_CLIENT_ID') {
    const config = await googleConfigPromise;
    clientId = config.googleClientId || '';
    if (meta && clientId) meta.content = clientId;
  }

  if (!clientId) {
    $('#googleError').textContent =
      'Autentificarea Google nu este configurată pe server. Adaugă GOOGLE_CLIENT_ID în variabilele aplicației.';
    return;
  }

  if (!window.google?.accounts?.id) {
    setTimeout(initializeGoogle, 500);
    return;
  }

  google.accounts.id.initialize({
    client_id: clientId,
    callback: window.handleGoogleCredential
  });

  $('#googleButton').innerHTML = '';

  google.accounts.id.renderButton($('#googleButton'), {
    theme: 'outline',
    size: 'large',
    shape: 'rectangular',
    text: 'continue_with',
    width: 300
  });
}

initializeGoogle();

// INTRARE ÎN APLICAȚIE

async function enterApp() {
  try {
    const data = await api('/api/me');
    me = data.user;

    authView.classList.add('hidden');
    appView.classList.remove('hidden');

    $('#userBadge').textContent = '@' + me.username;
    $('#userBadge').classList.remove('hidden');

    connectSocket();
  } catch (error) {
    token = '';
    me = null;
    localStorage.removeItem('stll_token');

    authView.classList.remove('hidden');
    appView.classList.add('hidden');
    $('#userBadge').classList.add('hidden');

    showError(error.message);
  }
}

// CONECTARE SOCKET

function connectSocket() {
  if (socket) socket.disconnect();

  socket = io({ auth: { token } });

  socket.on('connect', () => {
    socket.emit('live:list');
  });

  socket.on('connect_error', error => {
    console.error('Eroare conexiune:', error.message);
  });

  socket.on('live:list', renderLives);
  socket.on('live:changed', () => socket.emit('live:list'));

  socket.on('app:error', message => {
    alert(message);
  });

  socket.on('live:points', data => {
    if (data.roomId === currentLive || data.roomId === viewerRoom) {
      updateLivePoints(data.totalPoints);
    }
  });

  socket.on('chat:message', message => {
    if (message.roomId === currentLive) {
      appendMessage($('#messages'), message);
    }

    if (message.roomId === viewerRoom) {
      appendMessage($('#viewerMessages'), message);
    }
  });

  socket.on('live:gift', gift => {
    const message = {
      system: true,
      text: `🎁 @${gift.username} a trimis ${gift.label} (+${gift.points} puncte)`
    };

    if (gift.roomId === currentLive) {
      appendMessage($('#messages'), message);
    }

    if (gift.roomId === viewerRoom) {
      appendMessage($('#viewerMessages'), message);
    }
  });

  // LIVE PORNIT

  socket.on('live:started', data => {
    currentLive = data.id;

    resetLivePoints();

    $('#studio').classList.remove('hidden');
    $('#cameraMessage').classList.add('hidden');
    $('#cameraStatus').textContent = 'Camera este activă.';

    clearGuestInterface();
    createInvitePanel();
  });

  // SPECTATOR: PRIMEȘTE VIDEO DE LA GAZDĂ

  socket.on('rtc:viewer', async ({ viewerId }) => {
    if (!currentLive || !localStream) return;

    try {
      const pc = makePeer(viewerId, peers, false);

      localStream.getTracks().forEach(track => {
        pc.addTrack(track, localStream);
      });

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);

      socket.emit('rtc:offer', {
        to: viewerId,
        offer
      });
    } catch (error) {
      console.error('Eroare video gazdă:', error);
    }
  });

  socket.on('rtc:offer', async ({ from, offer }) => {
    if (!viewerRoom) return;

    try {
      const pc = makePeer(from, viewerPeers, true);

      await pc.setRemoteDescription(offer);
      await flushIce(pc);

      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);

      socket.emit('rtc:answer', {
        to: from,
        answer
      });
    } catch (error) {
      console.error('Eroare video spectator:', error);
    }
  });

  socket.on('rtc:answer', async ({ from, answer }) => {
    const pc = peers.get(from);
    if (!pc) return;

    try {
      await pc.setRemoteDescription(answer);
      await flushIce(pc);
    } catch (error) {
      console.error(error);
    }
  });

  socket.on('rtc:ice', async ({ from, candidate }) => {
    const pc = peers.get(from) || viewerPeers.get(from);
    if (pc && candidate) await addIce(pc, candidate);
  });

  socket.on('live:joined', data => {
    $('#viewerTitle').textContent = 'LIVE cu ' + data.host;
    $('#viewer').classList.remove('hidden');

    viewerHostSocket = data.hostSocket;
    updateLivePoints(data.totalPoints || 0);
  });

  socket.on('live:ended', () => {
    if (viewerRoom) leaveViewer(false);
    if (currentLive) stopLocalUI(false);

    resetLivePoints();
    alert('Transmisia LIVE s-a încheiat.');
  });

  // CERERI NORMALE DE INTRARE ÎN LIVE

  socket.on('live:join-request', request => {
    if (currentLive) showGuestRequest(request);
  });

  socket.on('live:join-response', data => {
    if (!data.accepted) {
      $('#requestJoinLive').disabled = false;
      $('#requestJoinLive').textContent = '📹 Cere să intri în LIVE';

      alert(data.message || 'Gazda a refuzat cererea.');
      return;
    }

    guestApproved = true;

    if (data.roomId) viewerRoom = data.roomId;

    $('#viewer').classList.remove('hidden');
    $('#requestJoinLive').textContent = 'Cerere acceptată. Se pornește camera…';

    startGuestCamera(data.hostSocket);
  });

  // INVITAȚIE DIRECTĂ PRIMITĂ DE LA GAZDĂ

  socket.on('live:guest-invitation', data => {
    if (!data || !data.invitationId || !data.roomId) return;

    const accepted = confirm(
      '@' + data.host + ' te invită să intri în LIVE.\n\n' +
      'Dorești să pornești camera și microfonul?'
    );

    if (accepted) {
      viewerRoom = data.roomId;
      viewerHostSocket = data.hostSocket;
      guestApproved = true;

      $('#viewer').classList.remove('hidden');
      $('#viewerTitle').textContent = 'LIVE cu ' + data.host;
      $('#viewerMessage').classList.remove('hidden');
      $('#viewerMessage').textContent = 'Se conectează la LIVE...';

      socket.emit('live:invitation-response', {
        roomId: data.roomId,
        invitationId: data.invitationId,
        accepted: true
      });
    } else {
      socket.emit('live:invitation-response', {
        roomId: data.roomId,
        invitationId: data.invitationId,
        accepted: false
      });
    }
  });

  socket.on('live:invitation-expired', data => {
    alert(data.message || 'Invitația a expirat.');
  });

  socket.on('live:invitation-declined', data => {
    alert('@' + data.username + ' a refuzat invitația.');
  });

  socket.on('live:invitation-accepted', data => {
    console.log('Invitat acceptat:', data.username);
  });

  socket.on('live:invitation-response-result', data => {
    if (!data.accepted) {
      alert(data.message || 'Invitația nu a putut fi acceptată.');
    }
  });

  socket.on('live:invite-result', data => {
    alert(data.message || 'Rezultatul invitației.');
  });

  // LISTA INVITAȚILOR VIDEO

  socket.on('live:guest-added', data => {
    addGuestPlaceholder(data.guestId, data.username);
  });

  socket.on('live:guest-removed', data => {
    if (data.guestId === socket.id) {
      stopGuestCamera();
      alert(data.message || 'Gazda te-a eliminat din LIVE.');
      return;
    }

    removeGuestVideo(data.guestId);
  });

  socket.on('live:guest-left', data => {
    removeGuestVideo(data.guestId);
  });

  socket.on('live:guest-count', data => {
    const counter = $('#guestCount');
    if (counter) counter.textContent = data.count + ' / 5 invitați';
  });

  // VIDEO INVITAT: OFERTA AJUNGE LA GAZDĂ

  socket.on('guest:rtc-offer', async ({ from, offer, username }) => {
    if (!currentLive || !localStream) return;

    try {
      closeGuestPeer(from);

      const pc = makePeer(from, guestPeers, false);

      pc.ontrack = event => {
        const stream = event.streams[0] || new MediaStream([event.track]);
        showGuestVideo(from, username || 'Invitat', stream);
      };

      localStream.getTracks().forEach(track => {
        pc.addTrack(track, localStream);
      });

      await pc.setRemoteDescription(offer);
      await flushIce(pc);

      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);

      socket.emit('guest:rtc-answer', {
        to: from,
        roomId: currentLive,
        answer
      });
    } catch (error) {
      console.error('Eroare conectare invitat:', error);
    }
  });

  socket.on('guest:rtc-answer', async ({ from, answer }) => {
    if (!guestPeer || from !== viewerHostSocket) return;

    try {
      await guestPeer.setRemoteDescription(answer);
      await flushIce(guestPeer);
    } catch (error) {
      console.error('Eroare răspuns gazdă:', error);
    }
  });

  socket.on('guest:rtc-ice', async ({ from, candidate }) => {
    if (!candidate) return;

    const pc = guestPeers.get(from) ||
      (from === viewerHostSocket ? guestPeer : null);

    if (pc) await addIce(pc, candidate);
  });

  // DUELURI LIVE

  socket.on('battle:invitation', data => {
    const accept = confirm(
      '@' + data.inviter + ' te invită la un duel LIVE. Accepți?'
    );

    if (accept) {
      socket.emit('battle:accept', { battleId: data.battleId });
    }
  });

  socket.on('battle:invited', data => {
    alert('Invitația la duel a fost trimisă către ' + data.target);
  });

  socket.on('battle:started', data => {
    alert('Duelul a început: ' + data.redHost + ' contra ' + data.blueHost);
  });

  socket.on('battle:score', data => {
    console.log('Scor duel:', data.redScore, data.blueScore);
  });

  socket.on('battle:ended', data => {
    alert(
      'Duel încheiat! Câștigător: ' + data.winner +
      '\nScor: ' + data.redScore + ' - ' + data.blueScore
    );
  });
}

// CONEXIUNI WEBRTC

function makePeer(id, map, isViewer) {
  if (map.has(id)) {
    map.get(id).close();
    map.delete(id);
  }

  const pc = new RTCPeerConnection(ICE_SERVERS);
  pc.pendingIce = [];
  map.set(id, pc);

  pc.onicecandidate = event => {
    if (!event.candidate || !socket) return;

    if (map === guestPeers) {
      socket.emit('guest:host-ice', {
        roomId: currentLive,
        to: id,
        candidate: event.candidate
      });
    } else {
      socket.emit('rtc:ice', {
        to: id,
        candidate: event.candidate
      });
    }
  };

  pc.ontrack = event => {
    if (isViewer) {
      const video = $('#remoteVideo');

      video.srcObject = event.streams[0] || new MediaStream([event.track]);
      video.play().catch(() => {});

      $('#viewerMessage').classList.add('hidden');
    }
  };

  pc.onconnectionstatechange = () => {
    if (['failed', 'closed', 'disconnected'].includes(pc.connectionState)) {
      pc.close();
      map.delete(id);
    }
  };

  return pc;
}

async function addIce(pc, candidate) {
  try {
    if (pc.remoteDescription) {
      await pc.addIceCandidate(candidate);
    } else {
      pc.pendingIce = pc.pendingIce || [];
      pc.pendingIce.push(candidate);
    }
  } catch (error) {
    console.warn('ICE:', error);
  }
}

async function flushIce(pc) {
  if (!pc.pendingIce) return;

  for (const candidate of pc.pendingIce) {
    try {
      await pc.addIceCandidate(candidate);
    } catch (error) {
      console.warn(error);
    }
  }

  pc.pendingIce = [];
}

// LISTA UTILIZATORILOR ȘI INVITAȚII DIRECTE

function createInvitePanel() {
  let panel = $('#invitePanel');

  if (!panel) {
    panel = document.createElement('div');
    panel.id = 'invitePanel';
    panel.className = 'panel';
    panel.style.marginTop = '16px';

    panel.innerHTML = `
      <h3>👥 Invită persoane în LIVE</h3>
      <p class="muted">Poți invita până la 5 persoane. Camera ta rămâne pornită.</p>
      <p id="guestCount">0 / 5 invitați</p>
      <div id="inviteUsersList">Se încarcă utilizatorii...</div>
    `;

    const studio = $('#studio');
    studio.appendChild(panel);
  }

  loadUsersForInvite();
}

async function loadUsersForInvite() {
  const container = $('#inviteUsersList');
  if (!container) return;

  container.textContent = 'Se încarcă utilizatorii...';

  try {
    const data = await api('/api/users');
    const users = (data.users || []).filter(user =>
      me && String(user.id) !== String(me.id)
    );

    container.innerHTML = '';

    if (!users.length) {
      container.textContent = 'Nu există alți utilizatori înregistrați.';
      return;
    }

    users.forEach(user => {
      const row = document.createElement('div');
      row.className = 'invite-user-row';
      row.style.display = 'flex';
      row.style.alignItems = 'center';
      row.style.justifyContent = 'space-between';
      row.style.gap = '10px';
      row.style.padding = '9px 0';
      row.style.borderBottom = '1px solid rgba(255,255,255,.12)';

      const name = document.createElement('span');
      name.textContent = '@' + user.username;

      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'primary';
      button.textContent = 'Invită';

      button.addEventListener('click', () => {
        if (!currentLive || !socket || !socket.connected) {
          alert('Pornește mai întâi transmisia LIVE.');
          return;
        }

        button.disabled = true;
        button.textContent = 'Se trimite...';

        socket.emit('live:invite-user', {
          roomId: currentLive,
          userId: user.id
        });

        setTimeout(() => {
          if (button.isConnected) {
            button.disabled = false;
            button.textContent = 'Invită';
          }
        }, 5000);
      });

      row.append(name, button);
      container.append(row);
    });
  } catch (error) {
    container.textContent = error.message;
  }
}

// CERERI DE INTRARE ÎN LIVE

function showGuestRequest(request) {
  const container = $('#guestRequests');
  if (!container) return;

  guestRequests.set(request.requestId, request);

  const card = document.createElement('div');
  card.className = 'guest-request-card';
  card.dataset.requestId = request.requestId;

  const name = document.createElement('strong');
  name.textContent = '@' + request.username + ' cere să intre în LIVE';

  const accept = document.createElement('button');
  accept.type = 'button';
  accept.textContent = 'Acceptă';
  accept.className = 'primary';
  accept.onclick = () => answerGuestRequest(request.requestId, true);

  const reject = document.createElement('button');
  reject.type = 'button';
  reject.textContent = 'Refuză';
  reject.className = 'danger';
  reject.onclick = () => answerGuestRequest(request.requestId, false);

  card.append(name, accept, reject);
  container.append(card);
}

function answerGuestRequest(requestId, accepted) {
  if (!socket || !currentLive) return;

  socket.emit('live:join-response', {
    roomId: currentLive,
    requestId,
    accepted
  });

  const card = document.querySelector(
    `[data-request-id="${CSS.escape(requestId)}"]`
  );

  if (card) card.remove();
  guestRequests.delete(requestId);
}

// AFIȘARE INVITAȚI

function addGuestPlaceholder(guestId, username) {
  const container = $('#guestVideos');
  if (!container) return;

  if (document.querySelector(`[data-guest-id="${CSS.escape(guestId)}"]`)) {
    return;
  }

  const card = document.createElement('div');
  card.className = 'guest-video-card';
  card.dataset.guestId = guestId;

  const title = document.createElement('strong');
  title.textContent = '@' + username;

  const status = document.createElement('p');
  status.textContent = 'Se conectează...';

  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'danger';
  remove.textContent = 'Elimină invitatul';

  remove.onclick = () => {
    if (confirm('Sigur vrei să elimini acest invitat?')) {
      socket.emit('live:remove-guest', {
        roomId: currentLive,
        guestId
      });
    }
  };

  card.append(title, status, remove);
  container.append(card);
}

function showGuestVideo(guestId, username, stream) {
  addGuestPlaceholder(guestId, username);

  const card = document.querySelector(
    `[data-guest-id="${CSS.escape(guestId)}"]`
  );

  if (!card) return;

  let video = card.querySelector('video');

  if (!video) {
    video = document.createElement('video');
    video.autoplay = true;
    video.playsInline = true;
    video.controls = true;
    card.insertBefore(video, card.querySelector('p'));
  }

  video.srcObject = stream;
  video.play().catch(() => {});

  const status = card.querySelector('p');
  if (status) status.textContent = 'Invitat conectat.';
}

function removeGuestVideo(guestId) {
  const card = document.querySelector(
    `[data-guest-id="${CSS.escape(guestId)}"]`
  );

  if (card) card.remove();

  closeGuestPeer(guestId);
}

function closeGuestPeer(guestId) {
  const pc = guestPeers.get(guestId);

  if (pc) {
    pc.close();
    guestPeers.delete(guestId);
  }
}

function clearGuestInterface() {
  guestRequests.clear();

  guestPeers.forEach(pc => pc.close());
  guestPeers.clear();

  if ($('#guestRequests')) $('#guestRequests').innerHTML = '';
  if ($('#guestVideos')) $('#guestVideos').innerHTML = '';
}

// PORNIRE CAMERĂ INVITAT

async function startGuestCamera(hostSocketId) {
  if (!viewerRoom || !socket || !hostSocketId) return;

  try {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Camera necesită HTTPS.');
    }

    if (guestStream) {
      guestStream.getTracks().forEach(track => track.stop());
    }

    guestStream = await navigator.mediaDevices.getUserMedia({
      video: true,
      audio: true
    });

    viewerHostSocket = hostSocketId;

    if (guestPeer) guestPeer.close();

    guestPeer = new RTCPeerConnection(ICE_SERVERS);
    guestPeer.pendingIce = [];

    guestPeer.onicecandidate = event => {
      if (event.candidate) {
        socket.emit('guest:rtc-ice', {
          roomId: viewerRoom,
          to: hostSocketId,
          candidate: event.candidate
        });
      }
    };

    guestPeer.ontrack = event => {
      const video = $('#remoteVideo');

      video.srcObject = event.streams[0] || new MediaStream([event.track]);
      video.play().catch(() => {});

      $('#viewerMessage').classList.add('hidden');
    };

    guestStream.getTracks().forEach(track => {
      guestPeer.addTrack(track, guestStream);
    });

    const offer = await guestPeer.createOffer();
    await guestPeer.setLocalDescription(offer);

    socket.emit('guest:rtc-offer', {
      roomId: viewerRoom,
      to: hostSocketId,
      offer
    });

    $('#requestJoinLive').textContent = 'Ești invitat în LIVE';
    $('#viewerMessage').textContent = 'Camera ta este conectată. Se primește imaginea gazdei...';
  } catch (error) {
    alert('Nu s-a putut porni camera și microfonul: ' + error.message);
    stopGuestCamera();
  }
}

function stopGuestCamera() {
  if (guestStream) {
    guestStream.getTracks().forEach(track => track.stop());
  }

  guestStream = null;

  if (guestPeer) {
    guestPeer.close();
    guestPeer = null;
  }

  guestApproved = false;

  if ($('#requestJoinLive')) {
    $('#requestJoinLive').disabled = false;
    $('#requestJoinLive').textContent = '📹 Cere să intri în LIVE';
  }
}

// LISTA LIVE - POȚI URMĂRI ȘI CÂND EȘTI GAZDĂ

function renderLives(lives) {
  const element = $('#liveList');
  if (!element) return;

  // Actualizează lista de transmisiuni disponibile pentru duel.
  const battleTarget = $('#battleTarget');

  if (battleTarget) {
    const previousValue = battleTarget.value;

    battleTarget.innerHTML =
      '<option value="">Alege un LIVE pentru duel</option>';

    (lives || [])
      .filter(live => live.id !== currentLive)
      .forEach(live => {
        const option = document.createElement('option');
        option.value = live.id;
        option.textContent =
          live.host + ' — ' + live.viewers + ' spectatori';

        battleTarget.append(option);
      });

    if ([...battleTarget.options].some(option =>
      option.value === previousValue
    )) {
      battleTarget.value = previousValue;
    }
  }

  element.innerHTML = '';

  if (!lives || lives.length === 0) {
    element.innerHTML =
      '<div class="empty">Nu este nimeni LIVE acum. Fii primul!</div>';
    return;
  }

  lives.forEach(live => {
    const item = document.createElement('div');
    item.className = 'live-item';

    const info = document.createElement('div');

    const host = document.createElement('b');
    host.textContent = '● ' + live.host;

    const viewers = document.createElement('small');
    viewers.textContent = live.viewers + ' spectatori';

    info.append(host, viewers);

    const actions = document.createElement('div');
    actions.style.display = 'flex';
    actions.style.gap = '8px';
    actions.style.flexWrap = 'wrap';

    if (currentLive && live.id === currentLive) {
      const ownButton = document.createElement('button');
      ownButton.textContent = 'LIVE-ul tău';
      ownButton.disabled = true;
      actions.append(ownButton);
    } else {
      const watchButton = document.createElement('button');
      watchButton.className = 'join';
      watchButton.textContent = viewerRoom === live.id
        ? 'Urmărești deja'
        : 'Urmărește';

      watchButton.disabled = viewerRoom === live.id;
      watchButton.onclick = () => joinLive(live.id);

      actions.append(watchButton);

      if (currentLive) {
        const inviteButton = document.createElement('button');
        inviteButton.className = 'join';
        inviteButton.textContent = 'Invită în LIVE-ul meu';

        inviteButton.onclick = async () => {
          try {
            inviteButton.disabled = true;
            inviteButton.textContent = 'Se trimite...';

            const data = await api('/api/users');

            const invitedUser = (data.users || []).find(user =>
              String(user.username).toLowerCase() ===
              String(live.host).toLowerCase()
            );

            if (!invitedUser) {
              throw new Error('Nu am găsit contul acestui utilizator.');
            }

            socket.emit('live:invite-user', {
              roomId: currentLive,
              userId: invitedUser.id
            });

            inviteButton.textContent = 'Invitație trimisă';
          } catch (error) {
            alert(error.message);
            inviteButton.disabled = false;
            inviteButton.textContent = 'Invită în LIVE-ul meu';
          }
        };

        actions.append(inviteButton);
      }
    }

    item.append(info, actions);
    element.append(item);
  });
}

// CHAT

function appendMessage(container, message) {
  if (!container) return;

  const div = document.createElement('div');
  div.className = 'message' + (message.system ? ' system' : '');

  if (message.system) {
    div.textContent = message.text;
  } else {
    const bold = document.createElement('b');
    bold.textContent = message.username + ':';

    const span = document.createElement('span');
    span.textContent = message.text;

    div.append(bold, span);
  }

  container.append(div);
  container.scrollTop = container.scrollHeight;
}

// PORNIRE LIVE

$('#startLive').addEventListener('click', async () => {
  try {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Camera necesită HTTPS.');
    }

    if (!socket || !socket.connected) {
      throw new Error('Nu ești conectat la server.');
    }

    if (currentLive) return;

    $('#cameraStatus').textContent =
      'Se solicită accesul la cameră și microfon...';

    localStream = await navigator.mediaDevices.getUserMedia({
      video: true,
      audio: true
    });

    $('#localVideo').srcObject = localStream;
    $('#localVideo').muted = true;
    $('#localVideo').play().catch(() => {});

    $('#cameraMessage').classList.add('hidden');

    resetLivePoints();
    socket.emit('live:start');
  } catch (error) {
    $('#cameraStatus').textContent = error.message;
    alert(error.message);
    stopCamera();
  }
});

function stopCamera() {
  if (localStream) {
    localStream.getTracks().forEach(track => track.stop());
  }

  localStream = null;

  if ($('#localVideo')) {
    $('#localVideo').srcObject = null;
  }

  $('#cameraMessage').classList.remove('hidden');
}

// OPRIRE LIVE

$('#stopLive').addEventListener('click', () => stopLocalUI(true));

function stopLocalUI(notifyServer = true) {
  if (notifyServer && currentLive && socket) {
    socket.emit('live:stop', { roomId: currentLive });
  }

  peers.forEach(pc => pc.close());
  peers.clear();

  guestPeers.forEach(pc => pc.close());
  guestPeers.clear();

  stopCamera();
  clearGuestInterface();

  currentLive = null;
  resetLivePoints();

  $('#studio').classList.add('hidden');
  $('#cameraStatus').textContent = 'Transmisia s-a oprit.';

  const invitePanel = $('#invitePanel');
  if (invitePanel) invitePanel.remove();
}

// TEXT PESTE VIDEO

$('#overlayInput').addEventListener('input', event => {
  $('#overlayText').textContent = event.target.value;
});

// CHAT GAZDĂ

$('#chatForm').addEventListener('submit', event => {
  event.preventDefault();

  const text = $('#chatInput').value.trim();

  if (text && currentLive && socket) {
    socket.emit('chat:send', {
      roomId: currentLive,
      text
    });

    $('#chatInput').value = '';
  }
});

// INTRARE ÎN LIVE CA SPECTATOR

async function joinLive(id) {
  if (!socket || !socket.connected) {
    alert('Nu ești conectat la server.');
    return;
  }

  if (viewerRoom) leaveViewer();

  // Camera proprie și LIVE-ul propriu rămân pornite.
  viewerRoom = id;
  viewerHostSocket = null;
  guestApproved = false;

  resetLivePoints();

  $('#viewer').classList.remove('hidden');
  $('#viewerMessage').classList.remove('hidden');
  $('#viewerMessage').textContent = 'Se conectează la transmisie...';

  $('#remoteVideo').srcObject = null;
  $('#viewerMessages').innerHTML = '';

  $('#requestJoinLive').disabled = false;
  $('#requestJoinLive').textContent = '📹 Cere să intri în LIVE';

  socket.emit('live:join', { roomId: id });
}

// CERERE DE INTRARE CA INVITAT

$('#requestJoinLive').addEventListener('click', () => {
  if (!viewerRoom || !socket || !socket.connected) {
    alert('Nu ești într-un LIVE.');
    return;
  }

  if (guestApproved) {
    alert('Ai fost deja acceptat în LIVE.');
    return;
  }

  $('#requestJoinLive').disabled = true;
  $('#requestJoinLive').textContent = 'Cerere trimisă...';

  socket.emit('live:request-join', {
    roomId: viewerRoom
  });
});

// IEȘIRE DIN LIVE

function leaveViewer(notifyServer = true) {
  if (notifyServer && viewerRoom && socket) {
    socket.emit('live:leave', {
      roomId: viewerRoom
    });
  }

  viewerPeers.forEach(pc => pc.close());
  viewerPeers.clear();

  stopGuestCamera();

  viewerRoom = null;
  viewerHostSocket = null;

  resetLivePoints();

  $('#viewer').classList.add('hidden');
  $('#remoteVideo').srcObject = null;
  $('#viewerMessage').classList.remove('hidden');
}

$('#leaveViewer').addEventListener('click', () => leaveViewer(true));

// CHAT SPECTATOR

$('#viewerChatForm').addEventListener('submit', event => {
  event.preventDefault();

  const text = $('#viewerChatInput').value.trim();

  if (text && viewerRoom && socket) {
    socket.emit('chat:send', {
      roomId: viewerRoom,
      text
    });

    $('#viewerChatInput').value = '';
  }
});

// CADOURI

document.querySelectorAll('[data-live-gift]').forEach(button => {
  button.addEventListener('click', () => {
    if (!socket || !socket.connected) {
      alert('Nu ești conectat la server.');
      return;
    }

    if (!viewerRoom) {
      alert('Intră într-un LIVE pentru a trimite cadouri.');
      return;
    }

    socket.emit('live:gift', {
      roomId: viewerRoom,
      gift: button.dataset.liveGift
    });
  });
});

// CADOURI ÎN DUEL

document.querySelectorAll('[data-gift]').forEach(button => {
  button.addEventListener('click', () => {
    if (!socket || !socket.connected) return;

    const battleId = window.currentBattleId;

    if (!battleId) {
      alert('Nu există un duel activ.');
      return;
    }

    socket.emit('battle:gift', {
      battleId,
      team: button.dataset.team,
      gift: button.dataset.gift
    });
  });
});

// INVITAȚIE DUEL

$('#battleInvite')?.addEventListener('click', () => {
  const targetLiveId = $('#battleTarget').value;

  if (!targetLiveId) {
    alert('Alege un LIVE.');
    return;
  }

  socket.emit('battle:invite', { targetLiveId });
});

// DELOGARE

function logout() {
  if (currentLive) stopLocalUI(true);
  if (viewerRoom) leaveViewer(true);

  peers.forEach(pc => pc.close());
  viewerPeers.forEach(pc => pc.close());
  guestPeers.forEach(pc => pc.close());

  peers.clear();
  viewerPeers.clear();
  guestPeers.clear();

  if (socket) {
    socket.disconnect();
    socket = null;
  }

  token = '';
  me = null;

  localStorage.removeItem('stll_token');

  authView.classList.remove('hidden');
  appView.classList.add('hidden');
  $('#userBadge').classList.add('hidden');

  showError('');
}

$('#logout').addEventListener('click', logout);

// SESIUNE EXISTENTĂ

if (token) {
  enterApp();
} else {
  authView.classList.remove('hidden');
  appView.classList.add('hidden');
}
