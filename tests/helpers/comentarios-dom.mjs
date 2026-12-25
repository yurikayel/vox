/**
 * @file DOM de mentira com o que os comentários usam a mais.
 */
import { FakeElement } from "./cov-t6-dom.mjs";

/** Completa o DOM de mentira com o que os comentários usam: `dataset` gravável, troca de nó e inserção depois. */
export function completeFakeDom() {
  const proto = FakeElement.prototype;
  const kebab = (k) => `data-${k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;
  Object.defineProperty(proto, "dataset", {
    get() {
      return new Proxy(this, {
        get: (el, k) => (typeof k === "string" ? el.getAttribute(kebab(k)) ?? undefined : undefined),
        set: (el, k, v) => { el.setAttribute(kebab(k), v); return true; },
        deleteProperty: (el, k) => { el.removeAttribute(kebab(k)); return true; },
      });
    },
  });
  const outer = Object.getOwnPropertyDescriptor(proto, "outerHTML").get;
  const swap = (el, nodes) => {
    const { parent } = el;
    const at = parent.children.indexOf(el);
    nodes.forEach((n) => { n.parent?.removeChild(n); n.parent = parent; });
    parent.children.splice(at, 1, ...nodes);
    el.parent = null;
  };
  const parse = (html, doc) => { const box = new FakeElement("div", doc); box.innerHTML = html; return [...box.children]; };
  Object.defineProperty(proto, "outerHTML", { get: outer, set(html) { swap(this, parse(html, this.ownerDocument)); } });
  proto.replaceWith = function replaceWith(...nodes) { swap(this, nodes); };
  Object.defineProperty(proto, "isConnected", { get() { return this.ownerDocument?.contains(this) ?? false; } });
  const insert = proto.insertAdjacentHTML;
  proto.insertAdjacentHTML = function insertAdjacentHTML(where, html) {
    if (where !== "afterend") return insert.call(this, where, html);
    const nodes = parse(html, this.ownerDocument);
    nodes.forEach((n) => { n.parent = this.parent; });
    this.parent.children.splice(this.parent.children.indexOf(this) + 1, 0, ...nodes);
    return undefined;
  };
}
