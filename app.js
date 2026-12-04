
const $ = s => document.querySelector(s);

let token = localStorage.getItem('stll_token') || '';
let me = null;
let mode = 'login';
let socket = null;
let localStream = null;
let currentLive = null;
let viewerRoom = null;

const peers = new Map();
const viewerPeers = new Map();

const authView = $('#authView');
const appView = $('#appView');

function api(url, opts = {}) {
  return fetch(url, {
    ...opts,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(opts.headers || {})
    }
  }).then(async response => {
    let data = {};
    try {
      data = await response.json();
    } catch {}
    if (!response.ok) {
      throw Error(data.error || 'A apărut o eroare.');
    }
    return data;
  });
}

function showError(message) {
  $('#authError').textContent = message || '';
}

function setMode(nextMode) {
  mode = nextMode;

  document.querySelectorAll('.tab').forEach(button => {
    button.classList.toggle('active', button.dataset.tab === mode);
  });

  $('#authSubmit').innerHTML = mode === 'login'
    ? 'Intră în cont <span>→</span>'
    : 'Creează cont <span>→</span>';

  $('#password').autocomplete =
    mode === 'login' ? 'current-password' : 'new-password';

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

  try {
    const data = await api(
      '/api/' + (mode === 'login' ? 'login' : 'register'),
      {
        method: 'POST',
        body: JSON.stringify({ username, password })
      }
    );

    token = data.token;
    localStorage.setItem('stll_token', token);
    me = data.user;

    await enterApp();
  } catch (error) {
    showError(error.message);
  }
});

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
    logout();
    showError(error.message || 'Sesiunea a expirat. Autentifică-te din nou.');
  }
}

function logout() {
  if (viewerRoom) leaveViewer(false);
  if (currentLive) stopLocalUI(false);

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
}

$('#logout').onclick = logout;

function connectSocket() {
  if (socket) socket.disconnect();

  socket = io({ auth: { token } });

  socket.on('connect', () => {
    socket.emit('live:list');
  });

  socket.on('connect_error', error => {
    console.error('Socket connection error:', error.message);
    $('#cameraStatus').textContent =
      'Conexiune server: ' + error.message;
  });

  socket.on('live:list', renderLives);

  socket.on('live:changed', () => {
    socket.emit('live:list');
  });

  socket.on('app:error', message => alert(message));

  socket.on('live:started', ({ id }) => {
    currentLive = id;

    $('#studio').classList.remove('hidden');
    $('#studioTitle').textContent = 'Transmisia ta';
    $('#cameraStatus').textContent =
      'Ești LIVE. Așteaptă să intre participanții.';

    socket.emit('live:list');
  });

  socket.on('rtc:viewer', async ({ viewerId }) => {
    if (!localStream || !currentLive) return;

    try {
      closePeer(peers, viewerId);

      const pc = makePeer(viewerId, false);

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
      console.error('Could not create offer:', error);
    }
  });

  socket.on('rtc:offer', async ({ from, offer }) => {
    if (!viewerRoom || !localStream) return;

    try {
      closePeer(viewerPeers, from);

      const pc = makePeer(from, true);

      localStream.getTracks().forEach(track => {
        pc.addTrack(track, localStream);
      });

      await pc.setRemoteDescription(offer);

      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);

      socket.emit('rtc:answer', {
        to: from,
        answer
      });
    } catch (error) {
      console.error('Could not answer offer:', error);
      alert('Conexiunea video nu s-a putut stabili. Încearcă din nou.');
    }
  });

  socket.on('rtc:answer', async ({ from, answer }) => {
    const pc = peers.get(from) || viewerPeers.get(from);
    if (!pc) return;

    try {
      await pc.setRemoteDescription(answer);
    } catch (error) {
      console.warn('Could not set answer:', error);
    }
  });

  socket.on('rtc:ice', async ({ from, candidate }) => {
    const pc = peers.get(from) || viewerPeers.get(from);
    if (!pc || !candidate) return;

    try {
      await pc.addIceCandidate(candidate);
    } catch (error) {
      console.warn('ICE candidate could not be added:', error);
    }
  });

  socket.on('live:joined', data => {
    $('#viewerTitle').textContent = 'LIVE cu ' + data.host;
    $('#viewer').classList.remove('hidden');
    $('#viewerMessages').innerHTML = '';
    $('#viewerMessage').classList.remove('hidden');
  });

  socket.on('live:ended', () => {
    if (viewerRoom) leaveViewer(false);
    if (currentLive) stopLocalUI(false);

    socket.emit('live:list');
  });

  socket.on('chat:message', message => {
    if (currentLive && message.roomId === currentLive) {
      appendMessage($('#messages'), message);
    }

    if (viewerRoom && message.roomId === viewerRoom) {
      appendMessage($('#viewerMessages'), message);
    }
  });

  socket.on('live:gift', gift => {
    const message = {
      roomId: gift.roomId,
      system: true,
      text: `🎁 @${gift.username} a trimis ${gift.label} (+${gift.points} puncte)`
    };

    if (currentLive && gift.roomId === currentLive) {
      appendMessage($('#messages'), message);
    }

    if (viewerRoom && gift.roomId === viewerRoom) {
      appendMessage($('#viewerMessages'), message);
    }
  });
}

