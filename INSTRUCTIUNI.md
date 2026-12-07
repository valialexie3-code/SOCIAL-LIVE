# SOCIAL-LIVE – modul profil, media și feed

## Fișiere
- `server-media.js` – API pentru profil, încărcare foto/video, postări, like și comentarii.
- `public/profile-feed.js` – partea de interfață.
- `public/profile-feed.css` – stiluri.

## 1. Instalează multer
În terminalul proiectului:
```bash
npm install multer
```

## 2. Pune fișierele
Copiază `server-media.js` în rădăcina proiectului, lângă `server.js`.
Copiază `public/profile-feed.js` și `public/profile-feed.css` în folderul `public/`.
Dacă nu ai folder `public`, creează-l.

## 3. Leagă modulul în server.js
Sus, după require-urile existente, adaugă:
```js
const mediaRoutes = require('./server-media');
```
După ce sunt definite `pool` și funcția `auth`, iar după `app.use(express.json(...))`, adaugă:
```js
const mediaRouter = mediaRoutes({ pool, auth });
app.use('/api', mediaRouter);
```
În funcția `initDB()` existentă, la final, adaugă:
```js
await mediaRouter.initMediaTables();
```
IMPORTANT: `mediaRouter` trebuie definit înainte de `initDB()` să fie apelată. Păstrează ruta existentă `/api/me` și celelalte funcții.

## 4. Leagă interfața în index.html
În `<head>` adaugă:
```html
<link rel="stylesheet" href="/profile-feed.css">
```
În interiorul zonei principale a aplicației, unde dorești să apară fluxul social, adaugă:
```html
<section class="sl-social-module">
  <h2>Comunitate</h2>
  <form id="socialPostForm" class="sl-composer">
    <textarea name="body" maxlength="2000" placeholder="La ce te gândești?"></textarea>
    <label>Adaugă fotografie sau video
      <input name="media" type="file" accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime">
    </label>
    <button type="submit">Publică postarea</button>
  </form>
  <div id="socialFeed"></div>
</section>
```
Înainte de `</body>`, după `app.js`, adaugă:
```html
<script src="/profile-feed.js"></script>
```

## 5. Servește fișierele public
În `server.js`, adaugă după rutele explicite:
```js
app.use(express.static(path.join(__dirname, 'public')));
```
Dacă ai deja `express.static`, nu dubla; verifică să nu blocheze rutele existente.

## 6. Persistența și producția
Acest modul salvează fișierele în `uploads/`. Pe Render, fișierele locale pot dispărea la redeploy dacă nu ai disk persistent. Pentru producție configurează Cloudinary, Amazon S3 sau Cloudflare R2, URL-uri semnate, verificare reală a tipului fișierului, limită de trafic, moderare și ștergere media.
MIME type-ul trimis de browser nu este suficient pentru securitate; înainte de lansare verifică semnătura reală a fișierelor și scanează conținutul.
Nu publica secrete în GitHub.
