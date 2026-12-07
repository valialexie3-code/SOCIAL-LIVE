// FRONTEND simplu pentru profil, galerie, postări și comentarii.
// Include acest script în index.html, înainte de </body>:
// <script src="/profile-feed.js"></script>
// Necesită ca aplicația existentă să păstreze tokenul în localStorage
// sub cheia stll_token (așa cum face app.js actual).

(() => {
  const token = () => localStorage.getItem('stll_token') || '';
  const headers = () => ({ Authorization: `Bearer ${token()}` });
  const api = async (url, options = {}) => {
    const response = await fetch(url, {
      ...options,
      headers: { ...headers(), ...(options.headers || {}) }
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'A apărut o eroare.');
    return data;
  };

  const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, ch => ({
    '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
  }[ch]));

  async function upload(file, target = 'post') {
    const form = new FormData();
    form.append('file', file);
    form.append('target', target);
    const data = await api('/api/media', { method: 'POST', body: form, headers: {} });
    return data;
  }

  async function publishPost(body, file) {
    let media = null;
    if (file) media = await upload(file);
    return api('/api/posts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        body,
        mediaUrl: media?.url || null,
        mediaType: media?.type || null
      })
    });
  }

  function renderPost(post) {
    const media = post.media_url
      ? (post.media_type === 'video'
        ? `<video controls playsinline preload="metadata" src="${escapeHtml(post.media_url)}"></video>`
        : `<img loading="lazy" src="${escapeHtml(post.media_url)}" alt="Imagine din postare">`)
      : '';
    return `<article class="sl-post" data-post="${escapeHtml(post.id)}">
      <div class="sl-post-user"><b>${escapeHtml(post.username)}</b><time>${new Date(post.created_at).toLocaleString()}</time></div>
      ${post.body ? `<p>${escapeHtml(post.body)}</p>` : ''}
      ${media}
      <div class="sl-post-actions">
        <button type="button" data-like="${escapeHtml(post.id)}">♡ Apreciază (${post.likes})</button>
        <button type="button" data-comments="${escapeHtml(post.id)}">Comentarii (${post.comments})</button>
      </div>
      <div class="sl-comments" id="comments-${escapeHtml(post.id)}"></div>
    </article>`;
  }

  async function loadFeed(root) {
    const { posts } = await api('/api/posts');
    root.innerHTML = posts.map(renderPost).join('') || '<p>Nu există postări încă. Fii primul!</p>';
  }

  function mount() {
    const root = document.querySelector('#socialFeed');
    if (!root || !token()) return;

    const form = document.querySelector('#socialPostForm');
    if (form) form.addEventListener('submit', async event => {
      event.preventDefault();
      const body = form.querySelector('[name="body"]').value.trim();
      const file = form.querySelector('[name="media"]').files[0] || null;
      const button = form.querySelector('button[type="submit"]');
      button.disabled = true;
      try {
        await publishPost(body, file);
        form.reset();
        await loadFeed(root);
      } catch (e) { alert(e.message); }
      finally { button.disabled = false; }
    });

    root.addEventListener('click', async event => {
      const likeId = event.target.closest('[data-like]')?.dataset.like;
      const commentsId = event.target.closest('[data-comments]')?.dataset.comments;
      if (likeId) {
        try { await api(`/api/posts/${likeId}/like`, { method: 'POST' }); await loadFeed(root); }
        catch (e) { alert(e.message); }
      }
      if (commentsId) {
        const area = document.querySelector(`#comments-${CSS.escape(commentsId)}`);
        try {
          const { comments } = await api(`/api/posts/${commentsId}/comments`);
          area.innerHTML = comments.map(c => `<p><b>${escapeHtml(c.username)}</b> ${escapeHtml(c.body)}</p>`).join('') +
            `<form data-comment-form="${escapeHtml(commentsId)}"><input name="body" maxlength="1000" required placeholder="Scrie un comentariu"><button>Trimite</button></form>`;
        } catch (e) { alert(e.message); }
      }
    });

    root.addEventListener('submit', async event => {
      const form = event.target.closest('[data-comment-form]');
      if (!form) return;
      event.preventDefault();
      const id = form.dataset.commentForm;
      const body = form.elements.body.value.trim();
      try {
        await api(`/api/posts/${id}/comments`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ body })
        });
        const { comments } = await api(`/api/posts/${id}/comments`);
        form.parentElement.innerHTML = comments.map(c =>
          `<p><b>${escapeHtml(c.username)}</b> ${escapeHtml(c.body)}</p>`
        ).join('');
      } catch (e) { alert(e.message); }
    });

    loadFeed(root).catch(e => { root.textContent = e.message; });
  }

  document.addEventListener('DOMContentLoaded', mount);
})();
