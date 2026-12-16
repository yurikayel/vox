/**
 * @file Barra de ações única do cartão de post: ordem e colunas (Curtir primeiro, Salvar por último), nome acessível em
 * cada botão, alvo de 44 px e tamanhos do desenho no CSS, estado ligado por forma e por `aria-pressed`, quarentena
 * desativando Enviar e Republicar, e Enviar e Salvar fora da folha ⋯ (Citar fica na folha, não na barra).
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import * as render from "../client/js/render.js";
import * as social from "../client/js/social.js";
import * as mod from "../client/js/moderation.js";
import * as css from "./helpers/css-contrato.js";
import { buildChain, cascade } from "./helpers/css-cascata.js";
import { postMenuItems, renderPostMenuHtml } from "../client/js/app/post-more-actions.js";

const agora = css.readCss("sv-agora.css");
const TEXT = { id: "bar_t1", title: "Texto", body: "Corpo do post", author: "vx_demo_sp", ts: Date.now(), repliesCount: 3, likesCount: 188 };
const PHOTO = { id: "bar_p1", title: "Foto", image: "https://example.com/p.jpg", author: "vx_demo_ac", ts: Date.now() };
const EXTERNAL = { ...TEXT, id: "bar_x1", isExternal: true, externalUrl: "https://example.com/x", authorHandle: "ana.bsky.social" };

/** Trecho HTML da barra (do `role="toolbar"` até o fim do bloco `post-bar`). */
function barHtml(post) {
  const html = render.renderPostItem(post);
  const start = html.indexOf('class="post-actions');
  assert.ok(start >= 0, "o cartão tem a barra de ações");
  return html.slice(html.lastIndexOf("<div", start), html.indexOf("</article>"));
}

/** Botões `.action-btn` da barra, na ordem do DOM: classe de ação, tag de abertura e HTML interno. */
function barButtons(html) {
  const out = [];
  for (const m of html.matchAll(/<button\b([^>]*class="[^"]*\baction-btn\b[^"]*"[^>]*)>([\s\S]*?)<\/button>/g)) {
    const cls = /\bbtn-(like|comment|repost|share|save|quote-external)\b/.exec(m[1])?.[1];
    if (cls) out.push({ cls, attrs: m[1], inner: m[2] });
  }
  return out;
}

/** Nome acessível pelo conteúdo: texto oculto (`sr-only`) mais o número visível, sem as marcas. */
function nameOf(btn) {
  const sr = /<span class="sr-only">([^<]*)<\/span>/.exec(btn.inner)?.[1] ?? "";
  const n = /<span class="action-count[^"]*">([^<]*)<\/span>/.exec(btn.inner)?.[1] ?? "";
  return `${sr} ${n}`.trim();
}

for (const [nome, post] of [["texto", TEXT], ["foto", PHOTO], ["post de outra rede", EXTERNAL]]) {
  test(`${nome}: Curtir, Comentar, Republicar e Enviar nesta ordem, Salvar por último, sem Citar na barra`, () => {
    localStorage.clear();
    const order = barButtons(barHtml(post)).map((b) => b.cls);
    assert.deepEqual(order, ["like", "comment", "repost", "share", "save"]);
  });

  test(`${nome}: a barra é role=toolbar com nome e todo botão é type=button com nome por texto oculto`, () => {
    localStorage.clear();
    const html = barHtml(post);
    assert.match(html, /role="toolbar"[^>]*aria-label="Ações da publicação"|aria-label="Ações da publicação"[^>]*role="toolbar"/);
    for (const b of barButtons(html)) {
      assert.match(b.attrs, /type="button"/, `${b.cls}: type=button`);
      assert.match(b.inner, /<span class="sr-only">[^<]+<\/span>/, `${b.cls}: nome em texto oculto`);
      assert.match(b.inner, /<svg\b[^>]*aria-hidden="true"/, `${b.cls}: ícone decorativo`);
      assert.match(b.inner, /<svg\b[^>]*width="13"[^>]*height="13"/, `${b.cls}: ícone de 13 px`);
    }
  });
}

