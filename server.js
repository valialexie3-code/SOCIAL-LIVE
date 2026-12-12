
const express = require('express');
const http = require('http');
const path = require('path');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const { Server } = require('socket.io');
const { Pool } = require('pg');
const nodemailer = require('nodemailer');
const { OAuth2Client } = require('google-auth-library');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;
const SECRET = process.env.JWT_SECRET;
const googleClient = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);

if (!SECRET || !process.env.DATABASE_URL) {
  console.error('Configurează JWT_SECRET și DATABASE_URL în Render.');
  process.exit(1);
}
const databaseUrl = new URL(process.env.DATABASE_URL);
// Eliminăm parametrii SSL care pot suprascrie setarea de mai jos.
databaseUrl.searchParams.delete('sslmode');
databaseUrl.searchParams.delete('ssl');
databaseUrl.searchParams.delete('sslcert');
databaseUrl.searchParams.delete('sslkey');
databaseUrl.searchParams.delete('sslrootcert');

const pool = new Pool({
  connectionString: databaseUrl.toString(),
  ssl: { rejectUnauthorized: false }
});


app.use(express.json({ limit: '1mb' }));

// BAZA DE DATE
async function initDB() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id UUID PRIMARY KEY,
      username VARCHAR(20) NOT NULL,
      username_lower VARCHAR(20) NOT NULL UNIQUE,
      password TEXT,
      email VARCHAR(255),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      reset_token TEXT,
      reset_expires TIMESTAMPTZ
    )
  `);

  await pool.query(`
    ALTER TABLE users ADD COLUMN IF NOT EXISTS email VARCHAR(255)
  `);
  await pool.query(`
    ALTER TABLE users ADD COLUMN IF NOT EXISTS reset_token TEXT
  `);
  await pool.query(`
    ALTER TABLE users ADD COLUMN IF NOT EXISTS reset_expires TIMESTAMPTZ
  `);
  await pool.query(`
    ALTER TABLE users ALTER COLUMN password DROP NOT NULL
  `);
await mediaRouter.initMediaTables();
  console.log('Baza de date este pregătită.');
}

// EMAIL
let transporter = null;

if (process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD) {
  transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: {
      user: process.env.GMAIL_USER,
      pass: process.env.GMAIL_APP_PASSWORD
    }
  });
}

async function sendResetEmail(email, username, token) {
  if (!transporter) {
    throw new Error('Emailul nu este configurat în Render.');
  }

  const baseUrl = process.env.APP_URL || '';
  const resetUrl =
    `${baseUrl}/reset-password?token=${encodeURIComponent(token)}`;

  await transporter.sendMail({
    from: process.env.GMAIL_USER,
    to: email,
    subject: 'SOCIAL LIVE TRA LA LA - Recuperare parolă',
    text:
      `Salut ${username}!\n\n` +
      `Pentru schimbarea parolei deschide linkul:\n${resetUrl}\n\n` +
      `Linkul expiră în 30 de minute.`,
    html: `
      <h2>SOCIAL LIVE TRA LA LA</h2>
      <p>Salut ${username}!</p>
      <p><a href="${resetUrl}">Schimbă parola</a></p>
      <p>Linkul expiră în 30 de minute.</p>
    `
  });
}

function publicUser(user) {
  return {
    id: user.id,
    username: user.username,
    email: user.email || '',
    createdAt: user.created_at
  };
}

function createToken(user) {
  return jwt.sign(
    { id: user.id, username: user.username },
    SECRET,
    { expiresIn: '7d' }
  );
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
const createMediaRouter = require('./server-media');

const mediaRouter = createMediaRouter({ pool, auth });
app.use('/api', mediaRouter);
function makeUsername(email) {
  const base = (email.split('@')[0] || 'utilizator')
    .replace(/[^a-zA-Z0-9_]/g, '')
    .slice(0, 14) || 'utilizator';

  return `${base}_${crypto.randomBytes(3).toString('hex')}`;
}

// FIȘIERE
app.get('/', (req, res) =>
  res.sendFile(path.join(__dirname, 'index.html'))
);

app.get('/app.js', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.sendFile(path.join(__dirname, 'app.js'));
});

app.get('/style.css', (req, res) =>
  res.sendFile(path.join(__dirname, 'style.css'))
);
app.get('/profile-feed.js', (req, res) =>
  res.sendFile(path.join(__dirname, 'profile-feed.js'))
);

app.get('/profile-feed.css', (req, res) =>
  res.sendFile(path.join(__dirname, 'profile-feed.css'))
);

app.get('/profile-ui.js', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.sendFile(path.join(__dirname, 'profile-ui.js'));
});

app.get('/manifest.json', (req, res) =>
  res.sendFile(path.join(__dirname, 'manifest.json'))
);

app.get('/service-worker.js', (req, res) => {
  res.set('Cache-Control', 'no-cache');
  res.sendFile(path.join(__dirname, 'service-worker.js'));
});
app.get('/reset-password', (req, res) =>
  res.sendFile(path.join(__dirname, 'index.html'))
);

app.get('/icon-192.png', (req, res) =>
  res.sendFile(path.join(__dirname, 'icon-192.png'))
);

app.get('/icon-512.png', (req, res) =>
  res.sendFile(path.join(__dirname, 'icon-512.png'))
);

app.get('/healthz', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.status(200).send('OK');
  } catch {
    res.status(500).send('Database error');
  }
});

// Configurație publică necesară butonului Google Identity Services.
// Client ID este public; secretul OAuth nu este expus în browser.
app.get('/api/config', (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({
    googleClientId: process.env.GOOGLE_CLIENT_ID || ''
  });
});

// ÎNREGISTRARE CONT
app.post('/api/register', async (req, res) => {
  try {
    const username = String(req.body.username || '').trim();
    const password = String(req.body.password || '');
    const email = String(req.body.email || '').trim().toLowerCase();

    if (!/^[a-zA-Z0-9_]{3,20}$/.test(username)) {
      return res.status(400).json({
        error: 'Numele trebuie să aibă 3-20 caractere: litere, cifre sau _.'
      });
    }

    if (password.length < 6) {
      return res.status(400).json({
        error: 'Parola trebuie să aibă minimum 6 caractere.'
      });
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({
        error: 'Introdu o adresă de email validă.'
      });
    }

    const existing = await pool.query(
      `SELECT id FROM users
       WHERE username_lower = $1 OR LOWER(email) = $2`,
      [username.toLowerCase(), email]
    );

    if (existing.rows.length) {
      return res.status(409).json({
        error: 'Numele sau adresa de email este deja folosită.'
      });
    }

    const id = crypto.randomUUID();
    const hashedPassword = await bcrypt.hash(password, 10);

    const result = await pool.query(
      `INSERT INTO users
       (id, username, username_lower, password, email)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, username, email, created_at`,
      [id, username, username.toLowerCase(), hashedPassword, email]
    );

    const user = result.rows[0];
    res.json({ token: createToken(user), user: publicUser(user) });
  } catch (error) {
    console.error('Register error:', error);
    res.status(500).json({ error: 'Nu s-a putut crea contul.' });
  }
});

// LOGIN CU NUME SAU EMAIL
app.post('/api/login', async (req, res) => {
  try {
    const login = String(
      req.body.username || req.body.email || ''
    ).trim().toLowerCase();
    const password = String(req.body.password || '');

    const result = await pool.query(
      `SELECT id, username, email, password, created_at
       FROM users
       WHERE username_lower = $1 OR LOWER(email) = $1
       LIMIT 1`,
      [login]
    );

    const user = result.rows[0];

    if (!user || !user.password ||
        !(await bcrypt.compare(password, user.password))) {
      return res.status(401).json({
        error: 'Email/nume sau parolă incorectă.'
      });
    }

    res.json({ token: createToken(user), user: publicUser(user) });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Eroare la autentificare.' });
  }
});

// AUTENTIFICARE GOOGLE
app.post('/api/auth/google', async (req, res) => {
  try {
    const credential = String(req.body.credential || '');

    if (!credential || !process.env.GOOGLE_CLIENT_ID) {
      return res.status(400).json({
        error: 'Autentificarea Google nu este configurată.'
      });
    }

    const ticket = await googleClient.verifyIdToken({
      idToken: credential,
      audience: process.env.GOOGLE_CLIENT_ID
    });

    const payload = ticket.getPayload();

    if (!payload || !payload.email || !payload.email_verified) {
      return res.status(401).json({
        error: 'Adresa Google nu a putut fi verificată.'
      });
    }

    const email = payload.email.toLowerCase();

    let result = await pool.query(
      `SELECT id, username, email, created_at
       FROM users WHERE LOWER(email) = $1 LIMIT 1`,
      [email]
    );

    let user = result.rows[0];

    if (!user) {
      let username = makeUsername(email);

      for (let attempt = 0; attempt < 5; attempt++) {
        const exists = await pool.query(
          'SELECT id FROM users WHERE username_lower = $1',
          [username.toLowerCase()]
        );

        if (!exists.rows.length) break;
        username = makeUsername(email);
      }

      result = await pool.query(
        `INSERT INTO users
         (id, username, username_lower, password, email)
         VALUES ($1, $2, $3, NULL, $4)
         RETURNING id, username, email, created_at`,
        [crypto.randomUUID(), username, username.toLowerCase(), email]
      );

      user = result.rows[0];
    }

    res.json({ token: createToken(user), user: publicUser(user) });
  } catch (error) {
    console.error('Google login error:', error);
    res.status(401).json({
      error: 'Autentificarea cu Google a eșuat.'
    });
  }
});

// UTILIZATOR CURENT
app.get('/api/me', auth, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, username, email, created_at
       FROM users WHERE id = $1`,
      [req.user.id]
    );

    if (!result.rows.length) {
      return res.status(404).json({ error: 'Utilizator inexistent.' });
    }

    res.json({ user: publicUser(result.rows[0]) });
  } catch (error) {
    console.error('Me error:', error);
    res.status(500).json({ error: 'Eroare la încărcarea contului.' });
  }
});

