/**
 * @file Menu ⋯ único do cartão de post (folha de baixo): ordem e visibilidade das ações por tipo de post e por quem lê,
 * abrir/fechar, foco preso e devolvido ao ⋯, Esc, véu, fundo `inert`, Enviar pelo caminho único e o portão de quem não
 * entrou. Usa o DOM de mentira de `helpers/cov-t6-dom.mjs`.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { installFakeDom, mount, click, captureToasts } from "./helpers/cov-t6-dom.mjs";
import { waitUntil } from "./helpers/wait-until.js";

const doc = installFakeDom();
const toasts = captureToasts(doc);
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "client");

const menu = await import("../client/js/app/post-more-menu.js");
const actions = await import("../client/js/app/post-more-actions.js");
const moderation = await import("../client/js/moderation.js");
const readFirst = await import("../client/js/app/read-first.js");
const { explodeDispatch } = await import("../client/js/app/lazy-module.js");
const render = await import("../client/js/render.js");

let entered = true;
menu.attachPostMoreMenuHandlers({ hasEntered: () => entered });

const sheet = () => doc.getElementById("post-more-sheet");
const isOpen = () => Boolean(sheet()?.classList.contains("is-open"));
const BASE = { postId: "u1", authorRoute: "vx_a", entered: true, isOwn: false, canEdit: false, isExternal: false, pix: "", hasImage: false };
const main = (ctx) => actions.postMenuItems({ ...BASE, ...ctx }).filter((i) => i.group === "main").map((i) => i.action);
const more = (ctx) => actions.postMenuItems({ ...BASE, ...ctx }).filter((i) => i.group === "more").map((i) => i.action);

/** Cartão com o ⋯ de um post; o clique abre a folha. */
function card(id, attrs = "") {
  const el = mount(doc, `<article class="post"><p class="post-body">Texto ${id}</p><button class="btn-post-more-menu" data-post-id="${id}" data-author-route="vx_a" data-title="T ${id}" ${attrs}></button></article>`);
  return { el, btn: el.querySelector(".btn-post-more-menu") };
}

const key = (k, extra = {}) => doc.dispatchEvent({ type: "keydown", key: k, ...extra });

test("ordem das ações: post de outra pessoa (Denunciar por último, em vermelho)", () => {
  assert.deepEqual(main({}), ["share", "save", "star", "copy-link", "blur-post", "quarantine", "report"]);
  assert.deepEqual(main({ pix: "chave" }), ["share", "save", "star", "zap", "copy-link", "blur-post", "quarantine", "report"]);
  const items = actions.postMenuItems({ ...BASE });
  assert.equal(items.filter((i) => i.danger).map((i) => i.action).join(), "report");
  assert.equal(items.find((i) => i.group === "main" && i.danger), items.filter((i) => i.group === "main").at(-1));
});

test("ordem das ações: post próprio (Editar primeiro, Apagar por último, sem Denunciar nem Apoiar)", () => {
  const own = { isOwn: true, canEdit: true, pix: "chave" };
  assert.deepEqual(main(own), ["edit", "share", "save", "star", "copy-link", "blur-post", "quarantine", "delete"]);
  assert.deepEqual(more({ ...own, hasImage: true }), ["copy-md", "listen", "qr", "about", "goto", "tag"]);
  assert.equal(actions.postMenuItems({ ...BASE, ...own }).find((i) => i.action === "delete").danger, true);
});

test("ordem das ações: post externo ganha Citar e debater em primeiro", () => {
  assert.deepEqual(main({ isExternal: true }), ["quote", "share", "save", "star", "copy-link", "blur-post", "quarantine", "report"]);
});

test("visitante sem conta: só o que um visitante pode (sem estrela, citar, editar, apagar nem mediação)", () => {
  const v = { entered: false };
  assert.deepEqual(main(v), ["share", "save", "copy-link", "blur-post", "quarantine", "report"]);
  assert.deepEqual(main({ ...v, isExternal: true, canEdit: true, isOwn: true }), ["share", "save", "copy-link", "blur-post", "quarantine"]);
  assert.deepEqual(more(v), ["copy-md", "listen", "qr", "about", "goto"]);
  assert.deepEqual(more({ entered: true }), ["copy-md", "listen", "qr", "about", "goto", "mediation"]);
});

