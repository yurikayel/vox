/**
 * @file Aviso flutuante (pilha, tempo por tipo, fechar de verdade, foco) e cartão de estado de página inteira (título,
 * ornamento, uma ação, erro com `role="alert"`) nas telas da Vox: feed, votações, comunidades, mensagens e tag.
 */
import "./setup.js";
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { readCss, ruleBody } from "./helpers/css-contrato.js";
import { buildChain, cascade } from "./helpers/css-cascata.js";
import { contrast, hexOf, resolveTheme } from "./helpers/css-tema.js";
import * as share from "../client/js/share.js";
import { renderStateCard } from "../client/js/shared/state-card.js";
import { renderFeed } from "../client/js/render/feed-chrome.js";
import { renderVoteDashboard } from "../client/js/render/vote.js";
import { renderHome } from "../client/js/render/community-home.js";
import { renderDmList } from "../client/js/render/dm.js";
import { renderTagFeed } from "../client/js/render/tag-polis.js";
import { renderLoading } from "../client/js/render/shell-layout.js";

/** Elemento mínimo com árvore, ouvintes e foco; só o que o aviso usa. */
class El {
  constructor(doc, tag) {
    Object.assign(this, { doc, tag, id: "", className: "", own: "", children: [], parent: null, attrs: {}, listeners: {}, offsetHeight: 50, held: false });
    this.vars = {};
    this.style = { setProperty: (k, v) => { this.vars[k] = v; } };
    const names = () => this.className.split(" ").filter(Boolean);
    this.classList = {
      add: (c) => { this.className = [...new Set([...names(), c])].join(" "); },
      remove: (c) => { this.className = names().filter((n) => n !== c).join(" "); },
      contains: (c) => names().includes(c),
    };
  }
  set textContent(v) { this.own = v; }
  get textContent() { return this.own; }
  get firstChild() { return { textContent: this.own }; }
  setAttribute(k, v) { this.attrs[k] = v; }
  getAttribute(k) { return this.attrs[k] ?? null; }
  hasAttribute(k) { return k in this.attrs; }
  addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
  emit(type, event) { (this.listeners[type] || []).forEach((fn) => fn(event)); }
  appendChild(el) { el.parent = this; this.children.push(el); }
  contains(el) { return el === this || this.children.includes(el); }
  matches() { return this.held; }
  closest(sel) { return sel === "button" && this.tag === "button" ? this : null; }
  focus() { this.doc.activeElement = this; }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this); this.parent = null; }
}

/** Roda `fn` com documento e relógio falsos; `balloons()` lista os avisos do mais novo para o mais velho. */
function withPage(fn) {
  const saved = { document: globalThis.document, env: process.env.NODE_ENV };
  const doc = { activeElement: null, createElement: (tag) => new El(doc, tag) };
  doc.body = new El(doc, "body");
  const inDocument = () => doc.body.children.filter((c) => c.classList.contains("vox-toast"));
  const balloons = () => inDocument().reverse();
  doc.getElementById = (id) => doc.body.children.find((c) => c.id === id) ?? null;
  doc.querySelectorAll = (sel) => (sel === ".vox-toast" ? inDocument() : []);
  doc.querySelector = (sel) => doc.querySelectorAll(sel)[0] ?? null;
  globalThis.document = doc;
  process.env.NODE_ENV = "development";
  mock.timers.enable({ apis: ["setTimeout"] });
  const press = (toast) => {
    const btn = toast.children[0];
    toast.emit("click", { target: btn });
  };
  try {
    fn({ doc, balloons, texts: () => balloons().map((t) => t.own), press, tick: (ms) => { for (let t = 0; t < ms; t += 10) mock.timers.tick(10); } }); // de 10 em 10: o relógio falso não dispara no mesmo passo o que nasce dentro dele
  } finally {
    mock.timers.reset();
    globalThis.document = saved.document;
    process.env.NODE_ENV = saved.env;
  }
}

test("aviso: até três na pilha, o mais novo mais perto da base", () => withPage(({ balloons, texts, tick }) => {
  for (const t of ["um", "dois", "três", "quatro"]) share.showToast(t);
  tick(20);
  assert.deepEqual(texts(), ["quatro", "três", "dois"]);
  assert.deepEqual(balloons().map((t) => t.vars["--toast-shift"]), ["0px", "58px", "116px"], "altura de 50 px mais 8 px entre avisos");
}));

