'use strict';

(() => {
  const $ = id => document.getElementById(id);
  let currentUser = null;
  let loaded = false;

  const token = () => localStorage.getItem('stll_token') || '';
  const api = async (url, options = {}) => {
    const headers = { Authorization: 'Bearer ' + token(), ...(options.headers || {}) };
    const response = await fetch(url, { ...options, headers });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'Cererea nu a reușit.');
    return data;
  };

  async function loadProfile() {
    if (!token()) return;
    try {
      const meData = await api('/api/me');
      currentUser = meData.user;
      const data = await api('/api/profile/' + encodeURIComponent(currentUser.id));
      const p = data.profile || {};
      $('slProfileName').textContent = '@' + currentUser.username;
      $('slProfileStats').textContent = (p.posts_count || 0) + ' postări publicate';
      $('slProfileBio').value = p.bio || '';
      $('slAvatarPreview').src = p.avatar_url || '/icon-192.png';
      $('slCoverPreview').style.backgroundImage = p.cover_url
        ? 'url("' + String(p.cover_url).replace(/["\\\\]/g, '') + '")' : 'none';
      loaded = true;
    } catch (error) {
      $('slProfileStatus').textContent = error.message;
    }
  }

  async function uploadImage(file, target) {
    const form = new FormData();
    form.append('file', file);
    form.append('target', target);
    return api('/api/media', { method: 'POST', body: form });
  }

  async function saveBio() {
    $('slProfileStatus').textContent = 'Se salvează profilul...';
    try {
      await api('/api/profile', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bio: $('slProfileBio').value })
      });
      $('slProfileStatus').textContent = 'Profil salvat.';
      await loadProfile();
    } catch (error) {
      $('slProfileStatus').textContent = error.message;
    }
  }

  async function handlePhoto(input, target) {
    const file = input.files && input.files[0];
    if (!file) return;
    $('slProfileStatus').textContent = 'Se încarcă fotografia...';
    try {
      await uploadImage(file, target);
      $('slProfileStatus').textContent = 'Fotografia a fost actualizată.';
      await loadProfile();
    } catch (error) {
      $('slProfileStatus').textContent = error.message;
    } finally {
      input.value = '';
    }
  }

  function mount() {
    if (!token() || loaded) return;
    loadProfile();
  }

  document.addEventListener('DOMContentLoaded', () => {
    $('slSaveProfile')?.addEventListener('click', saveBio);
    $('slAvatarInput')?.addEventListener('change', e => handlePhoto(e.target, 'avatar'));
    $('slCoverInput')?.addEventListener('change', e => handlePhoto(e.target, 'cover'));
    mount();
    const app = $('appView');
    if (app && window.MutationObserver) {
      new MutationObserver(mount).observe(app, { attributes: true, attributeFilter: ['class'] });
    }
    window.addEventListener('storage', () => { loaded = false; mount(); });
  });
})();
