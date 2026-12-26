/**
 * @file DOM mínimo em memória para os testes de acessibilidade de foco: `innerHTML` vira árvore de nós com atributos,
 * `querySelector(All)` com seletores simples (tag, #id, .classe, [attr], [attr="v"], :not([attr]), :checked, lista com
 * vírgula), foco rastreado em `doc.activeElement` e teclado despachado aos ouvintes de `keydown` do documento.
 * @module tests/helpers/a11y-fake-dom
 */

const VOID = new Set(["input", "br", "img", "hr"]);

/** @param {string} sel Um seletor composto simples. @returns {(n: FakeNode) => boolean} Predicado. */
function compileCompound(sel) {
  const preds = [];
  const tag = /^[a-z][\w-]*/i.exec(sel)?.[0];
  if (tag) preds.push((n) => n.tagName === tag.toLowerCase());
  for (const m of sel.matchAll(/:not\(\[([\w-]+)(?:="([^"]*)")?\]\)/g)) {
    preds.push((n) => !(m[2] === undefined ? n.hasAttribute(m[1]) : n.getAttribute(m[1]) === m[2]));
  }
  const rest = sel.replace(/:not\([^)]*\)/g, "");
  for (const m of rest.matchAll(/\[([\w-]+)(?:="([^"]*)")?\]/g)) {
    preds.push((n) => (m[2] === undefined ? n.hasAttribute(m[1]) : n.getAttribute(m[1]) === m[2]));
  }
  for (const m of rest.matchAll(/#([\w-]+)/g)) preds.push((n) => n.id === m[1]);
  for (const m of rest.matchAll(/\.([\w-]+)/g)) preds.push((n) => n.classes().includes(m[1]));
  if (rest.includes(":checked")) preds.push((n) => n.hasAttribute("checked"));
  return (n) => preds.every((p) => p(n));
}

/** @param {string} selector Seletor com vírgulas e descendentes (vale o último trecho). @returns {(n: FakeNode) => boolean} */
function compile(selector) {
  const alts = selector.split(",").map((s) => compileCompound(s.trim().split(/\s+/).at(-1)));
  return (n) => alts.some((p) => p(n));
}

/** Nó falso. */
export class FakeNode {
  /** @param {FakeDoc} doc Documento dono. @param {string} [tag] Tag. */
  constructor(doc, tag = "div") {
    this.doc = doc;
    this.tagName = tag.toLowerCase();
    this.attrs = {};
    this.dataset = {};
    this.children = [];
    this.parent = null;
    this.hidden = false;
    this.textContent = "";
    this._html = "";
    this.listeners = {};
    this.classList = {
      toggle: (c, on) => {
        const set = new Set(this.classes());
        if (on === undefined ? !set.has(c) : on) set.add(c);
        else set.delete(c);
        this.attrs.class = [...set].join(" ");
      },
      add: (c) => this.classList.toggle(c, true),
      remove: (c) => this.classList.toggle(c, false),
      contains: (c) => this.classes().includes(c),
    };
  }

  /** @returns {string[]} Classes. */
  classes() {
    return String(this.attrs.class || "").split(/\s+/).filter(Boolean);
  }

  /** @param {string} v Classes. */
  set className(v) { this.attrs.class = v; }

  /** @returns {string} Classes. */
  get className() { return this.attrs.class || ""; }

  /** @returns {string} Id. */
  get id() { return this.attrs.id || ""; }

  /** @param {string} v Id. */
  set id(v) { this.attrs.id = v; }

  /** @returns {boolean} O nó está ligado ao `body` do documento (como `Node.isConnected`). */
  get isConnected() {
    for (let n = this; n; n = n.parent) if (n === this.doc.body) return true;
    return false;
  }

  /** @returns {string} HTML atribuído por último. */
  get innerHTML() { return this._html; }

  /** @param {string} html Marcação; vira filhos (tags sem fechamento explícito entram como irmãs, o bastante aqui). */
  set innerHTML(html) {
    this._html = String(html);
    this.children.forEach((c) => { c.parent = null; });
    this.children = [];
    const stack = [this];
    for (const m of this._html.matchAll(/<(\/)?([a-z][\w-]*)((?:\s+[\w:-]+(?:="[^"]*")?)*)\s*\/?>/gi)) {
      const [, closing, tag, attrText] = m;
      if (closing) {
        if (stack.length > 1) stack.pop();
        continue;
      }
      const node = new FakeNode(this.doc, tag);
      for (const a of attrText.matchAll(/\s+([\w:-]+)(?:="([^"]*)")?/g)) node.setAttribute(a[1], a[2] ?? "");
      node.hidden = node.hasAttribute("hidden");
      const parent = stack.at(-1);
      node.parent = parent;
      parent.children.push(node);
      if (!VOID.has(node.tagName) && !m[0].endsWith("/>")) stack.push(node);
    }
  }

  /** @param {string} k Nome. @param {string} v Valor. */
  setAttribute(k, v) {
    this.attrs[k] = String(v);
    if (k.startsWith("data-")) this.dataset[k.slice(5).replace(/-(\w)/g, (_, c) => c.toUpperCase())] = String(v);
  }

  /** @param {string} k Nome. @returns {string|null} Valor. */
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }

  /** @param {string} k Nome. @returns {boolean} Existe. */
  hasAttribute(k) { return k in this.attrs; }

  /** @param {FakeNode} child Filho. @returns {FakeNode} O filho. */
  appendChild(child) {
    child.parent = this;
    this.children.push(child);
    return child;
  }

  /** @param {string} _pos Só `afterend`. @param {string} html Marcação que entra logo depois deste nó. */
  insertAdjacentHTML(_pos, html) {
    const box = new FakeNode(this.doc);
    box.innerHTML = html;
    box.children.forEach((c) => { c.parent = this.parent; });
    this.parent.children.splice(this.parent.children.indexOf(this) + 1, 0, ...box.children);
  }

  /** @returns {FakeNode|null} Primeiro filho. */
  get firstElementChild() { return this.children[0] || null; }

  /** @returns {void} Remove o nó do pai. */
  remove() {
    if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this);
    this.parent = null;
  }

  /** @returns {FakeNode[]} Todos os descendentes em ordem. */
  all() { return this.children.flatMap((c) => [c, ...c.all()]); }

  /** @param {string} sel Seletor. @returns {FakeNode|null} Primeiro que casa. */
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }

  /** @param {string} sel Seletor. @returns {FakeNode[]} Os que casam. */
  querySelectorAll(sel) {
    const pred = compile(sel);
    return this.all().filter(pred);
  }

  /** @param {string} sel Seletor. @returns {FakeNode|null} O próprio nó ou ancestral que casa. */
  closest(sel) {
    const pred = sel === "[hidden]" ? (n) => n.hidden : compile(sel);
    for (let n = this; n; n = n.parent) if (pred(n)) return n;
    return null;
  }

  /** @param {FakeNode} node Nó. @returns {boolean} O nó é este ou descendente. */
  contains(node) {
    for (let n = node; n; n = n.parent) if (n === this) return true;
    return false;
  }

  /** @returns {void} Move o foco do documento para este nó. */
  focus() { this.doc.activeElement = this; }

  /** @param {string} type Evento. @param {Function} fn Ouvinte. */
  addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }

  /** @param {string} type Evento. @param {object} e Evento. */
  emit(type, e) { (this.listeners[type] || []).forEach((fn) => fn(e)); }
}

/** Documento falso. */
export class FakeDoc {
  constructor() {
    this.activeElement = null;
    this.body = new FakeNode(this, "body");
    this.docListeners = [];
    this.winListeners = [];
    this.defaultView = {
      addEventListener: (type, fn) => this.winListeners.push({ type, fn }),
      removeEventListener: (type, fn) => { this.winListeners = this.winListeners.filter((l) => !(l.type === type && l.fn === fn)); },
    };
  }

  /** @param {string} [type] Evento de navegação da janela (`hashchange` por padrão, como no Voltar). @returns {void} */
  navigate(type = "hashchange") { [...this.winListeners].filter((l) => l.type === type).forEach((l) => l.fn({ type })); }

  /** @param {string} tag Tag. @returns {FakeNode} Nó. */
  createElement(tag) { return new FakeNode(this, tag); }

  /** @param {string} id Id. @returns {FakeNode|null} Nó ligado ao body. */
  getElementById(id) { return this.body.all().find((n) => n.id === id) || null; }

  /** @param {string} type Evento. @param {Function} fn Ouvinte. @param {boolean} [capture] Captura. */
  addEventListener(type, fn, capture = false) { this.docListeners.push({ type, fn, capture: Boolean(capture) }); }

  /** @param {string} type Evento. @param {Function} fn Ouvinte. @param {boolean} [capture] Captura. */
  removeEventListener(type, fn, capture = false) {
    this.docListeners = this.docListeners.filter((l) => !(l.type === type && l.fn === fn && l.capture === Boolean(capture)));
  }

  /**
   * Despacha uma tecla aos ouvintes de `keydown` (captura primeiro).
   * @param {string} key Tecla.
   * @param {{shiftKey?: boolean}} [opts] Modificadores.
   * @returns {{defaultPrevented: boolean}} Evento.
   */
  press(key, { shiftKey = false } = {}) {
    const e = { key, shiftKey, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
    const ls = this.docListeners.filter((l) => l.type === "keydown");
    [...ls.filter((l) => l.capture), ...ls.filter((l) => !l.capture)].forEach((l) => l.fn(e));
    return e;
  }
}

/**
 * Instala um documento falso em `globalThis.document` e devolve o restaurador.
 * @returns {{doc: FakeDoc, restore: () => void}}
 */
export function installFakeDoc() {
  const doc = new FakeDoc();
  const prev = globalThis.document;
  globalThis.document = doc;
  return { doc, restore: () => { if (prev === undefined) delete globalThis.document; else globalThis.document = prev; } };
}