function makePeer(id, isViewer) {
  const pc = new RTCPeerConnection({
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' }
    ]
  });

  (isViewer ? viewerPeers : peers).set(id, pc);

  let guestVideo = null;
  let guestBox = null;

  if (!isViewer) {
    guestBox = document.createElement('div');
    guestBox.style.cssText =
      'margin:10px;padding:10px;background:#172342;border-radius:12px;';

    const label = document.createElement('div');
    label.textContent = '🎥 Participant LIVE';
    label.style.cssText =
      'color:white;margin-bottom:8px;font-weight:bold;';

    guestVideo = document.createElement('video');
    guestVideo.autoplay = true;
    guestVideo.playsInline = true;
    guestVideo.style.cssText =
      'width:100%;max-width:400px;border-radius:10px;background:#000;';

    guestBox.append(label, guestVideo);
    $('#studio').appendChild(guestBox);
  }

  pc.onicecandidate = event => {
    if (event.candidate && socket) {
      socket.emit('rtc:ice', {
        to: id,
        candidate: event.candidate
      });
    }
  };

  pc.ontrack = event => {
    const stream =
      event.streams[0] || new MediaStream([event.track]);

    if (isViewer) {
      const remoteVideo = $('#remoteVideo');

      remoteVideo.srcObject = stream;
      remoteVideo.muted = false;

      remoteVideo.play().catch(error => {
        console.warn('Remote video play needs user action:', error);
      });

      $('#viewerMessage').classList.add('hidden');
    } else if (guestVideo) {
      guestVideo.srcObject = stream;
      guestVideo.muted = false;

      guestVideo.play().catch(error => {
        console.warn('Guest video play needs user action:', error);
      });
    }
  };

  pc.onconnectionstatechange = () => {
    if (['failed', 'closed', 'disconnected'].includes(pc.connectionState)) {
      closePeer(isViewer ? viewerPeers : peers, id);

      if (guestBox) guestBox.remove();
    }
  };

  return pc;
}

function closePeer(peerMap, id) {
  const pc = peerMap.get(id);

  if (pc) {
    pc.onconnectionstatechange = null;
    pc.close();
    peerMap.delete(id);
  }
}

function renderLives(lives) {
  const element = $('#liveList');

  if (!lives || lives.length === 0) {
    element.innerHTML =
      '<div class="empty">Nu este nimeni LIVE acum. Fii primul!</div>';
    return;
  }

  element.innerHTML = '';

  lives.forEach(live => {
    const item = document.createElement('div');
    item.className = 'live-item';

    const info = document.createElement('div');

    const host = document.createElement('b');
    host.textContent = '● ' + live.host;

    const viewers = document.createElement('small');
    viewers.textContent = live.viewers + ' spectatori';

    info.append(host, viewers);

    const button = document.createElement('button');
    button.className = 'join';
    button.textContent = 'Urmărește';
    button.disabled = live.host === (me && me.username);
    button.onclick = () => joinLive(live.id);

    item.append(info, button);
    element.append(item);
  });
}

