import './style.css';
import config from './config.js';
import { api, upload, loadToken, saveToken, clearToken, hasToken, setAuthLostHandler } from './api.js';
import { takePhoto, pickPhotos } from './photos.js';
import { h, mount, toast, confirmDialog, errorBox } from './ui.js';

// ---- theme from config.js ----
const root = document.documentElement.style;
root.setProperty('--base', config.baseFontPx + 'px');
for (const [k, v] of Object.entries(config.colors)) root.setProperty('--' + k, v);

// ---- weeks (a "week" is the Monday's date, YYYY-MM-DD, local time) ----
const pad = (n) => String(n).padStart(2, '0');
const fmt = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = (s) => new Date(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
function recentWeeks() {
  const d = new Date();
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); // back to Monday
  return Array.from({ length: config.weeksToShow }, (_, i) => {
    const m = new Date(d);
    m.setDate(d.getDate() - 7 * i);
    return fmt(m);
  });
}
const short = (d) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
function weekName(week) {
  const i = recentWeeks().indexOf(week);
  const start = parse(week);
  const end = new Date(start);
  end.setDate(end.getDate() + 6);
  const range = `${short(start)} to ${short(end)}`;
  return (i === 0 ? 'This week' : i === 1 ? 'Last week' : 'Week of ' + short(start)) + ` (${range})`;
}

const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const go = (hash) => (location.hash = hash);

// ---- shared bits ----
const spinner = (t = 'Please wait...') => h('div', { class: 'spinner' }, t);
const topbar = (title, back = '#/home') =>
  h('div', { class: 'topbar' }, h('button', { class: 'btn', onclick: () => go(back) }, '← Back'), h('h1', {}, title));

async function logout() {
  const yes = await confirmDialog({
    title: 'Log out?',
    message: 'You will need your username and password to come back in.',
    yes: 'Yes, log out',
    no: 'No, stay',
  });
  if (!yes) return;
  await clearToken();
  go('#/login');
}
setAuthLostHandler(() => {
  loginNotice = 'Please log in again.';
  go('#/login');
});

// ---- screens ----
let loginNotice = '';