// LISTA UTILIZATORI
app.get('/api/users', auth, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, username, email, created_at
       FROM users ORDER BY created_at DESC`
    );

    res.json({ users: result.rows.map(publicUser) });
  } catch (error) {
    console.error('Users error:', error);
    res.status(500).json({
      error: 'Nu s-au putut încărca utilizatorii.'
    });
  }
});

// RECUPERARE PAROLĂ
app.post('/api/forgot-password', async (req, res) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({
        error: 'Introdu o adresă de email validă.'
      });
    }

    const result = await pool.query(
      `SELECT id, username, email FROM users
       WHERE LOWER(email) = $1`,
      [email]
    );

    if (!result.rows.length) {
      return res.json({
        message: 'Dacă emailul este înregistrat, vei primi un link de recuperare.'
      });
    }

    if (!transporter) {
      return res.status(503).json({
        error: 'Emailul de recuperare nu este configurat încă.'
      });
    }

    const user = result.rows[0];
    const token = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const expires = new Date(Date.now() + 30 * 60 * 1000);

    await pool.query(
      `UPDATE users SET reset_token = $1, reset_expires = $2
       WHERE id = $3`,
      [tokenHash, expires, user.id]
    );

    await sendResetEmail(user.email, user.username, token);
    res.json({ message: 'Emailul de recuperare a fost trimis.' });
  } catch (error) {
    console.error('Forgot password error:', error);
    res.status(500).json({
      error: 'Nu s-a putut trimite emailul de recuperare.'
    });
  }
});

// SCHIMBARE PAROLĂ
app.post('/api/reset-password', async (req, res) => {
  try {
    const token = String(req.body.token || '');
    const password = String(req.body.password || '');

    if (token.length !== 64) {
      return res.status(400).json({ error: 'Link de recuperare invalid.' });
    }

    if (password.length < 6) {
      return res.status(400).json({
        error: 'Parola trebuie să aibă minimum 6 caractere.'
      });
    }

    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');

    const result = await pool.query(
      `SELECT id FROM users
       WHERE reset_token = $1 AND reset_expires > NOW()`,
      [tokenHash]
    );

    if (!result.rows.length) {
      return res.status(400).json({
        error: 'Linkul a expirat sau nu este valid.'
      });
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    await pool.query(
      `UPDATE users
       SET password = $1, reset_token = NULL, reset_expires = NULL
       WHERE id = $2`,
      [hashedPassword, result.rows[0].id]
    );

    res.json({
      message: 'Parola a fost schimbată. Te poți autentifica.'
    });
  } catch (error) {
    console.error('Reset password error:', error);
    res.status(500).json({ error: 'Nu s-a putut schimba parola.' });
  }
});

// ======================================
// LIVE, INVITAȚII, CADOURI ȘI DUELURI
// ======================================

const liveRooms = new Map();
const battles = new Map();
const onlineUsers = new Map();

const MAX_GUESTS = 5;

const giftValues = {
  rose: { label: '🌹 Trandafir', points: 10 },
  heart: { label: '❤️ Inimă', points: 20 },
  diamond: { label: '💎 Diamant', points: 50 },
  crown: { label: '👑 Coroană', points: 100 }
};

// UTILIZATORI CONECTAȚI
function addOnlineUser(userId, socketId) {
  if (!onlineUsers.has(userId)) {
    onlineUsers.set(userId, new Set());
  }

  onlineUsers.get(userId).add(socketId);
}

function removeOnlineUser(userId, socketId) {
  const sockets = onlineUsers.get(userId);
  if (!sockets) return;

  sockets.delete(socketId);

  if (sockets.size === 0) {
    onlineUsers.delete(userId);
  }
}

function getOnlineSocket(userId) {
  const sockets = onlineUsers.get(userId);
  if (!sockets || sockets.size === 0) return null;

  for (const socketId of sockets) {
    const found = io.sockets.sockets.get(socketId);
    if (found) return found;
  }

  return null;
}

function removePendingForSocket(room, socketId) {
  for (const [requestId, request] of room.pendingGuestRequests) {
    if (request.socketId === socketId) {
      room.pendingGuestRequests.delete(requestId);
    }
  }

  for (const [invitationId, invitation] of room.pendingInvitations) {
    if (invitation.socketId === socketId) {
      room.pendingInvitations.delete(invitationId);
    }
  }
}

function guestSlotsUsed(room) {
  return room.guests.size +
    room.pendingGuestRequests.size +
    room.pendingInvitations.size;
}

function sendGuestCount(room) {
  io.to(room.id).emit('live:guest-count', {
    count: room.guests.size,
    maximum: MAX_GUESTS
  });
}

function finishBattle(room) {
  if (!room || !room.battleId) return;

  const battle = battles.get(room.battleId);
  if (!battle) return;

  if (battle.timer) clearTimeout(battle.timer);
  if (battle.pendingTimer) clearTimeout(battle.pendingTimer);

  io.emit('battle:ended', {
    battleId: battle.id,
    winner: 'Duel întrerupt',
    redScore: battle.redScore,
    blueScore: battle.blueScore
  });

  const redRoom = liveRooms.get(battle.redLiveId);
  const blueRoom = liveRooms.get(battle.blueLiveId);

  if (redRoom) delete redRoom.battleId;
  if (blueRoom) delete blueRoom.battleId;

  battles.delete(battle.id);
}

// AUTENTIFICARE SOCKET.IO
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

io.on('connection', socket => {
  addOnlineUser(socket.user.id, socket.id);

  socket.data.liveId = null;
  socket.data.viewing = null;
  socket.data.guestRoom = null;

  // LISTA LIVE-URILOR
  socket.on('live:list', () => {
    const list = Array.from(liveRooms.values()).map(room => ({
      id: room.id,
      host: room.host,
      startedAt: room.startedAt,
      viewers: room.viewers.size,
      points: room.points || 0,
      guests: room.guests.size
    }));

    socket.emit('live:list', list);
  });

  // PORNIRE LIVE
  socket.on('live:start', () => {
    const existing = Array.from(liveRooms.values())
      .find(room => room.hostId === socket.user.id);

    if (existing) {
      return socket.emit('app:error', 'Ai deja un LIVE pornit.');
    }

    const room = {
      id: crypto.randomUUID(),
      hostId: socket.user.id,
      host: socket.user.username,
      startedAt: new Date().toISOString(),
      viewers: new Set(),
      guests: new Map(),
      pendingGuestRequests: new Map(),
      pendingInvitations: new Map(),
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

    io.to(room.id).emit('chat:message', {
      roomId: room.id,
      system: true,
      text: `${room.host} a început un LIVE`
    });
  });

  // INTRARE CA SPECTATOR
  socket.on('live:join', ({ roomId } = {}) => {
    const room = liveRooms.get(roomId);

    if (!room) {
      return socket.emit('app:error', 'Acest LIVE nu mai este disponibil.');
    }

    if (room.hostId === socket.user.id) {
      return socket.emit('app:error', 'Ești deja gazda acestui LIVE.');
    }

    if (socket.data.viewing && socket.data.viewing !== roomId) {
      const previous = liveRooms.get(socket.data.viewing);
      if (previous) previous.viewers.delete(socket.id);
      socket.leave(socket.data.viewing);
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

  // CERERE DE INTRARE CA INVITAT
  socket.on('live:request-join', ({ roomId } = {}) => {
    const room = liveRooms.get(roomId);

    if (!room) {
      return socket.emit('app:error', 'LIVE-ul nu mai este disponibil.');
    }

    if (room.hostId === socket.user.id) {
      return socket.emit('app:error', 'Ești gazda LIVE-ului.');
    }

    if (!room.viewers.has(socket.id)) {
      return socket.emit('app:error', 'Intră mai întâi în LIVE ca spectator.');
    }

    if (room.guests.has(socket.id)) {
      return socket.emit('app:error', 'Ești deja invitat în acest LIVE.');
    }

    const alreadyPending = Array.from(room.pendingGuestRequests.values())
      .some(request => request.socketId === socket.id);

    if (alreadyPending) {
      return socket.emit('app:error', 'Cererea ta este deja trimisă.');
    }

    if (guestSlotsUsed(room) >= MAX_GUESTS) {
      return socket.emit('app:error', 'LIVE-ul are deja 5 locuri ocupate sau rezervate.');
    }

    const requestId = crypto.randomUUID();

    room.pendingGuestRequests.set(requestId, {
      socketId: socket.id,
      username: socket.user.username,
      createdAt: Date.now()
    });

    io.to(room.hostSocket).emit('live:join-request', {
      requestId,
      guestId: socket.id,
      username: socket.user.username
    });

    socket.emit('live:request-sent', {
      message: 'Cererea a fost trimisă gazdei.'
    });
  });

  // GAZDA ACCEPTĂ SAU REFUZĂ CEREREA SPECTATORULUI
  socket.on('live:join-response', ({ roomId, requestId, accepted } = {}) => {
    const room = liveRooms.get(roomId);

    if (!room || room.hostSocket !== socket.id ||
        room.hostId !== socket.user.id) {
      return socket.emit('app:error', 'Nu ai permisiunea să accepți cererea.');
    }

    const request = room.pendingGuestRequests.get(requestId);

    if (!request) {
      return socket.emit('app:error', 'Cererea nu mai este valabilă.');
    }

    room.pendingGuestRequests.delete(requestId);

    const guestSocket = io.sockets.sockets.get(request.socketId);

    if (!guestSocket || !room.viewers.has(request.socketId)) {
      return socket.emit('app:error', 'Utilizatorul nu mai este în LIVE.');
    }

    if (!accepted) {
      guestSocket.emit('live:join-response', {
        accepted: false,
        message: 'Gazda a refuzat cererea.'
      });
      return;
    }

    if (room.guests.size >= MAX_GUESTS) {
      guestSocket.emit('live:join-response', {
        accepted: false,
        message: 'Numărul maxim de 5 invitați a fost atins.'
      });
      return;
    }

    room.guests.set(request.socketId, {
      username: request.username,
      joinedAt: Date.now()
    });

    guestSocket.data.guestRoom = room.id;

    guestSocket.emit('live:join-response', {
      accepted: true,
      roomId: room.id,
      hostSocket: room.hostSocket,
      message: 'Gazda a acceptat cererea.'
    });

    socket.emit('live:guest-added', {
      guestId: request.socketId,
      username: request.username
    });

    sendGuestCount(room);
  });

  // GAZDA INVITĂ DIRECT UN UTILIZATOR
  socket.on('live:invite-user', ({ roomId, userId } = {}) => {
    const room = liveRooms.get(roomId);

    if (!room || room.hostSocket !== socket.id ||
        room.hostId !== socket.user.id) {
      return socket.emit('app:error', 'Doar gazda poate invita utilizatori.');
    }

    if (!userId || userId === socket.user.id) {
      return socket.emit('app:error', 'Nu te poți invita pe tine însuți.');
    }

    if (guestSlotsUsed(room) >= MAX_GUESTS) {
      return socket.emit('app:error', 'Ai atins limita de 5 invitați.');
    }

    const target = getOnlineSocket(userId);

    if (!target) {
      return socket.emit('live:invite-result', {
        success: false,
        userId,
        message: 'Acest utilizator nu este conectat acum.'
      });
    }

    if (room.guests.has(target.id)) {
      return socket.emit('live:invite-result', {
        success: false,
        userId,
        message: 'Acest utilizator este deja invitat.'
      });
    }

    const alreadyInvited = Array.from(room.pendingInvitations.values())
      .some(invitation => invitation.userId === userId);

    if (alreadyInvited) {
      return socket.emit('live:invite-result', {
        success: false,
        userId,
        message: 'Invitația a fost deja trimisă.'
      });
    }

    const invitationId = crypto.randomUUID();

    room.pendingInvitations.set(invitationId, {
      invitationId,
      socketId: target.id,
      userId,
      username: target.user.username,
      createdAt: Date.now()
    });

    target.emit('live:guest-invitation', {
      invitationId,
      roomId: room.id,
      host: room.host,
      hostSocket: room.hostSocket,
      message: `${room.host} te invită să intri în LIVE.`
    });

    socket.emit('live:invite-result', {
      success: true,
      userId,
      username: target.user.username,
      invitationId,
      message: `Invitația a fost trimisă către ${target.user.username}.`
    });

    // Expiră invitația după 30 de secunde.
    setTimeout(() => {
      const currentRoom = liveRooms.get(room.id);
      if (!currentRoom) return;

      const pending = currentRoom.pendingInvitations.get(invitationId);
      if (!pending) return;

      currentRoom.pendingInvitations.delete(invitationId);

      const invitedSocket = io.sockets.sockets.get(pending.socketId);

      if (invitedSocket) {
        invitedSocket.emit('live:invitation-expired', {
          invitationId,
          message: 'Invitația a expirat.'
        });
      }

      io.to(currentRoom.hostSocket).emit('live:invite-result', {
        success: false,
        userId,
        message: 'Invitația a expirat.'
      });
    }, 30000);
  });

  // UTILIZATORUL ACCEPTĂ SAU REFUZĂ INVITAȚIA DIRECTĂ
  socket.on('live:invitation-response', ({
    roomId,
    invitationId,
    accepted
  } = {}) => {
    const room = liveRooms.get(roomId);

    if (!room) {
      return socket.emit('app:error', 'LIVE-ul nu mai este disponibil.');
    }

    const invitation = room.pendingInvitations.get(invitationId);

    if (!invitation ||
        invitation.socketId !== socket.id ||
        invitation.userId !== socket.user.id) {
      return socket.emit('app:error', 'Invitația nu mai este valabilă.');
    }

    room.pendingInvitations.delete(invitationId);

    if (!accepted) {
      io.to(room.hostSocket).emit('live:invitation-declined', {
        userId: socket.user.id,
        username: socket.user.username
      });

      socket.emit('live:invitation-response-result', {
        accepted: false,
        message: 'Ai refuzat invitația.'
      });

      return;
    }

    if (room.guests.size >= MAX_GUESTS) {
      socket.emit('live:invitation-response-result', {
        accepted: false,
        message: 'LIVE-ul are deja 5 invitați.'
      });

      return;
    }

    // Invitatul este adăugat în LIVE fără să fie nevoie
    // să oprească transmisia video a gazdei.
    room.guests.set(socket.id, {
      username: socket.user.username,
      joinedAt: Date.now()
    });

    room.viewers.add(socket.id);
    socket.join(room.id);

    socket.data.viewing = room.id;
    socket.data.guestRoom = room.id;

    socket.emit('live:join-response', {
      accepted: true,
      roomId: room.id,
      hostSocket: room.hostSocket,
      message: 'Ai acceptat invitația. Pornește camera și microfonul.'
    });

    io.to(room.hostSocket).emit('live:guest-added', {
      guestId: socket.id,
      username: socket.user.username
    });

    io.to(room.hostSocket).emit('live:invitation-accepted', {
      guestId: socket.id,
      username: socket.user.username
    });

    sendGuestCount(room);
    io.emit('live:changed');
  });

  // INVITATUL PLEACĂ DIN CAMERA VIDEO
  socket.on('live:leave-guest', ({ roomId } = {}) => {
    const id = roomId || socket.data.guestRoom;
    const room = liveRooms.get(id);

    if (!room || !room.guests.has(socket.id)) return;

    room.guests.delete(socket.id);
    socket.data.guestRoom = null;

    io.to(room.hostSocket).emit('live:guest-left', {
      guestId: socket.id
    });

    socket.emit('live:guest-removed', {
      guestId: socket.id
    });

    sendGuestCount(room);
  });

  // GAZDA ELIMINĂ UN INVITAT
  socket.on('live:remove-guest', ({ roomId, guestId } = {}) => {
    const room = liveRooms.get(roomId);

    if (!room || room.hostSocket !== socket.id ||
        room.hostId !== socket.user.id) {
      return socket.emit('app:error', 'Nu poți elimina invitați din acest LIVE.');
    }

    if (!room.guests.has(guestId)) return;

    room.guests.delete(guestId);

    const guestSocket = io.sockets.sockets.get(guestId);

    if (guestSocket) {
      guestSocket.data.guestRoom = null;

      guestSocket.emit('live:guest-removed', {
        guestId,
        message: 'Gazda te-a eliminat din camera video.'
      });
    }

    socket.emit('live:guest-left', { guestId });

    sendGuestCount(room);
  });

  // INVITAT CĂTRE GAZDĂ: OFERTĂ VIDEO
  socket.on('guest:rtc-offer', ({ roomId, offer } = {}) => {
    const room = liveRooms.get(roomId);

    if (!room || !room.guests.has(socket.id) || !offer) return;

    io.to(room.hostSocket).emit('guest:rtc-offer', {
      from: socket.id,
      username: socket.user.username,
      offer
    });
  });

  // GAZDĂ CĂTRE INVITAT: RĂSPUNS VIDEO
  socket.on('guest:rtc-answer', ({ roomId, to, answer } = {}) => {
    const room = liveRooms.get(roomId);

    if (!room || room.hostSocket !== socket.id ||
        !room.guests.has(to) || !answer) return;

    io.to(to).emit('guest:rtc-answer', {
      from: socket.id,
      answer
    });
  });

  // ICE DE LA INVITAT CĂTRE GAZDĂ
  socket.on('guest:rtc-ice', ({ roomId, candidate } = {}) => {
    const room = liveRooms.get(roomId);

    if (!room || !room.guests.has(socket.id) || !candidate) return;

    io.to(room.hostSocket).emit('guest:rtc-ice', {
      from: socket.id,
      candidate
    });
  });

  // ICE DE LA GAZDĂ CĂTRE INVITAT
  socket.on('guest:host-ice', ({ roomId, to, candidate } = {}) => {
    const room = liveRooms.get(roomId);

    if (!room || room.hostSocket !== socket.id ||
        !room.guests.has(to) || !candidate) return;

    io.to(to).emit('guest:rtc-ice', {
      from: socket.id,
      candidate
    });
  });

  // RTC NORMAL PENTRU SPECTATORI
  socket.on('rtc:offer', ({ to, offer } = {}) => {
    if (!to || !offer) return;

    const room = Array.from(liveRooms.values())
      .find(item =>
        item.hostSocket === socket.id &&
        item.viewers.has(to)
      );

    if (room) {
      io.to(to).emit('rtc:offer', {
        from: socket.id,
        offer
      });
    }
  });

  socket.on('rtc:answer', ({ to, answer } = {}) => {
    if (!to || !answer) return;

    const room = Array.from(liveRooms.values())
      .find(item =>
        item.hostSocket === to &&
        item.viewers.has(socket.id)
      );

    if (room) {
      io.to(to).emit('rtc:answer', {
        from: socket.id,
        answer
      });
    }
  });

  socket.on('rtc:ice', ({ to, candidate } = {}) => {
    if (!to || !candidate) return;

    const room = Array.from(liveRooms.values())
      .find(item =>
        (item.hostSocket === socket.id && item.viewers.has(to)) ||
        (item.hostSocket === to && item.viewers.has(socket.id))
      );

    if (room) {
      io.to(to).emit('rtc:ice', {
        from: socket.id,
        candidate
      });
    }
  });

  // IEȘIRE DIN LIVE CA SPECTATOR
  socket.on('live:leave', ({ roomId } = {}) => {
    const id = roomId || socket.data.viewing;
    const room = liveRooms.get(id);

    if (!room) return;

    if (room.guests.has(socket.id)) {
      room.guests.delete(socket.id);
      socket.data.guestRoom = null;

      io.to(room.hostSocket).emit('live:guest-left', {
        guestId: socket.id
      });

      sendGuestCount(room);
    }

    room.viewers.delete(socket.id);
    removePendingForSocket(room, socket.id);

    socket.leave(id);
    socket.data.viewing = null;

    io.emit('live:changed');
  });

  // CADOURI
  socket.on('live:gift', ({ roomId, gift } = {}) => {
    const room = liveRooms.get(roomId);
    const item = giftValues[gift];

    if (!room || !item || !socket.rooms.has(roomId)) return;

    room.points = (room.points || 0) + item.points;

    io.to(roomId).emit('live:points', {
      roomId,
      totalPoints: room.points,
      username: socket.user.username,
      label: item.label,
      points: item.points
    });

    io.to(roomId).emit('live:gift', {
      roomId,
      username: socket.user.username,
      label: item.label,
      points: item.points
    });
  });

  // CHAT
  socket.on('chat:send', ({ roomId, text } = {}) => {
    const room = liveRooms.get(roomId);
    const message = String(text || '').trim().slice(0, 300);

    if (!room || !message || !socket.rooms.has(roomId)) return;

    io.to(roomId).emit('chat:message', {
      roomId,
      username: socket.user.username,
      text: message,
      at: new Date().toISOString()
    });
  });

  // INVITAȚIE DUEL
  socket.on('battle:invite', ({ targetLiveId } = {}) => {
    const myLive = Array.from(liveRooms.values())
      .find(room => room.hostId === socket.user.id);

    const targetLive = liveRooms.get(targetLiveId);

    if (!myLive || !targetLive) {
      return socket.emit('app:error', 'LIVE-ul nu este disponibil.');
    }

    if (myLive.hostId === targetLive.hostId) {
      return socket.emit('app:error', 'Nu poți să te inviți singur.');
    }

    if (myLive.battleId || targetLive.battleId) {
      return socket.emit('app:error', 'Un LIVE este deja într-un duel.');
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

    // Invitația expiră după 30 de secunde dacă nu primește răspuns.
    battle.pendingTimer = setTimeout(() => {
      if (battle.status !== 'pending') return;

      const redRoom = liveRooms.get(battle.redLiveId);
      const blueRoom = liveRooms.get(battle.blueLiveId);

      if (redRoom) delete redRoom.battleId;
      if (blueRoom) delete blueRoom.battleId;

      battles.delete(battleId);

      if (redRoom) {
        io.to(redRoom.id).emit('battle:ended', {
          battleId,
          winner: 'Invitație expirată',
          redScore: 0,
          blueScore: 0
        });
      }

      if (blueRoom) {
        io.to(blueRoom.id).emit('battle:ended', {
          battleId,
          winner: 'Invitație expirată',
          redScore: 0,
          blueScore: 0
        });
      }
    }, 30000);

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

  // ACCEPTARE DUEL
  socket.on('battle:accept', ({ battleId } = {}) => {
    const battle = battles.get(battleId);
    if (!battle || battle.status !== 'pending') return;

    const myLive = liveRooms.get(battle.blueLiveId);

    if (!myLive || myLive.hostId !== socket.user.id) {
      return socket.emit('app:error', 'Nu poți accepta acest duel.');
    }

    if (battle.pendingTimer) {
      clearTimeout(battle.pendingTimer);
      battle.pendingTimer = null;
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
      battle.timer = null;

      const winner = battle.redScore > battle.blueScore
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

  // REFUZARE INVITAȚIE DUEL
  socket.on('battle:decline', ({ battleId } = {}) => {
    const battle = battles.get(battleId);

    if (!battle || battle.status !== 'pending') return;

    const targetLive = liveRooms.get(battle.blueLiveId);

    if (!targetLive || targetLive.hostId !== socket.user.id) {
      return socket.emit('app:error', 'Nu poți refuza acest duel.');
    }

    if (battle.pendingTimer) {
      clearTimeout(battle.pendingTimer);
      battle.pendingTimer = null;
    }

    const redRoom = liveRooms.get(battle.redLiveId);
    const blueRoom = liveRooms.get(battle.blueLiveId);

    if (redRoom) delete redRoom.battleId;
    if (blueRoom) delete blueRoom.battleId;

    battles.delete(battleId);

    if (redRoom) {
      io.to(redRoom.id).emit('battle:declined', {
        battleId,
        message: targetLive.host + ' a refuzat invitația la duel.'
      });
    }

    socket.emit('battle:decline-result', {
      battleId,
      accepted: false
    });
  });

  // CADOURI ÎN DUEL
  socket.on('battle:gift', ({ battleId, team, gift } = {}) => {
    const battle = battles.get(battleId);
    if (!battle || battle.status !== 'active') return;

    const item = giftValues[gift];
    if (!item || !['red', 'blue'].includes(team)) return;

    const teamLiveId = team === 'red'
      ? battle.redLiveId
      : battle.blueLiveId;

    if (!socket.rooms.has(teamLiveId)) return;

    if (team === 'red') battle.redScore += item.points;
    else battle.blueScore += item.points;

    io.emit('battle:score', {
      battleId,
      redScore: battle.redScore,
      blueScore: battle.blueScore
    });
  });

  // OPRIRE LIVE
  socket.on('live:stop', ({ roomId } = {}) => {
    const id = roomId || socket.data.liveId;
    const room = liveRooms.get(id);

    if (!room || room.hostId !== socket.user.id) return;

    finishBattle(room);

    io.to(id).emit('live:ended');
    liveRooms.delete(id);
    io.in(id).socketsLeave(id);

    socket.data.liveId = null;
    io.emit('live:changed');
  });

  // DECONECTARE
  socket.on('disconnect', () => {
    removeOnlineUser(socket.user.id, socket.id);

    for (const room of liveRooms.values()) {
      if (room.viewers.delete(socket.id)) {
        removePendingForSocket(room, socket.id);
        io.emit('live:changed');
      }

      if (room.guests.has(socket.id)) {
        room.guests.delete(socket.id);

        io.to(room.hostSocket).emit('live:guest-left', {
          guestId: socket.id
        });

        sendGuestCount(room);
      }

      removePendingForSocket(room, socket.id);

      if (room.hostSocket === socket.id) {
        finishBattle(room);
        liveRooms.delete(room.id);
        io.to(room.id).emit('live:ended');
        io.emit('live:changed');
      }
    }
  });
});

// PORNIRE SERVER
initDB()
  .then(() => {
    server.listen(PORT, () => {
      console.log(`SOCIAL LIVE TRA LA LA rulează pe portul ${PORT}`);
    });
  })
  .catch(error => {
    console.error('Nu s-a putut porni aplicația:', error);
    process.exit(1);
  });