test("nomes acessíveis: Curtir e Comentar levam o número; Republicar, Enviar e Salvar levam só o verbo", () => {
  localStorage.clear();
  const by = Object.fromEntries(barButtons(barHtml(TEXT)).map((b) => [b.cls, nameOf(b)]));
  assert.equal(by.like, "Curtir 188");
  assert.equal(by.comment, "Comentar 3");
  assert.equal(by.repost, "Republicar");
  assert.equal(by.share, "Enviar");
  assert.equal(by.save, "Salvar");
});

test("estado ligado: Curtir e Salvar saem com aria-pressed e ícone cheio; desligados saem vazios", () => {
  localStorage.clear();
  const off = Object.fromEntries(barButtons(barHtml(TEXT)).map((b) => [b.cls, b]));
  for (const k of ["like", "save"]) {
    assert.match(off[k].attrs, /aria-pressed="false"/);
    assert.match(off[k].inner, /fill="none"/);
  }
  social.toggleLike(TEXT.id, 0);
  social.toggleSave(TEXT.id);
  const on = Object.fromEntries(barButtons(barHtml(TEXT)).map((b) => [b.cls, b]));
  for (const k of ["like", "save"]) {
    assert.match(on[k].attrs, /aria-pressed="true"/);
    assert.match(on[k].inner, /<svg\b[^>]*fill="currentColor"/, `${k}: ícone cheio`);
  }
  localStorage.clear();
});

test("Comentar anuncia aria-expanded e aria-controls", () => {
  const b = barButtons(barHtml(TEXT)).find((x) => x.cls === "comment");
  assert.match(b.attrs, /aria-expanded="false"/);
  assert.match(b.attrs, /aria-controls="[^"]+"/);
});

test("quarentena: Enviar e Republicar saem desativados e uma linha explica; Curtir, Comentar e Salvar seguem ativos", () => {
  localStorage.clear();
  mod.quarantinePost?.(TEXT.id);
  assert.ok(mod.isPostQuarantined(TEXT.id), "pré-condição: post em quarentena");
  const html = barHtml(TEXT);
  const by = Object.fromEntries(barButtons(html).map((b) => [b.cls, b]));
  for (const k of ["share", "repost"]) assert.match(by[k].attrs, /\bdisabled\b/, `${k} desativado`);
  for (const k of ["like", "comment", "save"]) assert.doesNotMatch(by[k].attrs, /\bdisabled\b/, `${k} ativo`);
  assert.match(html, /class="post-bar-note"[^>]*>[^<]*quarentena/i);
  localStorage.clear();
});

test("Enviar e Salvar não entram na folha ⋯ em nenhum tipo de leitor ou de post; Citar fica", () => {
  const base = { postId: "m1", isOwn: false, canEdit: false, isExternal: false, hasImage: false, pix: "", authorRoute: "vx_a", entered: true };
  for (const ctx of [base, { ...base, entered: false }, { ...base, isExternal: true }, { ...base, isOwn: true, canEdit: true, hasImage: true }]) {
    const actions = postMenuItems(ctx).map((i) => i.action);
    assert.ok(!actions.includes("share") && !actions.includes("save"), JSON.stringify(actions));
    const html = renderPostMenuHtml(ctx);
    assert.doesNotMatch(html, /data-action="(share|save)"/);
  }
  assert.ok(postMenuItems({ ...base, isExternal: true }).some((i) => i.action === "quote"), "Citar fica na folha");
});

test("CSS (sv-agora): colunas fixas, alvo de 44 px, 13 px de ícone e 12 px em negrito no número", () => {
  const btn = css.ruleBody(agora, ".agora-ui .post .post-bar > .action-btn");
  assert.match(btn, /min-height:\s*44px/);
  assert.match(btn, /min-width:\s*44px/);
  assert.match(btn, /flex:\s*0 1 72px/, "quatro colunas de 72 px que encolhem até 44");
  assert.match(btn, /justify-content:\s*flex-start/);
  assert.match(css.ruleBody(agora, ".agora-ui .post .post-bar .action-icon"), /width:\s*13px[\s\S]*height:\s*13px/);
  const count = css.ruleBody(agora, ".agora-ui .post .post-bar .action-count");
  assert.match(count, /font-size:\s*12px/);
  assert.match(count, /font-weight:\s*700/);
  assert.match(count, /tabular-nums/);
  assert.match(css.ruleBody(agora, ".agora-ui .post .post-bar-end"), /margin-left:\s*auto/, "Salvar encostado à direita");
});