function appendMessage(container, message) {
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

$('#startLive').onclick = async () => {
  try {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw Error('Camera necesită HTTPS sau localhost.');
    }

    if (!socket || !socket.connected) {
      throw Error('Nu ești conectat la server. Reîncarcă pagina și autentifică-te.');
    }

    if (currentLive) return;

    $('#cameraStatus').textContent =
      'Se solicită accesul la cameră și microfon…';

    localStream = await navigator.mediaDevices.getUserMedia({
      video: true,
      audio: true
    });

    $('#localVideo').srcObject = localStream;
    $('#localVideo').muted = true;
    $('#localVideo').play().catch(() => {});

    $('#cameraMessage').classList.add('hidden');

    socket.emit('live:start');

    $('#cameraStatus').textContent =
      'Camera este activă. Se pornește LIVE…';
  } catch (error) {
    $('#cameraStatus').textContent = error.message;
    alert(error.message);
  }
};

$('#stopLive').onclick = () => {
  if (currentLive && socket) {
    socket.emit('live:stop', { roomId: currentLive });
  }

  stopLocalUI();
};

function stopLocalUI(notifyServer = true) {
  if (notifyServer && currentLive && socket) {
    socket.emit('live:stop', { roomId: currentLive });
  }

  peers.forEach(pc => pc.close());
  peers.clear();

  if (localStream) {
    localStream.getTracks().forEach(track => track.stop());
  }

  localStream = null;
  currentLive = null;

  $('#localVideo').srcObject = null;
  $('#studio').classList.add('hidden');
  $('#cameraMessage').classList.remove('hidden');
  $('#cameraStatus').textContent = 'Transmisia s-a oprit.';

  if (socket) socket.emit('live:list');
}

$('#overlayInput').addEventListener('input', event => {
  $('#overlayText').textContent = event.target.value;
});

$('#chatForm').onsubmit = event => {
  event.preventDefault();

  const text = $('#chatInput').value.trim();

  if (text && currentLive && socket) {
    socket.emit('chat:send', {
      roomId: currentLive,
      text
    });

    $('#chatInput').value = '';
  }
};

async function joinLive(id) {
  try {
    if (!socket || !socket.connected) {
      throw Error('Nu ești conectat la server.');
    }

    if (viewerRoom) leaveViewer();

    viewerRoom = id;

    $('#viewer').classList.remove('hidden');
    $('#viewerMessage').classList.remove('hidden');
    $('#remoteVideo').srcObject = null;
    $('#remoteVideo').muted = false;
    $('#viewerMessages').innerHTML = '';

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw Error('Camera necesită HTTPS sau localhost.');
    }

    localStream = await navigator.mediaDevices.getUserMedia({
      video: true,
      audio: true
    });

    socket.emit('live:join', { roomId: id });
  } catch (error) {
    alert('Nu pot activa camera sau microfonul: ' + error.message);

    if (viewerRoom) leaveViewer();
  }
}

function leaveViewer(notifyServer = true) {
  viewerPeers.forEach(pc => pc.close());
  viewerPeers.clear();

  if (localStream && !currentLive) {
    localStream.getTracks().forEach(track => track.stop());
    localStream = null;
  }

  viewerRoom = null;

  $('#viewer').classList.add('hidden');
  $('#remoteVideo').srcObject = null;

  if (notifyServer && socket) {
    socket.emit('live:list');
  }
}

$('#leaveViewer').onclick = () => leaveViewer();

$('#viewerChatForm').onsubmit = event => {
  event.preventDefault();

  const text = $('#viewerChatInput').value.trim();

  if (text && viewerRoom && socket) {
    socket.emit('chat:send', {
      roomId: viewerRoom,
      text
    });

    $('#viewerChatInput').value = '';
  }
};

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

if (token) enterApp();
