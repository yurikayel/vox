/**
 * @file Esqueleto e cabeçalho únicos do cartão de post: ordem (cabeçalho, texto, mídia, ações), foto de ponta a ponta em
 * 4:5, tempo e contexto no cabeçalho, aro de 24 h, borrado só no corpo, republicação e post de rede externa.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import * as render from "../client/js/render.js";
import * as moderation from "../client/js/moderation.js";
import * as dates from "../client/js/shared/date-format.js";
import * as pins from "../client/js/render/photo-tag-pins.js";
import { renderRepostCiteHtml } from "../client/js/render/repost-cite.js";
import { postMenuItems } from "../client/js/app/post-more-actions.js";
import { buildChain, cascade } from "./helpers/css-cascata.js";

const HORA = 3600000;
const AUTOR = "vx_autor000000001";
const base = { id: "p1", title: "Sábado tem reunião na quadra", body: "", author: AUTOR, authorDisplay: "Ana Souza", ts: Date.now() - 2 * HORA };
const foto = { ...base, id: "p2", image: "https://exemplo.org/a.jpg", aspectRatio: "16:9" };
const header = (html) => html.match(/<header class="post-head[\s\S]*?<\/header>/)?.[0] ?? "";
const idx = (html, s) => {
  const i = html.indexOf(s);
  assert.notEqual(i, -1, `falta ${s}`);
  return i;
};

test("cabeçalho: texto, foto e código usam a mesma marcação", () => {
  const casos = [base, foto, { ...base, githubGist: { lines: ["a"] } }, { ...base, video: "https://exemplo.org/v.mp4" }];
  const formas = casos.map((t) => header(render.renderPostItem({ ...t, id: "x", image: t.image })).replace(/ data-has-image="1?"/, ""));
  assert.ok(formas[0], "existe <header class=\"post-head\">");
  for (const f of formas) assert.equal(f, formas[0]);
});

test("cabeçalho: sem @arroba, UF, Seguir nem Editar; o ⋯ é um só e fica nele", () => {
  for (const t of [base, foto]) {
    const html = render.renderPostItem({ ...t, author: "vx_demo_mg", authorDisplay: "", isOwnLocalPost: false });
    assert.doesNotMatch(html, /post-handle|header-uf|btn-watch-profile|btn-post-edit/);
    assert.equal(html.match(/btn-post-more-menu/g).length, 1);
    assert.match(header(html), /btn-post-more-menu/);
  }
  assert.doesNotMatch(render.renderPostItem({ ...base, isOwnLocalPost: true }), /btn-post-edit|btn-post-delete/);
});

test("seguir: a pessoa segue pela folha ⋯, menos em post próprio, externo ou da conta oficial", () => {
  const item = (ctx) => postMenuItems({ postId: "p", authorRoute: AUTOR, ...ctx }).find((i) => i.action === "follow");
  assert.equal(item({})?.label, "Seguir");
  assert.equal(item({}).cls, "btn-watch-profile");
  assert.deepEqual(item({}).data, { route: AUTOR });
  assert.equal(item({ isOwn: true }), undefined);
  assert.equal(item({ isExternal: true }), undefined);
  assert.equal(item({ authorRoute: "vx_voxbrasil_welcome" }), undefined);
});

test("ordem do cartão: cabeçalho, texto, mídia e ações, sem repetir o nome", () => {
  const html = render.renderPostItem(foto);
  const ordem = ["<header", "Sábado tem", "post-media-container", 'role="toolbar"', "post-comments"].map((s) => idx(html, s));
  assert.deepEqual(ordem, [...ordem].sort((a, b) => a - b));
  assert.doesNotMatch(html, /post-photo-caption-author/);
});

test("tempo: formato curto e, depois de 30 dias, a data", () => {
  const now = new Date(2026, 11, 24, 12).getTime();
  const age = (ms) => dates.formatPostAge(now - ms, now);
  assert.deepEqual([age(20000), age(5 * 60000), age(2 * HORA), age(72 * HORA)], ["agora", "5 min", "2 h", "3 d"]);
  assert.equal(dates.formatPostAge(new Date(2026, 10, 12).getTime(), now), "12 nov");
  assert.equal(dates.formatPostAge(new Date(2025, 10, 12).getTime(), now), "12 nov 2025");
  assert.equal(dates.formatPostAge(undefined, now), "");
  assert.equal(age(-HORA), "agora", "relógio adiantado não vira número negativo");
});

test("tempo: é link para a publicação, com <time datetime> e nome falado", () => {
  const h = header(render.renderPostItem(base));
  assert.match(h, /<a class="post-head-time" href="#\/t\/p1"[^>]*><time datetime="\d{4}-[^"]+Z"/);
  assert.match(h, /<span class="sr-only">há <\/span>2 h/);
});

test("contexto: fixado, comunidade e editado na segunda linha, nessa ordem; sem contexto, sem linha", () => {
  assert.doesNotMatch(render.renderPostItem(base), /post-head-ctx/);
  const h = header(render.renderPostItem({ ...base, communityId: "c1", communityTitle: "Vila <b>", editedAt: 5 }, { isPinned: true }));
  const ordem = ["fixado", 'href="#/c/c1"', "Vila &lt;b&gt;", "editado"].map((s) => idx(h, s));
  assert.deepEqual(ordem, [...ordem].sort((a, b) => a - b));
});

test("boas-vindas: conta oficial com nome acessível e o ✕ de dispensar dentro do cabeçalho", () => {
  const h = header(render.renderPostItem({ ...base, id: "vox-official-manifesto-welcome", author: "vx_voxbrasil_welcome", isPinned: true }));
  assert.match(h, /aria-label="Conta oficial"/);
  assert.match(h, /btn-dismiss-welcome-topic/);
  assert.doesNotMatch(header(render.renderPostItem(base)), /Conta oficial|btn-dismiss-welcome-topic/);
});

test("aro: só para quem postou nas últimas 24 h; nunca em post externo nem com data no futuro", () => {
  const aro = (t, opts) => /has-recent/.test(header(render.renderPostItem({ ...base, ...t }, opts)));
  assert.equal(aro({}), true);
  assert.equal(aro({ ts: Date.now() - 25 * HORA }), false);
  assert.equal(aro({ ts: Date.now() + 2 * HORA }), false);
  assert.equal(aro({ isExternal: true, externalUrl: "https://exemplo.org/1" }), false);
  assert.equal(aro({ ts: Date.now() - 25 * HORA }, { recent: true }), true, "o feed sabe de outro post recente da pessoa");
  assert.match(header(render.renderPostItem(base)), /<span class="sr-only">, post novo<\/span>/);
});

test("feed: lista com role=feed, posição de cada cartão e aro pelo post mais novo da pessoa", () => {
  const main = { innerHTML: "" };
  render.renderFeed(main, [{ ...base, id: "velho", ts: Date.now() - 50 * HORA }, { ...base, id: "novo" }]);
  assert.match(main.innerHTML, /class="feed-container" role="feed"/);
  assert.match(main.innerHTML, /data-id="velho"[^>]*aria-posinset="1" aria-setsize="2"/);
  assert.equal(main.innerHTML.match(/post-head-avatar has-recent/g)?.length, 2);
});

test("cartão tem nome para leitor de tela", () => {
  assert.match(render.renderPostItem(base), /<article [^>]*aria-label="Publicação de Ana Souza, há 2 h"/);
});

test("borrado: só o corpo; cabeçalho e ações seguem utilizáveis", () => {
  localStorage.clear();
  moderation.blurPostLocally("p2");
  const html = render.renderPostItem(foto);
  localStorage.clear();
  const corpo = html.slice(idx(html, '<div class="post-content'), idx(html, 'role="toolbar"'));
  assert.match(corpo, /data-local-blur-banner/);
  assert.match(corpo, /<div class="post-content-body" inert>[\s\S]*post-media-container/);
  assert.ok(idx(html, "</header>") < idx(html, "data-local-blur-banner"));
  assert.doesNotMatch(render.renderPostItem(foto), /post-content-body" inert/);
});

test("republicação: o texto automático some, o original vira cartão citado com o mesmo cabeçalho", () => {
  const rp = { ...base, title: "Republicação", body: "Republicação de vx_demo_ac\n#/t/o1\n\nTrecho citado", originalId: "o1", originalAuthor: "vx_demo_ac", excerpt: "Trecho citado", isRepost: true };
  const html = render.renderPostItem(rp);
  assert.equal(html.match(/class="post-head[ "]/g).length, 2);
  assert.equal(html.replace(/data-[\w-]+="[^"]*"/g, "").match(/Trecho citado/g).length, 1);
  assert.match(html, /<blockquote class="repost-cite">/);
  assert.match(header(html), /Ana Souza/, "o cabeçalho do cartão é de quem assinou");
  const comTexto = render.renderPostItem({ ...rp, body: `${rp.body}\n\nConcordo com isto` });
  assert.ok(idx(comTexto, "Concordo com") < idx(comTexto, "repost-cite"));
});

test("citação: autoria informada por quem republicou não ganha selo oficial nem aro", () => {
  const html = renderRepostCiteHtml({ originalId: "o1", originalAuthor: "vx_voxbrasil_welcome", excerpt: "x" });
  assert.match(html, /class="post-head post-head--cite"/);
  assert.doesNotMatch(html, /Conta oficial|has-recent|btn-post-more-menu/);
});

test("externo: selo neutro sem marca, só com endereço http(s)", () => {
  const ext = { ...base, isExternal: true, externalSource: "bluesky", externalUrl: "https://exemplo.org/1", author: "Perfil" };
  const h = header(render.renderPostItem(ext));
  assert.match(h, /<a class="post-head-ext" href="https:\/\/exemplo.org\/1" target="_blank" rel="noopener noreferrer nofollow">Rede externa/);
  assert.doesNotMatch(h, /Bluesky|🦋/);
  assert.doesNotMatch(render.renderPostItem({ ...ext, externalUrl: "javascript:alert(1)" }).replace(/data-[\w-]+="[^"]*"/g, ""), /javascript:/);
});

test("foto: qualquer formato vira 4:5 de ponta a ponta, sem canto redondo, e abre inteira ao toque", () => {
  const PAGE = "html > body > div.app-layout.agora-ui > main > div.feed-container > article.post.insta-post.post-card.post-layout-photo > div.post-content > div.post-content-body";
  const val = (path, prop) => cascade(buildChain(path), [prop])?.value ?? "";
  for (const a of ["original", "1-1", "16-9", "9-16", "4-5"]) {
    const box = `${PAGE} > div.post-media-container.post-media-hero.post-aspect-${a}`;
    assert.match(val(box, "aspect-ratio"), /^4\s*\/\s*5$/, a);
    assert.equal(val(box, "max-height"), "none", a);
    assert.match(val(box, "border-radius"), /^0(px)?$/, a);
    const img = `${box} > button.post-media-lightbox-trigger > img.post-media.post-media-hero-img`;
    assert.deepEqual([val(img, "object-fit"), val(img, "height"), val(img, "max-height")], ["cover", "100%", "none"], a);
  }
  assert.match(val(PAGE.replace(" > div.post-content > div.post-content-body", ""), "padding"), /^0( 0)*$|^20px 0/);
  assert.match(render.renderPostItem(foto), /post-media-lightbox-trigger"[^>]*data-media-src="https:\/\/exemplo.org\/a.jpg"/);
});

test("barra: em 320 px as quatro ações cedem largura e o Salvar não cai para a segunda linha", () => {
  const like = "html > body > div.app-layout.agora-ui > article.post.post-card > div.post-actions.post-bar.post-toolbar > button.action-btn.btn-like";
  assert.equal(cascade(buildChain(like), ["flex"])?.value, "0 1 min(72px, calc((100% - 44px) / 4))");
});

test("marcas na foto: o botão Marcas fica no canto e não cobre a foto, que abre ao toque", () => {
  const bar = "html > body > div.app-layout.agora-ui > article.post.post-card > div.post-media-container > div.photo-tag-bar";
  for (const lado of ["right", "bottom"]) assert.equal(cascade(buildChain(bar), [lado])?.value ?? "auto", "auto", lado);
});

test("marcas na foto: a camada segue a foto inteira, então o corte não troca a pessoa marcada", () => {
  const r = (natural, declared) => {
    const v = pins.photoTagLayerRect(natural, declared);
    return [v.width, v.height, v.left, v.top].map((n) => Math.round(n * 100) / 100);
  };
  assert.deepEqual(r(0.8, "4:5"), [100, 100, 0, 0]);
  assert.deepEqual(r(1.6, "original"), [200, 100, -50, 0], "foto deitada: sobra dos lados");
  assert.deepEqual(r(0.4, "original"), [100, 200, 0, -50], "foto em pé: sobra em cima e embaixo");
  assert.deepEqual(r(1.6, "1:1"), [125, 100, -12.5, 0], "marca feita sobre recorte 1:1 da foto deitada");
  assert.deepEqual(r(NaN, "original"), [100, 100, 0, 0]);
});