test("no máximo 8 itens no grupo principal em qualquer combinação de post e leitor", () => {
  for (const mask of Array.from({ length: 64 }, (_, i) => i)) {
    const ctx = { entered: Boolean(mask & 1), isOwn: Boolean(mask & 2), canEdit: Boolean(mask & 2) && Boolean(mask & 4), isExternal: Boolean(mask & 8), pix: mask & 16 ? "p" : "", hasImage: Boolean(mask & 32) };
    assert.ok(main(ctx).length <= 8, `combinação ${mask}: ${main(ctx).join()}`);
  }
});

test("rótulos seguem o estado local (Salvar, Estrela, Borrar, Quarentena)", () => {
  const label = (a, id) => actions.postMenuItems({ ...BASE, postId: id }).find((i) => i.action === a).label;
  assert.equal(label("save", "u_lab"), "Salvar");
  assert.equal(label("star", "u_lab"), "Dar estrela");
  assert.equal(label("blur-post", "u_lab"), "Borrar só aqui");
  assert.equal(label("quarantine", "u_lab"), moderation.QUARANTINE_ACTION_LABEL);
  moderation.blurPostLocally("u_lab");
  moderation.quarantinePost("u_lab");
  assert.equal(label("blur-post", "u_lab"), "Mostrar novamente");
  assert.equal(label("quarantine", "u_lab"), "Tirar da quarentena local");
  moderation.unblurPostLocally("u_lab");
  moderation.unquarantinePost("u_lab");
});

test("abrir: role=dialog com rótulo, aria-modal, foco no primeiro item e ícones de traço decorativos", () => {
  const { btn } = card("a1");
  click(btn);
  const el = sheet();
  assert.equal(isOpen(), true);
  assert.equal(el.getAttribute("role"), "dialog");
  assert.equal(el.getAttribute("aria-modal"), "true");
  assert.equal(el.getAttribute("aria-label"), "Mais opções da publicação");
  assert.equal(doc.activeElement.dataset.action, "share");
  const svgs = el.querySelectorAll("svg");
  assert.ok(svgs.length >= 8);
  for (const svg of svgs) {
    assert.equal(svg.getAttribute("aria-hidden"), "true");
    assert.equal(svg.getAttribute("fill"), "none");
    assert.equal(svg.getAttribute("stroke"), "currentColor");
  }
  assert.equal(el.querySelector(".post-more-sheet-close").getAttribute("aria-label"), "Fechar");
  menu.closePostMoreMenu();
});

test("alvos de toque: item, Fechar e ⋯ têm 44 px no CSS", () => {
  const css = fs.readFileSync(path.join(root, "css/style.css"), "utf8").replace(/\r\n/g, "\n");
  const rule = (sel) => new RegExp(`(?:\\n\\n|\\*/\\n)${sel.replace(/[.#]/g, "\\$&")} \\{([^}]*)\\}`).exec(css)?.[1] ?? "";
  assert.match(rule(".post-more-sheet-item"), /min-height:\s*44px/);
  assert.match(rule(".post-more-sheet-close"), /width:\s*44px/);
  assert.match(rule(".post-more-sheet-close"), /min-height:\s*44px/);
  assert.match(rule(".post-toolbar .btn-post-more-menu"), /min-height:\s*44px/);
});

test("Esc fecha e o foco volta ao ⋯; outra tecla não fecha", () => {
  const { btn } = card("a2");
  click(btn);
  key("Enter");
  assert.equal(isOpen(), true);
  const ev = key("Escape");
  assert.equal(isOpen(), false);
  assert.equal(ev.defaultPrevented, true);
  assert.equal(doc.activeElement, btn);
});

test("toque no véu fecha e devolve o foco; toque no painel não fecha; Fechar fecha", () => {
  const { btn } = card("a3");
  click(btn);
  click(sheet().querySelector(".post-more-sheet-panel"));
  assert.equal(isOpen(), true);
  click(sheet());
  assert.equal(isOpen(), false);
  assert.equal(doc.activeElement, btn);
  click(btn);
  click(sheet().querySelector(".post-more-sheet-close"));
  assert.equal(isOpen(), false);
  assert.equal(doc.activeElement, btn);
});

test("foco preso: Tab no último volta ao primeiro e Shift+Tab no primeiro vai ao último", () => {
  const { btn } = card("a4");
  click(btn);
  const focusables = [...sheet().querySelectorAll("button")].filter((b) => !b.closest("[hidden]"));
  const first = focusables[0];
  const last = focusables.at(-1);
  assert.equal(first.getAttribute("aria-label"), "Fechar");
  assert.equal(last.dataset.action, "more");
  last.focus();
  key("Tab");
  assert.equal(doc.activeElement, first);
  key("Tab", { shiftKey: true });
  assert.equal(doc.activeElement, last);
  menu.closePostMoreMenu();
});

