import './style.css';
import config from './config.js';
import { api, loadToken, saveToken, clearToken, hasToken, setAuthLostHandler } from './api.js';
import { h, mount, confirmDialog, errorBox } from './ui.js';

const root = document.documentElement.style;
root.setProperty('--base', config.baseFontPx + 'px');
for (const [k, v] of Object.entries(config.colors)) root.setProperty('--' + k, v);

let loginNotice = '';
setAuthLostHandler(() => {
  loginNotice = 'Please log in again.';
  loginScreen();
});

function loginScreen() {
  const user = h('input', { id: 'u', autocomplete: 'username', autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false' });
  const pass = h('input', { id: 'p', type: 'password', autocomplete: 'current-password' });
  const msg = h('div');
  const btn = h('button', { class: 'btn', type: 'submit' }, 'Log in');
  const submit = async (e) => {
    e.preventDefault();
    if (!user.value.trim() || !pass.value) return msg.replaceChildren(errorBox('Please type your username and password.'));
    btn.disabled = true;
    btn.textContent = 'Logging in...';
    msg.replaceChildren();
    try {
      const r = await api.login(user.value.trim(), pass.value);
      if (r.user.role !== 'student') throw new Error('This app is for students. Tutors please use the tutor app.');
      await saveToken(r.token);
      feedScreen();
    } catch (err) {
      msg.replaceChildren(errorBox(err.message));
      btn.disabled = false;
      btn.textContent = 'Log in';
    }
  };
  mount(
    h('div', { class: 'login' },
      h('h1', {}, config.appName),
      loginNotice && errorBox(loginNotice),
      h('form', { onsubmit: submit },
        h('label', { for: 'u' }, 'Username'), user,
        h('label', { for: 'p' }, 'Password'), pass,
        msg,
        h('div', { style: 'margin-top:20px' }, btn)))
  );
  loginNotice = '';
}

const initials = (n) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || '?';
const weekLabel = (w) => {
  const d = new Date(+w.slice(0, 4), +w.slice(5, 7) - 1, +w.slice(8, 10));
  const e = new Date(d);
  e.setDate(e.getDate() + 6);
  const f = (x, y) => x.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(y ? { year: 'numeric' } : {}) });
  return `Week of ${f(d)} to ${f(e, true)}`;
};

function post(r) {
  return h('article', { class: 'post' },
    h('div', { class: 'post-head' },
      h('div', { class: 'avatar' }, initials(r.studentName)),
      h('div', {}, h('div', { class: 'who' }, r.className || 'Weekly review'), h('div', { class: 'when' }, weekLabel(r.week)))),
    h('div', { class: 'post-body' }, r.text));
}

function feedScreen() {
  const list = h('div');
  const status = h('div', { class: 'status' });
  const ptr = h('div', { class: 'ptr' });
  const sentinel = h('div', { style: 'height:1px' });
  let items = []; // newest first
  let hasMore = true;
  let busy = false;

  const header = h('div', { class: 'header' },
    h('span', { class: 'logo' }, config.appName),
    h('button', { onclick: async () => {
      if (await confirmDialog({ title: 'Log out?', message: 'You will need your username and password to come back in.', yes: 'Yes, log out', no: 'No' })) {
        await clearToken();
        loginScreen();
      }
    } }, 'Log out'));
  mount(header, ptr, list, status, sentinel);

  const showEmpty = () => items.length === 0 && !busy &&
    status.replaceChildren(h('div', { class: 'empty' }, h('div', { class: 'big' }, '📖'),
      h('p', {}, 'No reviews yet.'), h('p', {}, 'When your tutor sends one, it will appear here. Pull down to check.')));

  const fail = (e, retry) => {
    status.replaceChildren(errorBox(e.message), h('button', { class: 'btn', onclick: retry }, 'Try again'));
  };

  async function loadOlder() {
    if (busy || !hasMore) return;
    busy = true;
    status.textContent = 'Loading...';
    try {
      const params = items.length ? { before: items[items.length - 1].cursor } : {};
      const r = await api.feed(params);
      items.push(...r.items);
      list.append(...r.items.map(post));
      hasMore = r.hasMore;
      busy = false;
      status.textContent = hasMore ? '' : items.length ? 'You are all caught up ✔' : '';
      showEmpty();
    } catch (e) {
      busy = false;
      fail(e, loadOlder);
    }
  }

  async function refresh() {
    if (busy) return;
    busy = true;
    try {
      // Fetch everything newer than the top post; if feed is empty, start from scratch.
      const r = await api.feed(items.length ? { after: items[0].cursor } : {});
      if (items.length) {
        items.unshift(...r.items);
        list.prepend(...r.items.map(post));
      } else {
        items = r.items;
        list.replaceChildren(...r.items.map(post));
        hasMore = r.hasMore;
        status.textContent = hasMore ? '' : items.length ? 'You are all caught up ✔' : '';
      }
      busy = false;
      showEmpty();
      if (items.length && r.items.length === 0) ptr.textContent = '';
    } catch (e) {
      busy = false;
      status.replaceChildren(errorBox(e.message));
    }
  }

  // Infinite scroll: load older weeks when the bottom comes near.
  new IntersectionObserver((en) => en[0].isIntersecting && loadOlder(), { rootMargin: '400px' }).observe(sentinel);

  // Pull to refresh (touch only, when already at the very top).
  let startY = null;
  const stop = config.pullToRefreshPx;
  document.addEventListener('touchstart', (e) => { startY = window.scrollY <= 0 ? e.touches[0].clientY : null; }, { passive: true });
  document.addEventListener('touchmove', (e) => {
    if (startY == null) return;
    const dy = e.touches[0].clientY - startY;
    if (dy > 0) {
      ptr.style.height = Math.min(dy / 2, stop) + 'px';
      ptr.textContent = dy / 2 >= stop * 0.9 ? 'Release to refresh' : 'Pull down to refresh';
    }
  }, { passive: true });
  document.addEventListener('touchend', async () => {
    if (startY == null) return;
    const ready = parseFloat(ptr.style.height) >= stop * 0.9;
    startY = null;
    if (ready) {
      ptr.textContent = 'Refreshing...';
      await refresh();
    }
    ptr.style.height = '0';
    ptr.textContent = '';
  });
}

loadToken().then(() => (hasToken() ? feedScreen() : loginScreen()));
