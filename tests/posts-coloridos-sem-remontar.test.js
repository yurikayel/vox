/**
 * @file Botão "Posts coloridos": pinta ou limpa os cartões já na tela sem remontar a rota (nenhum `hashchange`), para
 * não apagar o texto em edição em `#/compose/...` nem em outro formulário.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { renderPostItem } from "../client/js/render/feed-post-item.js";
import { attachPostsColoridosToggle } from "../client/js/render/shell-chrome.js";
import { chaveDaCor, renderPostCorHtml } from "../client/js/render/util.js";

const POST = { id: "p1", title: "Oi", body: "Mutirão sábado.", author: "addr_ana_01", authorDisplay: "Ana", ts: 1700000000000 };

/** Cartão falso, já na tela, com a chave de cor que o HTML do cartão traz. */
function cartao(chave) {
  const classes = new Set(["post"]);
  const card = {
    dataset: { corAutor: chave },
    camadas: [],
    classList: { toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)), contains: (c) => classes.has(c) },
    insertAdjacentHTML: (onde, html) => { assert.equal(onde, "afterbegin"); card.camadas.push(html); },
    querySelector: (sel) => (sel === ":scope > .post-cor" && card.camadas.length ? { remove: () => card.camadas.pop() } : null),
  };
  return card;
}

/** Botão ligado numa página falsa com os cartões dados; devolve o clique e os eventos que a janela recebeu. */
function pagina(cards) {
  let clique;
  const attrs = {};
  const btn = { dataset: {}, addEventListener: (_t, fn) => { clique = fn; }, setAttribute: (k, v) => { attrs[k] = v; } };
  const eventos = [];
  globalThis.document = {
    documentElement: { setAttribute() {}, removeAttribute() {} },
    getElementById: (id) => (id === "posts-coloridos-toggle" ? btn : null),
    querySelectorAll: (sel) => { assert.equal(sel, "article.post[data-cor-autor]"); return cards; },
  };
  globalThis.window = { localStorage, dispatchEvent: (ev) => eventos.push(ev.type) };
  globalThis.HashChangeEvent ??= class extends Event {};
  attachPostsColoridosToggle();
  return { clica: () => clique(), eventos, attrs };
}

test("ligar pinta os cartões da tela e desligar os limpa, sem disparar hashchange", (t) => {
  const { document: doc, window: win } = globalThis;
  t.after(() => { Object.assign(globalThis, { document: doc, window: win }); localStorage.clear(); });
  localStorage.clear();
  const card = cartao(chaveDaCor(POST));
  const p = pagina([card]);
  p.clica();
  assert.deepEqual(card.camadas, [renderPostCorHtml(POST, true)], "a mesma camada que o feed desenharia");
  assert.equal(card.classList.contains("post-colorido"), true);
  assert.equal(p.attrs["aria-pressed"], "true");
  p.clica();
  assert.deepEqual(card.camadas, []);
  assert.equal(card.classList.contains("post-colorido"), false);
  assert.deepEqual(p.eventos, [], "a rota não é remontada");
});

test("o cartão leva a chave da cor com o ajuste ligado ou desligado, em texto e em foto", () => {
  for (const post of [POST, { ...POST, image: "data:image/png;base64,iVBORw0KGgo=" }]) {
    for (const colorido of [true, false]) assert.match(renderPostItem(post, { colorido }), /<article [^>]*data-cor-autor="addr_ana_01"/);
  }
});
