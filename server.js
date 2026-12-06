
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

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

app.use(express.json({ limit: '1mb' }));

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
    ALTER TABLE users
    ADD COLUMN IF NOT EXISTS email VARCHAR(255)
  `);
  await pool.query(`
    ALTER TABLE users
    ADD COLUMN IF NOT EXISTS reset_token TEXT
  `);
  await pool.query(`
    ALTER TABLE users
    ADD COLUMN IF NOT EXISTS reset_expires TIMESTAMPTZ
  `);

  // Permite conturi Google fără parolă locală.
  await pool.query(`
    ALTER TABLE users ALTER COLUMN password DROP NOT NULL
  `);

  console.log('Baza de date este pregătită.');
}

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
      <p>Apasă pe link pentru a schimba parola:</p>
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

// ÎNREGISTRARE CU EMAIL ȘI PAROLĂ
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

// LOGIN CU NUME DE UTILIZATOR SAU EMAIL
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

      // Evită coliziunea numelui generat.
      for (let attempt = 0; attempt < 5; attempt++) {
        const exists = await pool.query(
          'SELECT id FROM users WHERE username_lower = $1',
          [username.toLowerCase()]
        );
        if (!exists.rows.length) break;
        username = makeUsername(email);
      }

      const id = crypto.randomUUID();

      result = await pool.query(
        `INSERT INTO users
         (id, username, username_lower, password, email)
         VALUES ($1, $2, $3, NULL, $4)
         RETURNING id, username, email, created_at`,
        [id, username, username.toLowerCase(), email]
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

// CERERE RECUPERARE PAROLĂ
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

    if (!user.email) {
      return res.json({
        message: 'Dacă emailul este înregistrat, vei primi un link de recuperare.'
      });
    }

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

// LIVE, CADOURI ȘI DUELURI
const liveRooms = new Map();
const battles = new Map();

const giftValues = {
  rose: { label: '🌹 Trandafir', points: 10 },
  heart: { label: '❤️ Inimă', points: 20 },
  diamond: { label: '💎 Diamant', points: 50 },
  crown: { label: '👑 Coroană', points: 100 }
};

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

  socket.on('live:join', ({ roomId } = {}) => {
    const room = liveRooms.get(roomId);

    if (!room) {
      return socket.emit('app:error', 'Acest LIVE nu mai este disponibil.');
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

  socket.on('rtc:offer', ({ to, offer } = {}) => {
    if (to && offer) io.to(to).emit('rtc:offer', { from: socket.id, offer });
  });

  socket.on('rtc:answer', ({ to, answer } = {}) => {
    if (to && answer) io.to(to).emit('rtc:answer', { from: socket.id, answer });
  });

  socket.on('rtc:ice', ({ to, candidate } = {}) => {
    if (to && candidate) io.to(to).emit('rtc:ice', { from: socket.id, candidate });
  });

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

  socket.on('battle:accept', ({ battleId } = {}) => {
    const battle = battles.get(battleId);
    if (!battle || battle.status !== 'pending') return;

    const myLive = liveRooms.get(battle.blueLiveId);
    if (!myLive || myLive.hostId !== socket.user.id) {
      return socket.emit('app:error', 'Nu poți accepta acest duel.');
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

  socket.on('live:stop', ({ roomId } = {}) => {
    const id = roomId || socket.data.liveId;
    const room = liveRooms.get(id);

    if (!room || room.hostId !== socket.user.id) return;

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

  socket.on('disconnect', () => {
    for (const room of liveRooms.values()) {
      if (room.viewers.delete(socket.id)) {
        io.emit('live:changed');
      }

      if (room.hostSocket === socket.id) {
        liveRooms.delete(room.id);
        io.to(room.id).emit('live:ended');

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