test("aviso: showToast devolve o aviso criado, para quem precisa pôr uma ação nele", () => withPage(({ balloons }) => {
  share.showToast("Erro antigo", "error");
  const mine = share.showToast("Post publicado");
  share.showToast("Chegou depois");
  assert.ok(mine);
  assert.equal(mine, balloons()[1]);
  assert.equal(mine.own, "Post publicado");
}));

test("aviso: na conversa a pilha sobe até ficar acima do compositor, e volta quando ele sai", () => withPage(({ doc, balloons, tick }) => {
  // janela de 800 px, avisos a 12 px da base (linha em 788) e compositor de 721 a 783
  Object.assign(globalThis, { innerHeight: 800, getComputedStyle: () => ({ bottom: "12px" }) });
  const composer = { getBoundingClientRect: () => ({ top: 721, bottom: 783, height: 62 }) };
  const find = doc.querySelector;
  doc.querySelector = (sel) => (sel === ".dm-composer-stack" ? composer : find(sel));
  const floors = () => balloons().map((t) => t.vars["--toast-piso"]);
  try {
    share.showToast("Não deu para guardar a mensagem", "error");
    share.showToast("Outro erro", "error");
    tick(20);
    assert.deepEqual(floors(), ["87px", "87px"], "base em 713: 8 px acima do campo");
    assert.deepEqual(balloons().map((t) => t.vars["--toast-shift"]), ["0px", "58px"]);
    composer.getBoundingClientRect = () => ({ top: 400, bottom: 462, height: 62 });
    share.stackToasts();
    assert.deepEqual(floors(), ["0px", "0px"], "compositor longe da pilha não a empurra");
    composer.getBoundingClientRect = () => ({ top: 850, bottom: 912, height: 62 });
    share.stackToasts();
    assert.deepEqual(floors(), ["0px", "0px"], "compositor abaixo da janela não a empurra");
    composer.getBoundingClientRect = () => ({ top: 0, bottom: 0, height: 0 });
    share.stackToasts();
    assert.deepEqual(floors(), ["0px", "0px"], "compositor fora da tela não a empurra");
  } finally {
    delete globalThis.innerHeight;
    delete globalThis.getComputedStyle;
  }
}));

