// Tiny DOM helpers. Text is always inserted as text nodes, never as HTML.
export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'value' || k === 'disabled' || k === 'selected') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  const append = (kid) => {
    if (kid == null || kid === false) return;
    if (Array.isArray(kid)) return kid.forEach(append);
    el.appendChild(
      typeof kid === 'object' && typeof kid.nodeType === 'number'
        ? kid
        : document.createTextNode(String(kid))
    );
  };
  kids.forEach(append);
  return el;
}

export const mount = (...nodes) => {
  document.getElementById('app').replaceChildren(...nodes);
  window.scrollTo(0, 0);
};

export function toast(message) {
  const t = h('div', { class: 'toast', role: 'status' }, message);
  document.body.append(t);
  setTimeout(() => t.remove(), 3500);
}

// Big Yes/No dialog. Resolves true/false.
export function confirmDialog({ title, message, yes = 'Yes', no = 'No', danger = false }) {
  return new Promise((resolve) => {
    const done = (v) => {
      overlay.remove();
      resolve(v);
    };
    const overlay = h(
      'div',
      { class: 'overlay', role: 'dialog', 'aria-modal': 'true' },
      h(
        'div',
        { class: 'dialog' },
        h('h2', {}, title),
        message && h('p', {}, message),
        h('button', { class: `btn ${danger ? 'btn-danger' : 'btn-primary'}`, onclick: () => done(true) }, yes),
        h('button', { class: 'btn btn-plain', onclick: () => done(false) }, no)
      )
    );
    document.body.append(overlay);
  });
}

export const errorBox = (msg) => h('div', { class: 'error', role: 'alert' }, msg);
