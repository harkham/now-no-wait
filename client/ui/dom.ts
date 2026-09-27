// Petits utilitaires DOM : création d'éléments, toasts, modale, infobulles.

type Child = Node | string | number | null | undefined | false | Child[];
type Attrs = Record<string, unknown> | null | undefined;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs?: Attrs, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') el.className = String(v);
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k === 'html') el.innerHTML = String(v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
      else if (k === 'dataset' && typeof v === 'object') Object.assign(el.dataset, v);
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, String(v));
    }
  }
  append(el, children);
  return el;
}

function append(el: Node, children: Child[]) {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    if (Array.isArray(c)) append(el, c);
    else if (c instanceof Node) el.appendChild(c);
    else el.appendChild(document.createTextNode(String(c)));
  }
}

export function svg(markup: string, cls = ''): HTMLElement {
  const span = document.createElement('span');
  span.className = 'svg ' + cls;
  span.style.display = 'inline-flex';
  span.innerHTML = markup;
  return span;
}

export function clear(el: Element) {
  while (el.firstChild) el.removeChild(el.firstChild);
}

// ── Toasts ────────────────────────────────────────────────
let toastRoot: HTMLElement | null = null;

export function toast(msg: string, kind: 'info' | 'warn' | 'good' | 'bad' = 'info', ms = 3200) {
  if (!toastRoot) {
    toastRoot = h('div', { class: 'toasts' });
    document.body.appendChild(toastRoot);
  }
  // Évite les doublons empilés.
  for (const el of toastRoot.children) if ((el as HTMLElement).dataset.msg === msg) el.remove();
  const el = h('div', { class: `toast ${kind}`, dataset: { msg } }, h('span', { class: 'dot' }), msg);
  toastRoot.appendChild(el);
  while (toastRoot.children.length > 4) toastRoot.firstChild!.remove();
  setTimeout(() => {
    el.classList.add('out');
    setTimeout(() => el.remove(), 320);
  }, ms);
}

// ── Modale ────────────────────────────────────────────────
export function modal(content: HTMLElement, opts: { onClose?: () => void; width?: string } = {}): () => void {
  const box = h('div', { class: 'modal panel' }, content);
  if (opts.width) box.style.width = opts.width;
  const back = h('div', { class: 'modal-back' }, box);
  const close = () => {
    back.remove();
    window.removeEventListener('keydown', onKey, true);
    opts.onClose?.();
  };
  const onKey = (e: KeyboardEvent) => {
    // Fenêtres empilées (le wiki sur le menu pause) : Échap ne ferme que celle du dessus.
    if (e.key === 'Escape' && [...document.querySelectorAll('.modal-back')].pop() === back) {
      e.stopPropagation();
      close();
    }
  };
  back.addEventListener('pointerdown', (e) => {
    if (e.target === back) close();
  });
  window.addEventListener('keydown', onKey, true);
  document.body.appendChild(back);
  return close;
}

// ── Infobulles (attribut data-tip) ──────────────────────
let tipEl: HTMLElement | null = null;
export function installTooltips() {
  document.addEventListener('pointerover', (e) => {
    const t = (e.target as HTMLElement).closest?.('[data-tip]') as HTMLElement | null;
    if (!t) {
      tipEl?.remove();
      tipEl = null;
      return;
    }
    if (!tipEl) {
      tipEl = h('div', { class: 'tooltip' });
      document.body.appendChild(tipEl);
    }
    tipEl.innerHTML = t.dataset.tip ?? '';
    const r = t.getBoundingClientRect();
    const tr = tipEl.getBoundingClientRect();
    let x = r.left + r.width / 2 - tr.width / 2;
    let y = r.bottom + 8;
    if (y + tr.height > innerHeight - 8) y = r.top - tr.height - 8;
    x = Math.max(8, Math.min(innerWidth - tr.width - 8, x));
    tipEl.style.left = x + 'px';
    tipEl.style.top = y + 'px';
  });
  const hide = () => {
    tipEl?.remove();
    tipEl = null;
  };
  document.addEventListener('pointerdown', hide, true);
  document.addEventListener('click', hide, true);
  document.addEventListener('keydown', hide, true);
}

export function seg<T extends string | number | boolean>(
  options: { v: T; label: string | Node; tip?: string }[],
  value: T,
  onPick: ((v: T) => void) | null,
): HTMLElement {
  const el = h('div', { class: 'seg' + (onPick ? '' : ' readonly') });
  for (const o of options) {
    const b = h('button', { class: o.v === value ? 'on' : '', disabled: !onPick, 'data-tip': o.tip }, o.label);
    if (onPick) b.addEventListener('click', () => onPick(o.v));
    el.appendChild(b);
  }
  return el;
}
