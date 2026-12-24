/**
 * @file Texto do cartão de post: endereço encurtado com o site à vista, três últimas palavras juntas, "mais" em cinco linhas
 * e toque no texto que abre a publicação.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import * as render from "../client/js/render.js";
import { renderTopicDetailText } from "../client/js/render/topic.js";
import * as md from "../client/js/render/markdown-body.js";
import * as delegates from "../client/js/app/dom-delegates.js";
import { installFakeDom, mount } from "./helpers/cov-t6-dom.mjs";

const doc = installFakeDom();
const longo = "https://www.prefeitura.exemplo.org/noticias/2026/dezembro/reuniao-do-bairro?origem=app#topo";

test("endereço comprido: site inteiro à vista, caminho cortado, link para o endereço completo", () => {
  const html = md.linkifyPostText(`Veja ${longo}.`);
  assert.match(html, /^Veja <a class="post-link" href="https:\/\/www\.prefeitura\.exemplo\.org\/noticias\/2026\/dezembro\/reuniao-do-bairro\?origem=app#topo"/);
  assert.match(html, /target="_blank" rel="noopener noreferrer nofollow"/);
  const texto = html.match(/>([^<]*)<\/a>\.$/)[1];
  assert.match(texto, /^www\.prefeitura\.exemplo\.org\/noticias.*…$/);
  assert.ok(texto.length <= "www.prefeitura.exemplo.org".length + 25);
  assert.match(md.linkifyPostText("https://exemplo.org/"), />exemplo\.org<\/a>$/);
});

test("endereço: só http e https viram link; o resto fica como texto escapado", () => {
  for (const s of ["javascript:alert(1)", "data:text/html,x", "ftp://exemplo.org/a", "http://", "<img src=x>"]) {
    const html = md.linkifyPostText(s);
    assert.doesNotMatch(html, /<a |<img/, s);
  }
  assert.doesNotMatch(md.linkifyPostText('https://exemplo.org/"onmouseover="x'), /<a [^>]* onmouseover=/);
});

test("endereço disfarçado: mostra o site de verdade, não o usuário nem letras parecidas", () => {
  assert.match(md.linkifyPostText("https://banco.com.br@golpe.example/entrar"), />golpe\.example\/entrar<\/a>/);
  assert.match(md.linkifyPostText("https://аpple.com/x"), />xn--[^<]+\/x<\/a>/);
});

test("endereço com # não vira hashtag; hashtag fora dele continua", () => {
  const html = md.linkifyPostText("https://exemplo.org/a#praca e #praça");
  assert.equal(html.match(/hashtag-link/g).length, 1);
  assert.match(html, /#\/tag\/praca/);
});

test("endereço entre parênteses e parênteses do próprio endereço", () => {
  assert.match(md.linkifyPostText("(https://exemplo.org/a)"), /href="https:\/\/exemplo\.org\/a"[^>]*>[^<]*<\/a>\)$/);
  assert.match(md.linkifyPostText("https://exemplo.org/a_(b)"), /href="https:\/\/exemplo\.org\/a_\(b\)"/);
});

const NB = "\u00a0";
test("três últimas palavras juntas, menos com hashtag, endereço, palavra longa ou texto curto", () => {
  const t = (title) => render.renderPostTextHtml({ id: "a", title });
  assert.ok(t("A reunião ficou para sábado de manhã").includes(`sábado${NB}de${NB}manhã`));
  for (const s of ["Vamos nos ver na #praça", "Leia mais em https://exemplo.org/a", "Só três palavras", "Foi um caso de anticonstitucionalissimamente grave"]) {
    assert.ok(!t(s).includes(NB), s);
  }
});

test("texto sem link em volta (nada de link dentro de link) e título em negrito na primeira linha", () => {
  const caption = render.renderPostTextHtml({ id: "a", title: "Vamos à #praça" });
  assert.equal(caption.match(/<a /g).length, 1);
  assert.match(render.renderPostTextHtml({ id: "a", title: "Título", body: "Título\nCorpo extra" }), /<p class="post-text-title"><strong>Título<\/strong><\/p>/);
});

test("texto longo: cortado só quando há o botão mais; curto e com código ficam inteiros", () => {
  const longoTxt = "palavra ".repeat(80);
  const html = render.renderPostTextHtml({ id: "a", title: "", body: longoTxt });
  assert.match(html, /post-text is-clamped/);
  assert.match(html, /<button type="button" class="post-text-more" aria-expanded="false">mais<\/button>/);
  for (const body of ["curto", `Veja o código:\n\`\`\`js\n${longoTxt}\n\`\`\``]) {
    assert.doesNotMatch(render.renderPostTextHtml({ id: "a", title: "", body }), /is-clamped|post-text-more/);
  }
});

test("mais e menos alternam o corte e o estado falado", () => {
  const root = mount(doc, `<div><div class="post-text is-clamped"><p>x</p></div><button type="button" class="post-text-more" aria-expanded="false">mais</button></div>`);
  const btn = root.querySelector(".post-text-more");
  const txt = root.querySelector(".post-text");
  assert.equal(delegates.handlePostTextMoreClick(btn), true);
  assert.deepEqual([txt.classList.contains("is-clamped"), btn.getAttribute("aria-expanded"), btn.textContent], [false, "true", "menos"]);
  delegates.handlePostTextMoreClick(btn);
  assert.deepEqual([txt.classList.contains("is-clamped"), btn.getAttribute("aria-expanded"), btn.textContent], [true, "false", "mais"]);
  assert.equal(delegates.handlePostTextMoreClick(txt), false);
});

test("tocar no texto abre a publicação; link do texto e seleção não", () => {
  const card = mount(doc, `<article class="post" data-id="p/1"><div class="post-text" data-post-open><p>oi <a href="#/tag/x">#x</a></p></div></article>`);
  const loc = { hash: "" };
  assert.equal(delegates.handlePostTextOpenClick(card.querySelector("a"), loc, null), false);
  assert.equal(delegates.handlePostTextOpenClick(card.querySelector("p"), loc, { isCollapsed: false, toString: () => "oi" }), false);
  assert.equal(loc.hash, "");
  assert.equal(delegates.handlePostTextOpenClick(card.querySelector("p"), loc, null), true);
  assert.equal(loc.hash, "#/t/p%2F1");
});

test("parágrafo único comprido: sai inteiro no cartão e na página, sem título partido nem <h1> gigante", () => {
  const frase = `${"palavra ".repeat(30)}fim`;
  const post = { id: "l1", title: frase.slice(0, 120), body: frase, author: "vx_a", ts: Date.now() };
  assert.doesNotMatch(render.renderPostTextHtml(post), /<strong>/);
  const pagina = renderTopicDetailText("l1", post.title, post.body);
  assert.match(pagina, /<h1 class="sr-only">Publicação<\/h1>/);
  assert.doesNotMatch(pagina, /topic-detail-title/);
  assert.doesNotMatch(renderTopicDetailText("s", "", "corpo sem título"), /<h1[^>]*><\/h1>/, "sem <h1> vazio");
  assert.match(renderTopicDetailText("c", "Curto", "Curto"), /<h1 class="topic-detail-title">Curto<\/h1>/);
});

test("título cortado com código depois: o código continua em bloco", () => {
  const body = `${"a ".repeat(70)}\n\`\`\`js\nx = 1\n\`\`\``;
  assert.match(render.renderPostTextHtml({ id: "k", title: body.slice(0, 120), body }), /<pre|post-md-code/);
});
