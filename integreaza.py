from pathlib import Path
import shutil

R=Path.cwd()
O=R/'rezultat_integrat'
O.mkdir(exist_ok=True)

def read(n):
    p=R/n
    if not p.exists(): raise SystemExit(f'Lipseste {n}; pune scriptul langa fisierele proiectului.')
    return p.read_text(encoding='utf-8')

def rep(s,a,b,label):
    c=s.count(a)
    if c!=1: raise SystemExit(f'Integrare oprita la {label}: ancora gasita de {c} ori, asteptam 1. Originalele nu au fost modificate.')
    return s.replace(a,b,1)

s=read('server.js')
h=read('index.html')
f=read('profile-feed.js')

s=rep(s, "const { OAuth2Client } = require('google-auth-library');",
      "const { OAuth2Client } = require('google-auth-library');\nconst createMediaRouter = require('./server-media');", 'import media')

# Adauga routerul dupa functia auth, inainte de makeUsername.
a="function makeUsername(email) {"
b="const mediaRouter = createMediaRouter({ pool, auth });\napp.use('/api', mediaRouter);\n\nfunction makeUsername(email) {"
s=rep(s,a,b,'montare router')

s=rep(s,"  console.log('Baza de date este pregătită.');",
      "  await mediaRouter.initMediaTables();\n\n  console.log('Baza de date este pregătită.');",'tabele media')

a="app.get('/style.css', (req, res) =>\n  res.sendFile(path.join(__dirname, 'style.css'))\n);"
b=a+"\n\napp.get('/profile-feed.js', (req, res) =>\n  res.sendFile(path.join(__dirname, 'profile-feed.js'))\n);\n\napp.get('/profile-feed.css', (req, res) =>\n  res.sendFile(path.join(__dirname, 'profile-feed.css'))\n);"
s=rep(s,a,b,'fisiere statice')

a="`SELECT id, username, email, created_at\n       FROM users ORDER BY created_at DESC`\n    );\n\n    res.json({ users: result.rows.map(publicUser) });"
b="`SELECT id, username, created_at\n       FROM users ORDER BY created_at DESC`\n    );\n\n    res.json({ users: result.rows.map(user => ({ id: user.id, username: user.username, createdAt: user.created_at })) });"
s=rep(s,a,b,'protectie emailuri')

h=rep(h,'<link rel="stylesheet" href="/style.css">',
      '<link rel="stylesheet" href="/style.css">\n<link rel="stylesheet" href="/profile-feed.css">','CSS feed')

a="</section>\n</main>\n\n<footer>"
b="""  <section class="sl-social-module" aria-label="Profil și comunitate">
    <h2>Profil și comunitate</h2>
    <p>Publică fotografii, videoclipuri și mesaje pentru comunitate.</p>
    <form id="socialPostForm" class="sl-composer">
      <textarea name="body" maxlength="2000" placeholder="La ce te gândești?" aria-label="Textul postării"></textarea>
      <input name="media" type="file" accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime">
      <button type="submit">Publică postarea</button>
    </form>
    <div id="socialFeed" aria-live="polite">Autentifică-te pentru a vedea postările.</div>
  </section>
</section>
</main>

<footer>"""
h=rep(h,a,b,'interfata feed')
b="  <section class=\\\"sl-social-module\\\" aria-label=\\\"Profil și comunitate\\\">\n    <h2>Profil și comunitate</h2>\n    <p>Publică fotografii, videoclipuri și mesaje pentru comunitate.</p>\n    <form id=\\\"socialPostForm\\\" class=\\\"sl-composer\\\">\n      <textarea name=\\\"body\\\" maxlength=\\\"2000\\\" placeholder=\\\"La ce te gândești?\\\" aria-label=\\\"Textul postării\\\"></textarea>\n      <input name=\\\"media\\\" type=\\\"file\\\" accept=\\\"image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime\\\">\n      <button type=\\\"submit\\\">Publică postarea</button>\n    </form>\n    <div id=\\\"socialFeed\\\" aria-live=\\\"polite\\\">Autentifică-te pentru a vedea postările.</div>\n  </section>\n</section>\n</main>\n\n<footer>"
h=rep(h,a,b,'interfata feed')
h=rep(h,'<script src="/app.js"></script>',
      '<script src="/app.js"></script>\n<script src="/profile-feed.js"></script>','script feed')

f=rep(f,"  function mount() {\n    const root = document.querySelector('#socialFeed');\n    if (!root || !token()) return;",
      "  let mounted = false;\n  function mount() {\n    const root = document.querySelector('#socialFeed');\n    if (!root || !token() || mounted) return;\n    mounted = true;",'montare dupa login')
f=rep(f,"  document.addEventListener('DOMContentLoaded', mount);",
      "  document.addEventListener('DOMContentLoaded', () => {\n    mount();\n    const appView = document.querySelector('#appView');\n    if (appView) new MutationObserver(() => { if (!appView.classList.contains('hidden')) mount(); }).observe(appView, {attributes:true, attributeFilter:['class']});\n  });",'observare autentificare')

(O/'server.js').write_text(s,encoding='utf-8')
(O/'index.html').write_text(h,encoding='utf-8')
(O/'profile-feed.js').write_text(f,encoding='utf-8')
for n in ('server-media.js','profile-feed.css','package.json'):
    shutil.copy2(R/n,O/n)

(O/'INSTRUCTIUNI.txt').write_text('''SOCIAL-LIVE - INTEGRARE COMPLETA

1. Descarcă arhiva proiectului din GitHub: Code > Download ZIP.
2. Dezarhivează proiectul.
3. Pune integreaza.py lângă server.js, index.html, server-media.js,
   profile-feed.js, profile-feed.css și package.json.
4. Rulează: python integreaza.py
5. Scriptul creează folderul rezultat_integrat cu fișierele complete.
   Nu suprascrie originalele.
6. În GitHub, înlocuiește în rădăcina repository-ului fișierele
   server.js, index.html și profile-feed.js cu cele din rezultat_integrat.
   Păstrează și server-media.js, profile-feed.css și package.json în rădăcină.
7. Commit changes și verifică deploy-ul Render.

package.json actual include deja multer.
ATENȚIE: fișierele media sunt salvate local în uploads/. Pe Render,
fișierele locale pot dispărea la redeploy/restart. Pentru păstrare permanentă
este necesar Cloudinary, S3/R2 sau un disk persistent.
Dacă scriptul raportează o ancoră lipsă, oprește-te și trimite-mi eroarea.
''',encoding='utf-8')
print('Fișiere integrate create în rezultat_integrat/')
