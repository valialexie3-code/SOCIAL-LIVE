
const express = require('express');
const http = require('http');
const path = require('path');
const fs = require('fs');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;
const SECRET = process.env.JWT_SECRET || 'change-this-secret-before-deploying';
const DB_FILE = path.join(__dirname, 'data.json');

// ===============================
// BAZA DE DATE
// ===============================

function loadDB() {
  try {
    return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  } catch {
    return { users: [] };
  }
}

let db = loadDB();

function saveDB() {
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
}

app.use(express.json({ limit: '1mb' }));

// ===============================
// FIȘIERE
// ===============================

app.get('/app.js', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.sendFile(path.join(__dirname, 'app.js'));
});

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.get('/style.css', (req, res) => {
  res.sendFile(path.join(__dirname, 'style.css'));
});

app.get('/icon-192.png', (req, res) => {
  res.sendFile(path.join(__dirname, 'icon-192.png'));
});

app.get('/icon-512.png', (req, res) => {
  res.sendFile(path.join(__dirname, 'icon-512.png'));
});

app.get('/healthz', (req, res) => {
  res.status(200).send('OK');
});

// ===============================
// AUTENTIFICARE
// ===============================

function publicUser(user) {
  return {
    id: user.id,
    username: user.username,
    createdAt: user.createdAt
  };
}

function auth(req, res, next) {
  const token = (req.headers.authorization || '')
    .replace(/^Bearer\s+/i, '');

  try {
    req.user = jwt.verify(token, SECRET);
    next();
  } catch {
    res.status(401).json({
      error: 'Sesiune expirată. Autentifică-te din nou.'
    });
  }
}

app.post('/api/register', async (req, res) => {
  const username = String(req.body.username || '').trim();
  const password = String(req.body.password || '');

  if (!/^[a-zA-Z0-9_]{3,20}$/.test(username)) {
    return res.status(400).json({
      error: 'Numele trebuie să aibă 3-20 caractere (litere, cifre, _).'
    });
  }

  if (password.length < 6) {
    return res.status(400).json({
      error: 'Parola trebuie să aibă minimum 6 caractere.'
    });
  }

  if (db.users.some(u =>
    u.username.toLowerCase() === username.toLowerCase()
  )) {
    return res.status(409).json({
      error: 'Acest nume este deja folosit.'
    });
  }

  const user = {
    id: crypto.randomUUID(),
    username,
    password: await bcrypt.hash(password, 10),
    createdAt: new Date().toISOString()
  };

  db.users.push(user);
  saveDB();

  const token = jwt.sign(
    { id: user.id, username: user.username },
    SECRET,
    { expiresIn: '7d' }
  );

  res.json({
    token,
    user: publicUser(user)
  });
});

app.post('/api/login', async (req, res) => {
  const username = String(req.body.username || '').trim();
  const password = String(req.body.password || '');

  const user = db.users.find(u =>
    u.username.toLowerCase() === username.toLowerCase()
  );

  if (!user || !(await bcrypt.compare(password, user.password))) {
    return res.status(401).json({
      error: 'Date de autentificare incorecte.'
    });
  }

  const token = jwt.sign(
    { id: user.id, username: user.username },
    SECRET,
    { expiresIn: '7d' }
  );

  res.json({
    token,
    user: publicUser(user)
  });
});

app.get('/api/me', auth, (req, res) => {
  const user = db.users.find(u => u.id === req.user.id);

  if (!user) {
    return res.status(404).json({
      error: 'Utilizator inexistent.'
    });
  }

  res.json({ user: publicUser(user) });
});

app.get('/api/users', auth, (req, res) => {
  res.json({
    users: db.users.map(publicUser)
  });
});

// ===============================
// LIVE ȘI DUELURI
// ===============================

const liveRooms = new Map();
const battles = new Map();

const giftValues = {
  rose: {
    label: '🌹 Trandafir',
    points: 10
  },
  heart: {
    label: '❤️ Inimă',
    points: 20
  },
  diamond: {
    label: '💎 Diamant',
    points: 50
  },
  crown: {
    label: '👑 Coroană',
    points: 100
  }
};

// ===============================
// AUTENTIFICARE SOCKET.IO
// ===============================

io.use((socket, next) => {
  try {
    const token = socket.handshake.auth &&
      socket.handshake.auth.token;

    socket.user = jwt.verify(token, SECRET);
    next();
  } catch {
    next(new Error('Autentificare necesară'));
  }
});

// ===============================
// CONEXIUNI SOCKET.IO
// ===============================