test("fundo inert enquanto aberto; volta ao fechar sem tirar o inert que já existia", () => {
  const outro = mount(doc, `<div id="resto">resto da página</div>`);
  const jaInerte = mount(doc, `<div id="ja" inert>já inerte</div>`);
  const { btn } = card("a5");
  click(btn);
  assert.equal(outro.hasAttribute("inert"), true, "a página atrás fica inert");
  assert.equal(btn.closest("article").hasAttribute("inert"), true);
  assert.equal(sheet().hasAttribute("inert"), false, "a folha em si não");
  menu.closePostMoreMenu();
  assert.equal(outro.hasAttribute("inert"), false);
  assert.equal(btn.closest("article").hasAttribute("inert"), false);
  assert.equal(jaInerte.hasAttribute("inert"), true, "o inert alheio fica como estava");
});

test("Mais… mostra o segundo grupo e Voltar traz o primeiro; Esc fecha de qualquer um", () => {
  const { btn } = card("a6");
  click(btn);
  const group = (n) => sheet().querySelector(`[data-group="${n}"]`);
  assert.equal(group("more").hidden, true);
  click(sheet().querySelector('[data-action="more"]'));
  assert.equal(group("main").hidden, true);
  assert.equal(group("more").hidden, false);
  assert.equal(doc.activeElement.dataset.action, "back");
  click(sheet().querySelector('[data-action="back"]'));
  assert.equal(group("main").hidden, false);
  assert.equal(group("more").hidden, true);
  click(sheet().querySelector('[data-action="more"]'));
  key("Escape");
  assert.equal(isOpen(), false);
  assert.equal(doc.activeElement, btn);
});

test("o menu aberto no post de uma pessoa não vaza para o próximo: itens refeitos a cada abertura", () => {
  click(card("a7", 'data-pix="chave"').btn);
  assert.ok(sheet().querySelector('[data-action="zap"]'));
  menu.closePostMoreMenu();
  click(card("a7b").btn);
  assert.equal(sheet().querySelector('[data-action="zap"]'), null);
  menu.closePostMoreMenu();
});

test("Enviar chama o caminho único de compartilhar e fecha a folha", async () => {
  const opened = [];
  const restore = explodeDispatch.useLoaderForTests(async () => ({ openExplodeSheet: (p) => opened.push(p) }));
  try {
    click(card("a8", 'data-community-id="c8" data-author-name="Ana"').btn);
    click(sheet().querySelector('[data-action="share"]'));
    assert.equal(isOpen(), false);
    await waitUntil(() => opened.length === 1);
  } finally {
    restore();
  }
  assert.deepEqual([opened[0].id, opened[0].communityId, opened[0].author], ["a8", "c8", "Ana"]);
  assert.equal(sheet().querySelector('[data-action="repost"]'), null);
});

test("Quarentena: tira o cartão da tela e avisa; sem aviso de Incorporar nem 'Não tenho interesse'", async () => {
  const { el, btn } = card("a9");
  click(btn);
  click(sheet().querySelector('[data-action="quarantine"]'));
  await waitUntil(() => moderation.isPostQuarantined("a9"));
  assert.equal(toasts.at(-1).text, moderation.QUARANTINE_HINT);
  assert.equal(doc.body.children.includes(el), false, "o cartão saiu");
  moderation.unquarantinePost("a9");
  click(card("a9b").btn);
  for (const gone of ["embed", "not-interested", "repost"]) assert.equal(sheet().querySelector(`[data-action="${gone}"]`), null, gone);
  menu.closePostMoreMenu();
});

test("Editar, Apagar, Estrela e Copiar .md mantêm a classe do tratador global, e o clique segue até ele", () => {
  const seen = [];
  doc.addEventListener("click", (e) => {
    const hit = e.target.closest(".btn-post-edit, .btn-post-delete, .btn-star, .btn-copy-md");
    if (hit) seen.push([hit.dataset.action, hit.dataset.id]);
  });
  for (const action of ["edit", "delete", "star", "copy-md"]) {
    click(card(`g_${action}`, 'data-is-own="1" data-can-edit="1"').btn);
    click(sheet().querySelector(`[data-action="${action}"]`));
    assert.equal(isOpen(), false, `${action} fecha a folha`);
  }
  assert.deepEqual(seen, [["edit", "g_edit"], ["delete", "g_delete"], ["star", "g_star"], ["copy-md", "g_copy-md"]]);
});