test("aviso na Mesa: no alto do mapa, um por vez no celular, sem encostar em Carta X e Denunciar", () => {
  const css = readCss("sv-mesa-visual.css");
  const body = ruleBody(css, "body:has(.dungeon-sanctum) .vox-toast");
  assert.match(body, /(?:^|[;\s])top: 8\.875rem/);
  assert.match(body, /bottom: auto/);
  assert.match(body, /--toast-sentido: 1/, "a pilha desce em vez de subir");
  assert.match(ruleBody(readCss("style.css"), ".vox-toast"), /translate: 0 calc\(var\(--toast-sentido, -1\) \* var\(--toast-shift, 0px\)\)/);
  assert.match(css, /@media \(max-width: 47\.99em\) \{\s*body:has\(\.dungeon-sanctum\) \.vox-toast\[data-level\]:not\(\[data-level="0"\]\) \{ display: none; \}/);
});

test("aviso: repetir a mesma mensagem não empilha cópias", () => withPage(({ texts }) => {
  share.showToast("Sem espaço", "error");
  share.showToast("Outro");
  share.showToast("Sem espaço", "error");
  assert.equal(texts().filter((t) => t.includes("Sem espaço")).length, 1);
}));

test("aviso: deu certo sai em 5 s, atenção em 8 s e erro só sai quando a pessoa fecha", () => withPage(({ balloons, press, tick }) => {
  share.showToast("Salvo");
  share.showToast("Cuidado", "warning");
  share.showToast("Falhou", "error");
  const types = () => balloons().map((t) => t.className.split(" ")[1]);
  tick(4900);
  assert.deepEqual(types(), ["error", "warning", "info"]);
  tick(500);
  assert.deepEqual(types(), ["error", "warning"]);
  tick(3000);
  assert.deepEqual(types(), ["error"]);
  tick(120_000);
  assert.deepEqual(types(), ["error"]);
  press(balloons()[0]);
  assert.deepEqual(types(), []);
}));

test("aviso: com o mouse, o dedo ou o foco em cima o tempo não acaba", () => withPage(({ balloons, tick }) => {
  share.showToast("Salvo");
  const toast = balloons()[0];
  toast.held = true;
  tick(20_000);
  assert.equal(balloons().length, 1);
  toast.held = false;
  tick(2000);
  assert.equal(balloons().length, 0);
}));

test("aviso: fechar tira o balão, limpa o texto anunciado e desce o resto da pilha", () => withPage(({ doc, balloons, press, tick }) => {
  share.showToast("Primeiro");
  share.showToast("Segundo");
  tick(60);
  const status = doc.getElementById("vox-toast-status");
  assert.equal(status.textContent, "Segundo");
  press(balloons()[0]);
  assert.equal(status.textContent, "");
  assert.deepEqual(balloons().map((t) => t.vars["--toast-shift"]), ["0px"]);
}));

test("aviso: o × entra na ordem do teclado; aparecer não move o foco e fechar o devolve", () => withPage(({ doc, balloons, press }) => {
  const field = new El(doc, "input");
  field.focus();
  share.showToast("Salvo");
  const toast = balloons()[0];
  const close = toast.children[0];
  assert.equal(doc.activeElement, field);
  assert.notEqual(close.tabIndex, -1);
  assert.equal(close.getAttribute("aria-label"), "Fechar aviso");
  assert.ok(!toast.hasAttribute("aria-hidden"), "botão com foco não pode estar dentro de aria-hidden");
  assert.ok(!toast.hasAttribute("role"), "quem anuncia é a região única, não o balão");
  toast.emit("focusin", { relatedTarget: field });
  close.focus();
  press(toast);
  assert.equal(doc.activeElement, field);
}));

test("aviso no CSS: embaixo, acima da barra, sem cortar o texto e sem animação para quem pediu menos movimento", () => {
  const css = readCss("style.css");
  const body = ruleBody(css, ".vox-toast");
  assert.match(body, /bottom: max\(var\(--toast-bottom\), var\(--toast-piso, 0px\)\)/);
  assert.match(css, /--toast-bottom: calc\(var\(--nav-bottom\) \+ var\(--faixa-h\) \+ 12px\)/);
  assert.doesNotMatch(body, /max-height|overflow: hidden|(?:^|[;\s])top:/);
  const semMedia = css.replace(/@media \(prefers-reduced-motion: no-preference\) \{\s*\.vox-toast \{[^}]*\}\s*\}/, "");
  assert.notEqual(semMedia, css, "a transição mora dentro de prefers-reduced-motion: no-preference");
  assert.doesNotMatch(ruleBody(semMedia, ".vox-toast"), /transition/);
  for (const folha of ["agora.css", "sv-estados.css"]) assert.doesNotMatch(readCss(folha), /\.vox-toast/, `${folha}: o aviso mora em style.css`);
});

test("aviso de erro não herda borda nem margem da classe genérica `.error` (encostava no aviso de cima)", () => {
  const vence = (prop) => cascade(buildChain("html > body > div.vox-toast.error"), [prop])?.value;
  assert.equal(vence("border"), "0");
  assert.equal(vence("margin-bottom"), "0");
});

test("aviso: texto e ícone passam de 4,5:1 sobre o bloco nos dois temas", () => {
  for (const theme of ["dark", "light"]) {
    for (const route of ["attr", "media"]) {
      const tokens = resolveTheme(theme, route);
      const cor = (name) => hexOf(tokens, `var(${name})`);
      for (const tipo of ["ok", "atencao", "erro"]) {
        const fundo = cor(`--sv-aviso-${tipo}-fundo`);
        assert.ok(contrast(cor(`--sv-aviso-${tipo}`), fundo) >= 4.5, `${theme}/${route}: ícone ${tipo}`);
        assert.ok(contrast(cor("--sa-on-surface"), fundo) >= 4.5, `${theme}/${route}: texto ${tipo}`);
      }
    }
  }
});

const PAGE = /class="sv-state sv-state--(\w+) sv-state--page" role="(\w+)"/;
const draw = (fn) => { const main = { innerHTML: "" }; fn(main); return main.innerHTML; };