io.on('connection', socket => {

  // =============================
  // LISTA LIVE-URILOR
  // =============================

  socket.on('live:list', () => {
    const list = Array.from(liveRooms.values()).map(room => ({
      id: room.id,
      host: room.host,
      startedAt: room.startedAt,
      viewers: room.viewers.size,
      points: room.points || 0
    }));

    socket.emit('live:list', list);
  });

  // =============================
  // PORNIRE LIVE
  // =============================

  socket.on('live:start', () => {
    const existing = Array.from(liveRooms.values())
      .find(room => room.hostId === socket.user.id);

    if (existing) {
      return socket.emit(
        'app:error',
        'Ai deja un LIVE pornit.'
      );
    }

    const room = {
      id: crypto.randomUUID(),
      hostId: socket.user.id,
      host: socket.user.username,
      startedAt: new Date().toISOString(),
      viewers: new Set(),
      hostSocket: socket.id,
      points: 0
    };

    liveRooms.set(room.id, room);

    socket.join(room.id);
    socket.data.liveId = room.id;

    io.emit('live:changed');

    socket.emit('live:started', {
      id: room.id,
      totalPoints: room.points
    });

    io.emit('chat:message', {
      roomId: room.id,
      system: true,
      text: `${room.host} a început un LIVE`
    });
  });

  // =============================
  // INTRARE ÎN LIVE
  // =============================

  socket.on('live:join', ({ roomId } = {}) => {
    const room = liveRooms.get(roomId);

    if (!room) {
      return socket.emit(
        'app:error',
        'Acest LIVE nu mai este disponibil.'
      );
    }

    room.viewers.add(socket.id);

    socket.join(roomId);
    socket.data.viewing = roomId;

    socket.emit('live:joined', {
      id: room.id,
      host: room.host,
      hostSocket: room.hostSocket,
      totalPoints: room.points || 0
    });

    io.to(room.hostSocket).emit('rtc:viewer', {
      viewerId: socket.id
    });

    io.emit('live:changed');
  });

  // =============================
  // WEBRTC
  // =============================

  socket.on('rtc:offer', ({ to, offer } = {}) => {
    if (!to || !offer) return;

    io.to(to).emit('rtc:offer', {
      from: socket.id,
      offer
    });
  });

  socket.on('rtc:answer', ({ to, answer } = {}) => {
    if (!to || !answer) return;

    io.to(to).emit('rtc:answer', {
      from: socket.id,
      answer
    });
  });

  socket.on('rtc:ice', ({ to, candidate } = {}) => {
    if (!to || !candidate) return;

    io.to(to).emit('rtc:ice', {
      from: socket.id,
      candidate
    });
  });

  // =============================
  // CADOURI LIVE ȘI PUNCTE
  // =============================

  socket.on('live:gift', ({ roomId, gift } = {}) => {
    const room = liveRooms.get(roomId);

    // Verificăm dacă utilizatorul este în LIVE.
    if (!room || !socket.rooms.has(roomId)) {
      return;
    }

    const item = giftValues[gift];

    if (!item) return;

    // Adunăm punctele.
    room.points = (room.points || 0) + item.points;

    // Trimitem totalul actualizat tuturor din LIVE.
    io.to(roomId).emit('live:points', {
      roomId,
      totalPoints: room.points,
      username: socket.user.username,
      label: item.label,
      points: item.points
    });

    // Anunțăm cadoul.
    io.to(roomId).emit('live:gift', {
      roomId,
      username: socket.user.username,
      label: item.label,
      points: item.points
    });
  });

  // =============================
  // CHAT LIVE
  // =============================

  socket.on('chat:send', ({ roomId, text } = {}) => {
    const room = liveRooms.get(roomId);
    const message = String(text || '').trim().slice(0, 300);

    if (!room || !message || !socket.rooms.has(roomId)) {
      return;
    }

    io.to(roomId).emit('chat:message', {
      roomId,
      username: socket.user.username,
      text: message,
      at: new Date().toISOString()
    });
  });

  // =============================
  // INVITAȚIE DUEL
  // =============================

  socket.on('battle:invite', ({ targetLiveId } = {}) => {
    const myLive = Array.from(liveRooms.values())
      .find(room => room.hostId === socket.user.id);

    const targetLive = liveRooms.get(targetLiveId);

    if (!myLive || !targetLive) {
      return socket.emit(
        'app:error',
        'LIVE-ul nu este disponibil.'
      );
    }

    if (myLive.hostId === targetLive.hostId) {
      return socket.emit(
        'app:error',
        'Nu poți să te inviți singur.'
      );
    }

    if (myLive.battleId || targetLive.battleId) {
      return socket.emit(
        'app:error',
        'Un LIVE este deja într-un duel.'
      );
    }

    const battleId = crypto.randomUUID();

    const battle = {
      id: battleId,
      redLiveId: myLive.id,
      blueLiveId: targetLive.id,
      redHost: myLive.host,
      blueHost: targetLive.host,
      redScore: 0,
      blueScore: 0,
      status: 'pending'
    };

    battles.set(battleId, battle);

    targetLive.battleId = battleId;
    myLive.battleId = battleId;

    io.to(targetLive.hostSocket).emit('battle:invitation', {
      battleId,
      inviter: myLive.host,
      liveId: myLive.id
    });

    socket.emit('battle:invited', {
      battleId,
      target: targetLive.host
    });
  });

  // =============================
  // ACCEPTARE DUEL
  // =============================

  socket.on('battle:accept', ({ battleId } = {}) => {
    const battle = battles.get(battleId);

    if (!battle || battle.status !== 'pending') {
      return;
    }

    const myLive = liveRooms.get(battle.blueLiveId);

    if (!myLive || myLive.hostId !== socket.user.id) {
      return socket.emit(
        'app:error',
        'Nu poți accepta acest duel.'
      );
    }

    battle.status = 'active';
    battle.startedAt = Date.now();
    battle.endsAt = battle.startedAt + 120000;

    io.emit('battle:started', {
      battleId,
      redHost: battle.redHost,
      blueHost: battle.blueHost,
      redScore: battle.redScore,
      blueScore: battle.blueScore,
      startedAt: battle.startedAt,
      endsAt: battle.endsAt
    });

    battle.timer = setTimeout(() => {
      battle.status = 'finished';

      const winner =
        battle.redScore > battle.blueScore
          ? battle.redHost
          : battle.blueScore > battle.redScore
            ? battle.blueHost
            : 'Egalitate';

      io.emit('battle:ended', {
        battleId,
        winner,
        redScore: battle.redScore,
        blueScore: battle.blueScore
      });

      const redRoom = liveRooms.get(battle.redLiveId);
      const blueRoom = liveRooms.get(battle.blueLiveId);

      if (redRoom) delete redRoom.battleId;
      if (blueRoom) delete blueRoom.battleId;

      battles.delete(battleId);
    }, 120000);
  });

  // =============================
  // CADOURI ÎN DUEL
  // =============================

  socket.on('battle:gift', ({ battleId, team, gift } = {}) => {
    const battle = battles.get(battleId);

    if (!battle || battle.status !== 'active') {
      return;
    }

    const item = giftValues[gift];

    if (!item || !['red', 'blue'].includes(team)) {
      return;
    }

    // Cadoul trebuie trimis din LIVE-ul echipei respective.
    const teamLiveId = team === 'red'
      ? battle.redLiveId
      : battle.blueLiveId;

    if (!socket.rooms.has(teamLiveId)) {
      return;
    }

    if (team === 'red') {
      battle.redScore += item.points;
    } else {
      battle.blueScore += item.points;
    }

    io.emit('battle:score', {
      battleId,
      redScore: battle.redScore,
      blueScore: battle.blueScore
    });
  });

  // =============================
  // OPRIRE LIVE
  // =============================

  socket.on('live:stop', ({ roomId } = {}) => {
    const id = roomId || socket.data.liveId;
    const room = liveRooms.get(id);

    if (!room || room.hostId !== socket.user.id) {
      return;
    }

    liveRooms.delete(id);

    if (room.battleId) {
      const battle = battles.get(room.battleId);

      if (battle) {
        if (battle.timer) clearTimeout(battle.timer);

        io.emit('battle:ended', {
          battleId: battle.id,
          winner: 'Duel întrerupt',
          redScore: battle.redScore,
          blueScore: battle.blueScore
        });

        battles.delete(battle.id);
      }
    }

    io.to(id).emit('live:ended');
    io.in(id).socketsLeave(id);

    socket.data.liveId = null;

    io.emit('live:changed');
  });

  // =============================
  // DECONECTARE
  // =============================

  socket.on('disconnect', () => {
    for (const [id, room] of liveRooms) {
      if (room.hostSocket === socket.id) {
        liveRooms.delete(id);

        io.to(id).emit('live:ended');

        if (room.battleId) {
          const battle = battles.get(room.battleId);

          if (battle) {
            if (battle.timer) clearTimeout(battle.timer);

            io.emit('battle:ended', {
              battleId: battle.id,
              winner: 'Duel întrerupt',
              redScore: battle.redScore,
              blueScore: battle.blueScore
            });

            battles.delete(battle.id);
          }
        }
      } else {
        room.viewers.delete(socket.id);
      }
    }

    io.emit('live:changed');
  });

});

// ===============================
// PORNIRE SERVER
// ===============================

server.listen(PORT, () => {
  console.log(
    `SOCIAL LIVE TRA LA LA rulează pe portul ${PORT}`
  );
});
