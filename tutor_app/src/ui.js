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
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

export const mount = (...nodes) => {
  const children = [];
  const append = (node) => {
    if (node == null || node === false) return;
    if (Array.isArray(node)) return node.forEach(append);
    children.push(node);
  };
  nodes.forEach(append);
  document.getElementById('app').replaceChildren(...children);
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
