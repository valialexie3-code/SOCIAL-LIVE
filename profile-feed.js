
'use strict';

// SOCIAL LIVE - POSTARI, GALERIE, APRECIERI SI COMENTARII

(() => {
  const token = () => localStorage.getItem('stll_token') || '';

  const headers = () => ({
    Authorization: `Bearer ${token()}`
  });

  const api = async (url, options = {}) => {
    const response = await fetch(url, {
      ...options,
      headers: {
        ...headers(),
        ...(options.headers || {})
      }
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      throw new Error(data.error || 'A apărut o eroare.');
    }

    return data;
  };

  const escapeHtml = value =>
    String(value ?? '').replace(/[&<>"']/g, ch => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    }[ch]));

  async function upload(file, target = 'post') {
    const form = new FormData();

    form.append('file', file);
    form.append('target', target);

    return api('/api/media', {
      method: 'POST',
      body: form
    });
  }

  async function publishPost(body, file) {
    let media = null;

    if (file) {
      media = await upload(file);
    }

    return api('/api/posts', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        body,
        mediaUrl: media?.url || null,
        mediaType: media?.type || null
      })
    });
  }

  function renderPost(post) {
    const media = post.media_url
      ? (
        post.media_type === 'video'
          ? `<video controls playsinline preload="metadata"
                src="${escapeHtml(post.media_url)}"></video>`
          : `<img loading="lazy"
                src="${escapeHtml(post.media_url)}"
                alt="Imagine din postare">`
      )
      : '';

    return `
      <article class="sl-post" data-post="${escapeHtml(post.id)}">

        <div class="sl-post-user">
          <b>${escapeHtml(post.username)}</b>
          <time>${new Date(post.created_at).toLocaleString()}</time>
        </div>

        ${post.body
          ? `<p>${escapeHtml(post.body)}</p>`
          : ''
        }

        ${media}

        <div class="sl-post-actions">
          <button type="button" data-like="${escapeHtml(post.id)}">
            ♡ Apreciază (${Number(post.likes) || 0})
          </button>

          <button type="button" data-comments="${escapeHtml(post.id)}">
            Comentarii (${Number(post.comments) || 0})
          </button>
        </div>

        <div class="sl-comments"
             id="comments-${escapeHtml(post.id)}"></div>

      </article>
    `;
  }

  async function loadFeed(root) {
    root.textContent = 'Se încarcă postările...';

    const data = await api('/api/posts');
    const posts = data.posts || [];

    root.innerHTML = posts.map(renderPost).join('') ||
      '<p>Nu există postări încă. Fii primul care publică!</p>';

    const gallery = document.querySelector('#socialGallery');
    if (gallery) {
      const mediaPosts = posts.filter(post => post.media_url);
      gallery.innerHTML = mediaPosts.map(post => {
        const media = post.media_type === 'video'
          ? '<video controls playsinline preload="metadata" src="' + escapeHtml(post.media_url) + '"></video>'
          : '<img loading="lazy" src="' + escapeHtml(post.media_url) + '" alt="Fotografie publicată">';
        return '<article class="sl-gallery-item">' + media +
          '<small>@' + escapeHtml(post.username) + '</small></article>';
      }).join('') || '<p class="muted">Galeria este goală. Publică prima fotografie sau primul videoclip!</p>';
    }
  }

  async function showComments(postId) {
    const area = document.querySelector(
      `#comments-${CSS.escape(postId)}`
    );

    if (!area) return;

    area.textContent = 'Se încarcă comentariile...';

    const data = await api(`/api/posts/${postId}/comments`);
    const comments = data.comments || [];

    area.innerHTML = `
      <div class="sl-comments-list">
        ${comments.map(comment => `
          <p>
            <b>${escapeHtml(comment.username)}</b>
            ${escapeHtml(comment.body)}
          </p>
        `).join('')}
      </div>

      <form data-comment-form="${escapeHtml(postId)}">
        <input
          name="body"
          maxlength="1000"
          required
          placeholder="Scrie un comentariu..."
        >
        <button type="submit">Trimite</button>
      </form>
    `;
  }

  function mount() {
    const root = document.querySelector('#socialFeed');

    if (!root || !token()) return;

    const form = document.querySelector('#socialPostForm');

    if (form && !form.dataset.socialReady) {
      form.dataset.socialReady = '1';

      form.addEventListener('submit', async event => {
        event.preventDefault();

        const body = form.querySelector('[name="body"]').value.trim();
        const file = form.querySelector('[name="media"]').files[0] || null;
        const button = form.querySelector('button[type="submit"]');

        if (!body && !file) {
          alert('Scrie un mesaj sau alege o fotografie/video.');
          return;
        }

        button.disabled = true;

        try {
          await publishPost(body, file);

          form.reset();

          await loadFeed(root);
        } catch (error) {
          alert(error.message);
        } finally {
          button.disabled = false;
        }
      });
    }

    if (!root.dataset.socialReady) {
      root.dataset.socialReady = '1';

      root.addEventListener('click', async event => {
        const likeButton = event.target.closest('[data-like]');
        const commentsButton = event.target.closest('[data-comments]');

        if (likeButton) {
          const postId = likeButton.dataset.like;

          likeButton.disabled = true;

          try {
            await api(`/api/posts/${postId}/like`, {
              method: 'POST'
            });

            await loadFeed(root);
          } catch (error) {
            alert(error.message);
          } finally {
            likeButton.disabled = false;
          }
        }

        if (commentsButton) {
          try {
            await showComments(commentsButton.dataset.comments);
          } catch (error) {
            alert(error.message);
          }
        }
      });

      root.addEventListener('submit', async event => {
        const commentForm = event.target.closest('[data-comment-form]');

        if (!commentForm) return;

        event.preventDefault();

        const postId = commentForm.dataset.commentForm;
        const body = commentForm.elements.body.value.trim();
        const button = commentForm.querySelector('button');

        if (!body) return;

        button.disabled = true;

        try {
          await api(`/api/posts/${postId}/comments`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json'
            },
            body: JSON.stringify({ body })
          });

          await showComments(postId);
        } catch (error) {
          alert(error.message);
        } finally {
          button.disabled = false;
        }
      });
    }

    loadFeed(root).catch(error => {
      root.textContent = error.message;
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
  mount();

  const appView = document.querySelector('#appView');

  if (appView) {
    new MutationObserver(mount).observe(appView, {
      attributes: true,
      attributeFilter: ['class']
    });
  }
});
})();
