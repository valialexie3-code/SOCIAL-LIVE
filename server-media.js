// MODUL MEDIA + PROFIL + POSTĂRI pentru SOCIAL-LIVE
// 1) În server.js, după celelalte require-uri, adaugă:
// const mediaRoutes = require('./server-media');
// 2) După app.use(express.json(...)) și după ce există pool și auth,
//    adaugă: app.use('/api', mediaRoutes({ pool, auth }));
//
// Acest fișier exportă un router. Necesită npm install multer.
// Pentru producție, înlocuiește stocarea locală cu S3 / Cloudinary / R2
// și adaugă scanare antivirus/moderare înainte de publicare.

const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

module.exports = function createMediaRouter({ pool, auth }) {
  const router = express.Router();
  const uploadDir = path.join(__dirname, 'uploads');
  fs.mkdirSync(uploadDir, { recursive: true });

  const allowed = new Set([
    'image/jpeg', 'image/png', 'image/webp', 'image/gif',
    'video/mp4', 'video/webm', 'video/quicktime'
  ]);

  const storage = multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, uploadDir),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase().slice(0, 10);
      cb(null, `${crypto.randomUUID()}${ext}`);
    }
  });

  const upload = multer({
    storage,
    limits: { fileSize: 100 * 1024 * 1024, files: 1 },
    fileFilter: (_req, file, cb) => {
      if (!allowed.has(file.mimetype)) {
        return cb(new Error('Format neacceptat. Încarcă JPG, PNG, WEBP, GIF, MP4 sau WEBM.'));
      }
      cb(null, true);
    }
  });

  // Creează tabelele necesare. Apelează initMediaTables() la pornirea serverului.
  async function initMediaTables() {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS profiles (
        user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        bio VARCHAR(300) NOT NULL DEFAULT '',
        avatar_url TEXT,
        cover_url TEXT,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS posts (
        id UUID PRIMARY KEY,
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        body VARCHAR(2000) NOT NULL DEFAULT '',
        media_url TEXT,
        media_type VARCHAR(10),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS post_likes (
        post_id UUID NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (post_id, user_id)
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS post_comments (
        id UUID PRIMARY KEY,
        post_id UUID NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        body VARCHAR(1000) NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
  }

  // Servește doar fișierele încărcate prin endpointul protejat.
  // În producție, folosește un bucket privat/public cu URL-uri semnate.
  router.get('/uploads/:name', (req, res) => {
    const name = path.basename(req.params.name);
    res.sendFile(path.join(uploadDir, name), err => {
      if (err && !res.headersSent) res.status(404).json({ error: 'Fișier inexistent.' });
    });
  });

  router.get('/profile/:userId', async (req, res) => {
    try {
      const result = await pool.query(`
        SELECT u.id, u.username, p.bio, p.avatar_url, p.cover_url,
          (SELECT COUNT(*) FROM posts x WHERE x.user_id=u.id)::int AS posts_count
        FROM users u LEFT JOIN profiles p ON p.user_id=u.id
        WHERE u.id=$1
      `, [req.params.userId]);
      if (!result.rows.length) return res.status(404).json({ error: 'Profil negăsit.' });
      res.json({ profile: result.rows[0] });
    } catch (e) {
      console.error(e); res.status(500).json({ error: 'Nu s-a putut încărca profilul.' });
    }
  });

  router.put('/profile', auth, async (req, res) => {
    const bio = String(req.body.bio || '').trim().slice(0, 300);
    try {
      const result = await pool.query(`
        INSERT INTO profiles(user_id,bio) VALUES($1,$2)
        ON CONFLICT(user_id) DO UPDATE SET bio=EXCLUDED.bio, updated_at=NOW()
        RETURNING user_id,bio,avatar_url,cover_url
      `, [req.user.id, bio]);
      res.json({ profile: result.rows[0] });
    } catch (e) {
      console.error(e); res.status(500).json({ error: 'Nu s-a putut salva profilul.' });
    }
  });

  router.post('/media', auth, (req, res) => {
    upload.single('file')(req, res, async err => {
      if (err) return res.status(400).json({ error: err.message || 'Încărcare eșuată.' });
      if (!req.file) return res.status(400).json({ error: 'Alege o fotografie sau un videoclip.' });

      const isVideo = req.file.mimetype.startsWith('video/');
      const url = `/api/uploads/${req.file.filename}`;
      const kind = isVideo ? 'video' : 'image';
      const target = String(req.body.target || 'post');

      try {
        if (target === 'avatar' || target === 'cover') {
          const column = target === 'avatar' ? 'avatar_url' : 'cover_url';
          await pool.query(`
            INSERT INTO profiles(user_id, ${column}) VALUES($1,$2)
            ON CONFLICT(user_id) DO UPDATE SET ${column}=EXCLUDED.${column}, updated_at=NOW()
          `, [req.user.id, url]);
          return res.json({ url, type: kind, target });
        }
        res.json({ url, type: kind });
      } catch (e) {
        console.error(e); res.status(500).json({ error: 'Nu s-a putut salva fișierul.' });
      }
    });
  });

  router.post('/posts', auth, async (req, res) => {
    const body = String(req.body.body || '').trim().slice(0, 2000);
    const mediaUrl = req.body.mediaUrl ? String(req.body.mediaUrl).slice(0, 500) : null;
    const mediaType = ['image', 'video'].includes(req.body.mediaType) ? req.body.mediaType : null;
    if (!body && !mediaUrl) return res.status(400).json({ error: 'Adaugă text sau un fișier media.' });
    try {
      const id = crypto.randomUUID();
      const result = await pool.query(`
        INSERT INTO posts(id,user_id,body,media_url,media_type)
        VALUES($1,$2,$3,$4,$5)
        RETURNING id,body,media_url,media_type,created_at
      `, [id, req.user.id, body, mediaUrl, mediaType]);
      res.status(201).json({ post: result.rows[0] });
    } catch (e) {
      console.error(e); res.status(500).json({ error: 'Postarea nu a putut fi publicată.' });
    }
  });

  router.get('/posts', auth, async (_req, res) => {
    try {
      const result = await pool.query(`
        SELECT p.id,p.body,p.media_url,p.media_type,p.created_at,
          u.id AS user_id,u.username,
          (SELECT COUNT(*) FROM post_likes l WHERE l.post_id=p.id)::int AS likes,
          (SELECT COUNT(*) FROM post_comments c WHERE c.post_id=p.id)::int AS comments
        FROM posts p JOIN users u ON u.id=p.user_id
        ORDER BY p.created_at DESC LIMIT 100
      `);
      res.json({ posts: result.rows });
    } catch (e) {
      console.error(e); res.status(500).json({ error: 'Nu s-a putut încărca fluxul.' });
    }
  });

  router.post('/posts/:id/like', auth, async (req, res) => {
    try {
      const result = await pool.query(`
        INSERT INTO post_likes(post_id,user_id) VALUES($1,$2)
        ON CONFLICT DO NOTHING RETURNING post_id
      `, [req.params.id, req.user.id]);
      if (!result.rowCount) {
        await pool.query('DELETE FROM post_likes WHERE post_id=$1 AND user_id=$2', [req.params.id, req.user.id]);
      }
      const count = await pool.query('SELECT COUNT(*)::int AS likes FROM post_likes WHERE post_id=$1', [req.params.id]);
      res.json({ liked: Boolean(result.rowCount), likes: count.rows[0].likes });
    } catch (e) {
      console.error(e); res.status(500).json({ error: 'Nu s-a putut actualiza aprecierea.' });
    }
  });

  router.post('/posts/:id/comments', auth, async (req, res) => {
    const body = String(req.body.body || '').trim().slice(0, 1000);
    if (!body) return res.status(400).json({ error: 'Comentariul este gol.' });
    try {
      const result = await pool.query(`
        INSERT INTO post_comments(id,post_id,user_id,body)
        SELECT $1,p.id,$3,$4 FROM posts p WHERE p.id=$2
        RETURNING id,post_id,body,created_at
      `, [crypto.randomUUID(), req.params.id, req.user.id, body]);
      if (!result.rowCount) return res.status(404).json({ error: 'Postare negăsită.' });
      res.status(201).json({ comment: result.rows[0] });
    } catch (e) {
      console.error(e); res.status(500).json({ error: 'Comentariul nu a putut fi publicat.' });
    }
  });

  router.get('/posts/:id/comments', auth, async (req, res) => {
    try {
      const result = await pool.query(`
        SELECT c.id,c.body,c.created_at,u.id AS user_id,u.username
        FROM post_comments c JOIN users u ON u.id=c.user_id
        WHERE c.post_id=$1 ORDER BY c.created_at ASC LIMIT 200
      `, [req.params.id]);
      res.json({ comments: result.rows });
    } catch (e) {
      console.error(e); res.status(500).json({ error: 'Nu s-au putut încărca comentariile.' });
    }
  });

  router.initMediaTables = initMediaTables;
  return router;
};
