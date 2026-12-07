from pathlib import Path
import shutil
import sys

ROOT = Path(__file__).resolve().parent

def read(name):
    p = ROOT / name
    if not p.exists():
        raise SystemExit(f"Lipsește fișierul: {name}")
    return p.read_text(encoding="utf-8")

def replace_once(text, old, new, label):
    count = text.count(old)
    if count != 1:
        raise SystemExit(f"Nu pot aplica modificarea «{label}»: am găsit {count} apariții.")
    return text.replace(old, new, 1)

# Verifică fișierele modulului înainte să modifice proiectul.
for name in ("server-media.js", "profile-feed.js", "profile-feed.css", "server.js", "index.html"):
    if not (ROOT / name).exists():
        raise SystemExit(f"Lipsește {name}. Pune acest script în rădăcina proiectului SOCIAL-LIVE.")

server = read("server.js")
html = read("index.html")
feed = read("profile-feed.js")

if "require('./server-media')" not in server:
    server = replace_once(
        server,
        "const { OAuth2Client } = require('google-auth-library');",
        "const { OAuth2Client } = require('google-auth-library');\nconst createMediaRouter = require('./server-media');",
        "import modul media"
    )

if "const mediaRouter = createMediaRouter({ pool, auth });" not in server:
    server = replace_once(
        server,
        "\nfunction makeUsername(email) {",
        "\nconst mediaRouter = createMediaRouter({ pool, auth });\napp.use('/api', mediaRouter);\n\nfunction makeUsername(email) {",
        "înregistrare rute media"
    )

if "app.get('/profile-feed.js'" not in server:
    anchor = """app.get('/style.css', (req, res) =>
  res.sendFile(path.join(__dirname, 'style.css'))
);"""
    server = replace_once(
        server, anchor,
        anchor + """

app.get('/profile-feed.js', (req, res) =>
  res.sendFile(path.join(__dirname, 'profile-feed.js'))
);

app.get('/profile-feed.css', (req, res) =>
  res.sendFile(path.join(__dirname, 'profile-feed.css'))
);""",
        "rute fișiere frontend"
    )

if "await mediaRouter.initMediaTables();" not in server:
    server = replace_once(
        server,
        "  console.log('Baza de date este pregătită.');",
        "  await mediaRouter.initMediaTables();\n\n  console.log('Baza de date este pregătită.');",
        "inițializare tabele media"
    )

# Lista publică de utilizatori nu trebuie să dezvăluie adresele de email.
if "SELECT id, username, email, created_at\n       FROM users ORDER BY created_at DESC" in server:
    server = server.replace(
        "SELECT id, username, email, created_at\n       FROM users ORDER BY created_at DESC",
        "SELECT id, username, created_at\n       FROM users ORDER BY created_at DESC",
        1
    )
    server = replace_once(
        server,
        "res.json({ users: result.rows.map(publicUser) });",
        "res.json({ users: result.rows });",
        "protejare emailuri în lista publică"
    )

if "profile-feed.css" not in html:
    html = replace_once(
        html,
        '<link rel="stylesheet" href="/style.css">',
        '<link rel="stylesheet" href="/style.css">\n<link rel="stylesheet" href="/profile-feed.css">',
        "stylesheet profil/postări"
    )

if 'id="socialPostForm"' not in html:
    markup = """  <section id="socialProfile" class="sl-social-module">
    <div class="panel">
      <span class="eyebrow">COMUNITATE</span>
      <h2>Profil și postări</h2>
      <p class="muted">Publică fotografii, videoclipuri și mesaje pentru comunitate.</p>
    </div>
    <form id="socialPostForm" class="sl-composer">
      <label for="socialPostBody">Ce dorești să împărtășești?</label>
      <textarea id="socialPostBody" name="body" maxlength="2000" placeholder="Scrie o postare..."></textarea>
      <label for="socialPostMedia">Adaugă fotografie sau videoclip</label>
      <input id="socialPostMedia" name="media" type="file" accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime">
      <button type="submit">Publică postarea</button>
    </form>
    <div id="socialFeed" aria-live="polite"><p>Se încarcă postările...</p></div>
  </section>
"""
    html = replace_once(html, "</section>\n</main>", markup + "</section>\n</main>", "secțiune profil și flux")

if 'src="/profile-feed.js"' not in html:
    html = replace_once(
        html,
        '<script src="/app.js"></script>',
        '<script src="/app.js"></script>\n<script src="/profile-feed.js" defer></script>',
        "script profil/postări"
    )

# Feed-ul se montează și dacă autentificarea are loc după încărcarea paginii.
if "new MutationObserver(mount)" not in feed:
    feed = replace_once(
        feed,
        "  function mount() {\n    const root = document.querySelector('#socialFeed');\n    if (!root || !token()) return;",
        """  let mounted = false;
  function mount() {
    if (mounted) return;
    const appView = document.querySelector('#appView');
    if (!appView || appView.classList.contains('hidden')) return;
    const root = document.querySelector('#socialFeed');
    if (!root || !token()) return;
    mounted = true;""",
        "montare după autentificare"
    )
    feed = replace_once(
        feed,
        "  document.addEventListener('DOMContentLoaded', mount);\n})();",
        """  document.addEventListener('DOMContentLoaded', () => {
    mount();
    const appView = document.querySelector('#appView');
    if (appView && 'MutationObserver' in window) {
      new MutationObserver(mount).observe(appView, {
        attributes: true,
        attributeFilter: ['class']
      });
    }
  });
})();""",
        "observare autentificare"
    )

# Backup-uri înainte de suprascriere.
for name in ("server.js", "index.html", "profile-feed.js"):
    shutil.copy2(ROOT / name, ROOT / (name + ".backup"))

(ROOT / "server.js").write_text(server, encoding="utf-8")
(ROOT / "index.html").write_text(html, encoding="utf-8")
(ROOT / "profile-feed.js").write_text(feed, encoding="utf-8")

print("Integrarea a fost aplicată.")
print("Fișiere actualizate: server.js, index.html, profile-feed.js")
print("Copii de siguranță: *.backup")
print("Verifică apoi proiectul și fă commit/push în GitHub.")