test("portão: a Estrela da folha, sem conta, é barrada pelo portão de leitura e abre a entrada", () => {
  const barrados = [];
  readFirst.__resetReadFirstGuardsForTests();
  readFirst.installReadFirstGuards({ doc, hasEntered: () => false, openEntry: () => barrados.push("entrada") });
  const { btn } = card("a10");
  click(btn);
  const star = sheet().querySelector('[data-action="star"]');
  assert.equal(star.matches(readFirst.WRITE_CLICK_SELECTOR), true, "a Estrela casa com o seletor do portão");
  click(star);
  assert.deepEqual(barrados, ["entrada"]);
  assert.equal(isOpen(), true, "o clique barrado não chegou ao menu");
  menu.closePostMoreMenu();
  readFirst.__resetReadFirstGuardsForTests();
});

test("visitante: a folha montada pelo gatilho não traz Estrela, Citar, Editar, Apagar nem mediação", () => {
  entered = false;
  try {
    click(card("a11", 'data-is-own="1" data-can-edit="1" data-is-external="1"').btn);
    for (const gone of ["star", "quote", "edit", "delete", "mediation"]) assert.equal(sheet().querySelector(`[data-action="${gone}"]`), null, gone);
    for (const kept of ["share", "save", "copy-link", "report", "quarantine"]) {
      if (kept !== "report") assert.ok(sheet().querySelector(`[data-action="${kept}"]`), kept);
    }
  } finally {
    entered = true;
    menu.closePostMoreMenu();
  }
});

test("o gatilho do cartão de texto é um só, com nome do autor e sem o menu antigo da barra", () => {
  const html = render.renderPostItem({ id: "uni1", title: "Post", author: "vx_demo_sp", ts: Date.now(), contactPix: "p@x" });
  assert.equal((html.match(/btn-post-more-menu/g) ?? []).length, 1);
  assert.match(html, /aria-haspopup="dialog"/);
  assert.match(html, /aria-label="Mais opções do post de /);
  for (const velho of ["toolbar-overflow", "btn-toolbar-more", "btn-quarantine-post", "btn-copy-md", "btn-zap-post"]) assert.ok(!html.includes(velho), velho);
});

test("o código do menu antigo da barra saiu do feed", () => {
  const src = fs.readFileSync(path.join(root, "js/render/feed-post-toolbar.js"), "utf8");
  for (const velho of ["renderToolbarOverflow", "renderZapToolbarBtn", "toolbar-overflow-menu", "btn-toolbar-more"]) assert.ok(!src.includes(velho), velho);
});

/** Valor de `data-<nome>` do gatilho ⋯ no HTML do cartão (vazio se ausente). */
const triggerData = (html, nome) => new RegExp(`class="btn-post-more-menu"[^>]* data-${nome}="([^"]*)"`).exec(html)?.[1] ?? "";
const POST = { id: "fl1", title: "Post", author: "vx_demo_sp", ts: Date.now(), body: "corpo do post" };

test("gatilho: Editar e Apagar só no post próprio, e não em resposta", () => {
  assert.equal(triggerData(render.renderPostItem({ ...POST }), "can-edit"), "");
  assert.equal(triggerData(render.renderPostItem({ ...POST }), "is-own"), "");
  const own = render.renderPostItem({ ...POST, isOwnLocalPost: true });
  assert.equal(triggerData(own, "can-edit"), "1");
  assert.equal(triggerData(own, "is-own"), "1");
  assert.equal(triggerData(render.renderPostItem({ ...POST, isOwnLocalPost: true, type: "reply" }), "can-edit"), "");
});

test("gatilho: externo, imagem e corpo seguem o post (Citar, Marcar pessoas e Copiar .md dependem deles)", () => {
  assert.equal(triggerData(render.renderPostItem({ ...POST }), "is-external"), "");
  assert.equal(triggerData(render.renderPostItem({ ...POST, isExternal: true }), "is-external"), "1");
  assert.equal(triggerData(render.renderPostItem({ ...POST }), "has-image"), "");
  assert.equal(triggerData(render.renderPostItem({ ...POST, mediaRef: { hash: "abc" } }), "has-image"), "1");
  assert.equal(triggerData(render.renderPostItem({ ...POST }), "body"), "corpo do post");
});

test("o boot liga o menu ⋯ ao portão de entrada (sem isso todo leitor valeria visitante ou conta)", () => {
  assert.match(fs.readFileSync(path.join(root, "js/app.js"), "utf8"), /attachPostMoreMenuHandlers\(\{ hasEntered: hasFullEntry \}\)/);
});