test("CSS (sv-agora): estado ligado por forma (Salvar cheio, Republicar aberto e filete de 2 px) e Curtir vermelho", () => {
  assert.match(css.ruleBody(agora, '.agora-ui .post .post-bar .btn-save[aria-pressed="true"] .action-icon'), /fill:\s*currentColor/);
  assert.match(css.ruleBody(agora, '.agora-ui .post .post-bar .btn-repost[aria-pressed="true"] .action-icon'), /fill:\s*none/);
  const filete = css.ruleBody(agora, '.agora-ui .post .post-bar .action-btn[aria-pressed="true"]::after');
  assert.match(filete, /height:\s*2px/);
  assert.match(css.ruleBody(agora, '.agora-ui .post .post-bar-end > .action-btn[aria-pressed="true"]::after'), /left:\s*50%/);
  assert.match(css.ruleBody(agora, ".agora-ui .post .post-bar .btn-like.active .action-icon"), /var\(--post-like\)/);
});

test("CSS (sv-agora): hover e foco menta (inclui ⋯), anel de foco de 2 px e desativado sem opacity", () => {
  const hover = css.ruleBody(agora, ".agora-ui .post .post-bar .action-btn:not(:disabled):hover");
  assert.match(hover, /var\(--post-hover\)/);
  assert.match(css.ruleBody(agora, ".agora-ui .post .post-bar .btn-post-more-menu:not(:disabled):hover"), /var\(--post-hover\)/);
  assert.match(css.ruleBody(agora, ".agora-ui .post .post-bar .action-btn:focus-visible"), /outline:\s*2px solid var\(--post-hover\)/);
  assert.match(css.ruleBody(agora, ".agora-ui .post .post-bar .btn-post-more-menu:focus-visible"), /outline:\s*2px solid var\(--post-hover\)/);
  const off = css.ruleBody(agora, ".agora-ui .post .post-bar .action-btn:disabled");
  assert.match(off, /color:\s*var\(--post-muted\)/, "desativado pela cor do apagado, sem opacity (regra do repo)");
  assert.doesNotMatch(off, /opacity/);
});

test("cascata real: Republicar ativo segue fill=none, Salvar/Comentar ativos usam currentColor e ⋯ usa --post-hover", () => {
  const win = (path, states, prop) => cascade(buildChain(path, states), [prop])?.value;
  for (const bar of ["div.post > div.post-actions.post-bar", "div.post.post-layout-photo > div.post-ig-toolbar.post-actions.post-bar"]) {
    const base = `html > body > div.app-layout.agora-ui > ${bar}`;
    assert.equal(win(`${base} > button.action-btn.btn-repost.active[aria-pressed="true"] > svg.action-icon`, [], "fill"), "none");
    assert.equal(win(`${base} > div.post-bar-end > button.action-btn.btn-save.active[aria-pressed="true"] > svg.action-icon`, [], "fill"), "currentColor");
    assert.equal(win(`${base} > div.post-bar-end > button.action-btn.btn-save.active[aria-pressed="true"] > svg.action-icon`, [], "stroke"), "currentColor");
    assert.equal(win(`${base} > button.action-btn.btn-like.active[aria-pressed="true"] > svg.action-icon`, [], "fill"), "var(--post-like)");
    assert.equal(win(`${base} > button.action-btn.btn-comment.active > svg.action-icon`, [], "stroke"), "currentColor");
  }
  const more = "html > body > div.app-layout.agora-ui > div.post > div.post-actions.post-bar > div.post-bar-end > button.btn-post-more-menu";
  assert.equal(win(more, [], "color"), "var(--text)");
  assert.equal(win(more, ["focus-visible"], "outline"), "2px solid var(--post-hover)");
  assert.equal(win(more, ["focus-visible"], "opacity"), "1");
});