test("cartão de página: título, ornamento, texto e uma ação; erro é alert, vazio e sem internet são status", () => {
  for (const [kind, role] of [["empty", "status"], ["offline", "status"], ["error", "alert"]]) {
    const html = renderStateCard({ kind, title: "Nada <aqui>", text: "Uma frase.", action: { label: "Ir", data: { a: "b" } } });
    assert.deepEqual([...PAGE.exec(html)].slice(1), [kind, role]);
    assert.match(html, /<h2 class="sv-state-title">Nada &lt;aqui&gt;<\/h2><p class="sv-state-text">Uma frase\.<\/p>/);
    assert.match(html, /class="sv-state-ornament" aria-hidden="true"/);
    assert.doesNotMatch(html, /<svg/);
    assert.equal((html.match(/<button/g) || []).length, 1);
  }
  assert.throws(() => renderStateCard({ kind: "empty", title: "x", link: { label: "Ver", href: "#/" } }), /uma ação só/);
});

test("cartão de página: a ação pode ser uma rota interna, e só interna", () => {
  const html = renderStateCard({ kind: "empty", title: "x", action: { label: "Criar", href: "#/compose/community" } });
  assert.match(html, /<a class="sv-state-action" href="#\/compose\/community">Criar<\/a>/);
  assert.throws(() => renderStateCard({ kind: "empty", title: "x", action: { label: "Criar", href: "https://exemplo.org" } }), /rota interna/);
});

test("sem título o cartão continua como era (subVersus e telas que ainda não mudaram)", () => {
  const html = renderStateCard({ kind: "error", text: "x" });
  assert.match(html, /class="sv-state sv-state--error" role="status"/);
  assert.doesNotMatch(html, /sv-state--page|<h2/);
});

test("todos os feeds vazios têm título e uma ação; com posts na tela a falha segue em linha", () => {
  const feed = (activeFeed, posts, opts) => draw((main) => renderFeed(main, posts, { activeFeed, ...opts }));
  for (const name of ["for-you", "civic", "following", "external", "all"]) {
    const html = feed(name, []);
    const card = html.slice(html.search(PAGE));
    assert.match(card, /<h2 class="sv-state-title">/, name);
    assert.equal((card.match(/class="sv-state-action"/g) || []).length, 1, name);
  }
  assert.equal(PAGE.exec(feed("civic", [], { failure: "error" }))[2], "alert");
  assert.doesNotMatch(feed("for-you", [{ id: "p1", title: "Oi", author: "vx_a" }], { failure: "error" }), /sv-state--page/);
});

test("votações, comunidades, mensagens e tag vazias usam o cartão de página", () => {
  const casos = {
    votacoes: [renderVoteDashboard([]), /href="#\/compose\/proposal\?c=vox"/],
    comunidades: [draw((m) => renderHome(m, [])), /class="sv-state-action" href="#\/compose\/community"/],
    mensagens: [draw((m) => renderDmList(m, [])), /class="sv-state-action" href="#\/people"/],
    busca: [draw((m) => renderDmList(m, [], "", { searchQuery: "<b>" })), /Nenhuma conversa encontrada/],
    tag: [draw((m) => renderTagFeed(m, "bairro", [])), /class="sv-state-action" href="#\/compose\/topic"/],
  };
  for (const [nome, [html, acao]] of Object.entries(casos)) {
    assert.match(html, PAGE, nome);
    assert.match(html, acao, nome);
    assert.doesNotMatch(html, /agora-empty|empty-state/, nome);
  }
});

test("carregando: silhueta do post com role=status, texto para leitor de tela e pulso só sem redução de movimento", () => {
  const html = draw((m) => renderLoading(m, "Buscando <perfil>"));
  assert.match(html, /role="status"/);
  assert.match(html, /<span class="sr-only">Buscando &lt;perfil&gt;<\/span>/);
  assert.equal(((/<div class="skeleton-bar">(.*?)<\/div>/s.exec(html)?.[1] ?? "").match(/<i>/g) || []).length, 5, "cinco marcas da barra de ações");
  const css = readCss("style.css");
  const semMedia = css.replace(/@media \(prefers-reduced-motion: no-preference\) \{\s*\.skeleton-item i \{[^}]*\}\s*\}/, "");
  assert.notEqual(semMedia, css);
  assert.doesNotMatch(ruleBody(semMedia, ".skeleton-item i"), /animation/);
});