function loginScreen() {
  const user = h('input', { id: 'u', autocomplete: 'username', autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false' });
  const pass = h('input', { id: 'p', type: 'password', autocomplete: 'current-password' });
  const msg = h('div');
  const show = h('button', { class: 'btn btn-plain btn-small', type: 'button', onclick: () => {
    pass.type = pass.type === 'password' ? 'text' : 'password';
    show.textContent = pass.type === 'password' ? 'Show password' : 'Hide password';
  } }, 'Show password');
  const submit = async (e) => {
    e.preventDefault();
    if (!user.value.trim() || !pass.value) return msg.replaceChildren(errorBox('Please type your username and password.'));
    btn.disabled = true;
    btn.textContent = 'Logging in...';
    msg.replaceChildren();
    try {
      const r = await api.login(user.value.trim(), pass.value);
      if (r.user.role !== 'tutor') throw new Error('This app is for tutors. Students please use the student app.');
      await saveToken(r.token);
      go('#/home');
    } catch (err) {
      msg.replaceChildren(errorBox(err.message));
      btn.disabled = false;
      btn.textContent = 'Log in';
    }
  };
  const btn = h('button', { class: 'btn btn-primary', type: 'submit' }, 'Log in');
  mount(
    h('h1', {}, config.appName),
    loginNotice && errorBox(loginNotice),
    h('form', { onsubmit: submit },
      h('label', { for: 'u' }, 'Username'), user,
      h('label', { for: 'p' }, 'Password'), pass,
      h('div', { style: 'margin:10px 0 18px' }, show),
      msg, btn)
  );
  loginNotice = '';
}

function homeScreen() {
  mount(
    h('h1', {}, 'Hello! What would you like to do?'),
    h('button', { class: 'btn btn-primary home-btn', onclick: () => go('#/upload') },
      h('span', { class: 'home-num' }, '1'), 'Send photos of the sheets'),
    h('button', { class: 'btn btn-accent home-btn', onclick: () => go('#/weeks') },
      h('span', { class: 'home-num' }, '2'), 'Check and send the reviews'),
    h('div', { class: 'footer-actions' }, h('button', { class: 'btn btn-plain', onclick: logout }, 'Log out'))
  );
}

// -- 1. upload --
const up = { week: recentWeeks()[0], items: [], busy: false, note: null };
let nextId = 1;

function uploadScreen() {
  const draw = () => {
    const unsent = up.items.filter((i) => i.status !== 'done');
    const allDone = up.items.length > 0 && unsent.length === 0;
    mount(
      topbar('Send photos'),
      h('label', {}, 'Step 1. Which week are these photos for?'),
      recentWeeks().slice(0, 3).map((w) =>
        h('button', { class: `btn choice ${up.week === w ? 'on' : ''}`, disabled: up.busy,
          onclick: () => { up.week = w; draw(); } },
          (up.week === w ? '✔ ' : '') + weekName(w))),
      h('label', {}, 'Step 2. Add photos'),
      h('button', { class: 'btn', disabled: up.busy, onclick: () => add(takePhoto) }, '📷 Take a photo'),
      h('button', { class: 'btn', disabled: up.busy, onclick: () => add(pickPhotos) }, '🖼 Choose from phone'),
      up.note && (up.note.ok ? h('div', { class: 'success' }, up.note.text) : errorBox(up.note.text)),
      up.items.length > 0 && h('label', {}, 'Step 3. Send'),
      up.items.map((it, n) =>
        h('div', { class: 'card photo' },
          h('img', { src: it.url, alt: `Photo ${n + 1}` }),
          h('div', { class: 'info' },
            h('strong', {}, `Photo ${n + 1}`),
            h('div', { class: 'muted' }, {
              queued: 'Waiting to be sent', sending: `Sending... ${it.pct}%`,
              done: '✔ Sent', failed: '✖ Not sent. Tap Send again.' }[it.status]),
            it.status === 'sending' && h('div', { class: 'bar' }, h('div', { style: `width:${it.pct}%` }))),
          !up.busy && it.status !== 'done' &&
            h('button', { class: 'btn btn-small', 'aria-label': `Remove photo ${n + 1}`, onclick: () => {
              URL.revokeObjectURL(it.url);
              up.items = up.items.filter((x) => x !== it);
              draw();
            } }, '✖'))),
      unsent.length > 0 && h('button', { class: 'btn btn-primary', disabled: up.busy, onclick: send },
        up.busy ? 'Sending... please wait' : `Send ${plural(unsent.length, 'photo')}`),
      allDone && h('button', { class: 'btn btn-primary', onclick: () => {
        up.items.forEach((i) => URL.revokeObjectURL(i.url));
        up.items = []; up.note = null;
        go('#/home');
      } }, 'Finished. Go to home')
    );
  };

  async function add(picker) {
    up.note = null;
    try {
      const blobs = await picker();
      for (const blob of blobs) {
        up.items.push({ id: `${Date.now()}-${nextId++}-${Math.random().toString(36).slice(2, 8)}`,
          blob, url: URL.createObjectURL(blob), status: 'queued', pct: 0 });
      }
    } catch (e) {
      up.note = { ok: false, text: e.message };
    }
    draw();
  }

  async function send() {
    const todo = up.items.filter((i) => i.status !== 'done');
    const ok = await confirmDialog({
      title: `Send ${plural(todo.length, 'photo')}?`,
      message: `They will be saved for ${weekName(up.week)}.`,
      yes: 'Yes, send', no: 'No',
    });
    if (!ok) return;
    up.busy = true; up.note = null;
    let sent = 0;
    for (const it of todo) {
      it.status = 'sending'; it.pct = 0; draw();
      const fd = new FormData();
      fd.append('week', up.week);
      fd.append('clientId', it.id); // same id on retry => server never stores a photo twice
      fd.append('photo', it.blob, 'sheet.jpg');
      try {
        await upload('/api/tutor/images', fd, (p) => {
          it.pct = p;
          const bar = document.querySelector('.bar > div');
          if (bar && it.status === 'sending') bar.style.width = p + '%';
        });
        it.status = 'done'; sent++;
      } catch (e) {
        it.status = 'failed';
        // Stop at the first failure: the connection is probably gone. Only unsent photos are retried.
        const left = up.items.filter((i) => i.status !== 'done').length;
        up.note = { ok: false, text: `${e.message} ${plural(sent, 'photo')} sent, ${left} still to send. Tap "Send" to try again; sent photos will not be sent twice.` };
        break;
      }
    }
    up.busy = false;
    if (!up.note) up.note = { ok: true, text: `All photos sent. Thank you! The computer will read them on Friday.` };
    draw();
  }
  draw();
}

// -- 2. weeks list / review list --
async function weeksScreen() {
  mount(topbar('Which week?'), spinner());
  let sum;
  try {
    sum = (await api.summary()).weeks;
  } catch (e) {
    return mount(topbar('Which week?'), errorBox(e.message), h('button', { class: 'btn btn-primary', onclick: weeksScreen }, 'Try again'));
  }
  const by = Object.fromEntries(sum.map((w) => [w.week, w]));
  const list = [...new Set([...recentWeeks(), ...sum.map((w) => w.week)])].sort().reverse();
  mount(
    topbar('Which week?'),
    list.map((w) => {
      const s = by[w] || { photosWaiting: 0, drafts: 0, published: 0 };
      return h('div', { class: 'card tap', onclick: () => go(`#/week/${w}`) },
        h('div', { class: 'name' }, weekName(w)),
        s.drafts > 0 && h('span', { class: 'chip chip-warn' }, `${plural(s.drafts, 'review')} to check`),
        s.published > 0 && h('span', { class: 'chip chip-ok' }, `${s.published} sent ✔`),
        s.photosWaiting > 0 && h('span', { class: 'chip chip-draft' }, `${plural(s.photosWaiting, 'photo')} waiting`),
        !s.drafts && !s.published && !s.photosWaiting && h('div', { class: 'muted' }, 'Nothing yet'));
    })
  );
}

let weekCache = { week: null, reviews: [], students: [] };

async function loadWeek(week) {
  const [r, s] = await Promise.all([api.reviews(week), api.students()]);
  weekCache = { week, reviews: r.reviews, students: s.students };
}

async function weekScreen(week) {
  mount(topbar(weekName(week), '#/weeks'), spinner());
  try {
    await loadWeek(week);
  } catch (e) {
    return mount(topbar('Reviews', '#/weeks'), errorBox(e.message), h('button', { class: 'btn btn-primary', onclick: () => weekScreen(week) }, 'Try again'));
  }
  const drafts = weekCache.reviews.filter((r) => r.status === 'draft');
  const needStudent = drafts.filter((r) => !r.studentUserId).length;
  const needClass = drafts.filter((r) => !r.className?.trim()).length;
  const msg = h('div');

  const publish = async () => {
    const ok = await confirmDialog({
      title: `Send ${plural(drafts.length, 'review')} to students?`,
      message: 'Students will be able to read them straight away. You can still fix mistakes later.',
      yes: 'Yes, send to students', no: 'No, not yet',
    });
    if (!ok) return;
    try {
      const r = await api.publish(week);
      toast(`${plural(r.published, 'review')} sent to students ✔`);
      weekScreen(week);
    } catch (e) {
      msg.replaceChildren(errorBox(e.message));
      window.scrollTo(0, document.body.scrollHeight);
    }
  };

  mount(
    topbar(weekName(week), '#/weeks'),
    weekCache.reviews.length === 0 && h('div', { class: 'info-box' },
      'No reviews here yet. If you sent photos, the computer reads them on Friday. Or add a review yourself below.'),
    needStudent > 0 && h('div', { class: 'info-box' },
      `${plural(needStudent, 'review')} still need a student chosen. Tap the review marked "Choose student".`),
    needClass > 0 && h('div', { class: 'info-box' },
      `${plural(needClass, 'review')} still need a class or grade. Tap the review marked "Add class".`),
    weekCache.reviews.map((r) =>
      h('div', { class: 'card tap', onclick: () => go(`#/edit/${week}/${r.id}`) },
        h('div', { class: 'name' }, r.studentUsername || r.studentName),
        h('div', { class: 'muted' }, r.className ? `Class ${r.className}` : 'No class'),
        h('div', { class: 'preview' }, r.text),
        r.status === 'published' ? h('span', { class: 'chip chip-ok' }, 'Sent ✔') : h('span', { class: 'chip chip-draft' }, 'Not sent yet'),
        !r.studentUserId && h('span', { class: 'chip chip-warn' }, 'Choose student'),
        !r.className?.trim() && h('span', { class: 'chip chip-warn' }, 'Add class'))),
    h('button', { class: 'btn', onclick: () => go(`#/edit/${week}/new`) }, '＋ Add a review I missed'),
    msg,
    drafts.length > 0 && h('button', { class: 'btn btn-primary', onclick: publish }, `Send ${plural(drafts.length, 'review')} to students`)
  );
}

async function editScreen(week, id) {
  const isNew = id === 'new';
  const back = `#/week/${week}`;
  if (weekCache.week !== week || (!isNew && !weekCache.reviews.some((r) => r.id === id))) {
    mount(topbar('Review', back), spinner());
    try { await loadWeek(week); } catch (e) {
      return mount(topbar('Review', back), errorBox(e.message), h('button', { class: 'btn btn-primary', onclick: () => editScreen(week, id) }, 'Try again'));
    }
  }
  const r = isNew ? { studentUsername: '', className: '', text: '', studentUserId: '' } : weekCache.reviews.find((x) => x.id === id);
  if (!r) return go(back);

  const username = h('input', { id: 'n', value: r.studentUsername || '', autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false' });
  const cls = h('input', { id: 'c', value: r.className });
  const acct = h('select', { id: 'a' },
    h('option', { value: '' }, '— Choose student —'),
    weekCache.students.map((s) => h('option', { value: s.id, selected: s.id === r.studentUserId }, `${s.name} (@${s.username})`)));
  acct.addEventListener('change', () => {
    const selected = weekCache.students.find((s) => s.id === acct.value);
    if (selected) username.value = selected.username;
  });
  const text = h('textarea', { id: 't' }, r.text);
  text.value = r.text;
  const msg = h('div');
  const body = () => ({ week, studentUsername: username.value, className: cls.value, text: text.value, studentUserId: acct.value || null });

  const save = async () => {
    msg.replaceChildren();
    save_btn.disabled = true;
    try {
      if (isNew) await api.createReview(body());
      else await api.updateReview(id, body());
      weekCache.week = null; // force reload
      toast('Saved ✔');
      go(back);
    } catch (e) {
      msg.replaceChildren(errorBox(e.message));
      save_btn.disabled = false;
    }
  };
  const del = async () => {
    const ok = await confirmDialog({
      title: 'Delete this review?', message: `${r.studentUsername || 'This student'}'s review will be removed for good.`,
      yes: 'Yes, delete it', no: 'No, keep it', danger: true });
    if (!ok) return;
    try { await api.deleteReview(id); weekCache.week = null; toast('Deleted'); go(back); }
    catch (e) { msg.replaceChildren(errorBox(e.message)); }
  };
  const save_btn = h('button', { class: 'btn btn-primary', onclick: save }, 'Save');

  mount(
    topbar(isNew ? 'New review' : 'Check review', back),
    h('label', { for: 'n' }, 'Student username (as written on the sheet)'), username,
    h('label', { for: 'c' }, 'Class / grade (for example 8 or 12)'), cls,
    h('label', { for: 'a' }, 'Student account (who will see it)'), acct,
    h('label', { for: 't' }, 'Review'), text,
    msg,
    h('div', { style: 'margin-top:18px' }, save_btn,
      !isNew && h('button', { class: 'btn btn-danger', onclick: del }, 'Delete this review'))
  );
}

// ---- router ----
async function route() {
  const [, page, a, b] = location.hash.split('/');
  if (!hasToken() && page !== 'login') return go('#/login');
  switch (page) {
    case 'login': return loginScreen();
    case 'upload': return uploadScreen();
    case 'weeks': return weeksScreen();
    case 'week': return weekScreen(a);
    case 'edit': return editScreen(a, b);
    default: return homeScreen();
  }
}
window.addEventListener('hashchange', route);
loadToken().then(() => {
  if (!location.hash) location.hash = hasToken() ? '#/home' : '#/login';
  route();
});
