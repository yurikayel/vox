/**
 * @file Casos de borda do cartão de post: pontuação colada no endereço, foto que não carrega, Seguir em Estrelados, faixa do
 * borrado, alvo do ⋯ com nome longo, foco em link cortado, rascunho aberto, altura no computador, http à vista e "editado".
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import * as render from "../client/js/render.js";
import * as md from "../client/js/render/markdown-body.js";
import * as delegates from "../client/js/app/dom-delegates.js";
import * as actions from "../client/js/app/post-more-actions.js";
import * as profileData from "../client/js/app/profile-screen-data.js";
import * as composer from "../client/js/app/inline-composer-state.js";
import { persistPhotoTags } from "../client/js/app/photo-tag-persist.js";
import * as cacheNode from "../client/js/cache-node.js";
import * as localAccount from "../client/js/identity/index.js";
import * as social from "../client/js/social.js";
import { installFakeDom, mount } from "./helpers/cov-t6-dom.mjs";
import { buildChain, cascade } from "./helpers/css-cascata.js";
import { readCss } from "./helpers/css-contrato.js";

const doc = installFakeDom();
const PAGE = "html > body > div.app-layout.agora-ui > main > div.feed-container > article.post.insta-post.post-card";
const val = (path, prop) => cascade(buildChain(path), [prop])?.value ?? "";
const base = { id: "p1", title: "Sábado tem reunião", body: "", author: "vx_autor000000001", authorDisplay: "Ana", ts: Date.now() };

test("endereço: aspas curvas, vírgula larga e outra pontuação de fora do ASCII não entram no nome do site", () => {
  for (const fim of ["”", "”.", "’", "»", "›", "，veja", "。", "—veja", "…veja", "）"]) {
    const html = md.linkifyPostText(`“https://site.com${fim}`);
    assert.match(html, /href="https:\/\/site\.com\/"[^>]*>site\.com<\/a>/, fim);
    assert.ok(html.endsWith(`</a>${fim}`), `a pontuação continua no texto: ${fim}`);
  }
  assert.match(md.linkifyPostText("https://exemplo.org/praça/são-joão"), /href="https:\/\/exemplo\.org\/pra%C3%A7a\/s%C3%A3o-jo%C3%A3o"/);
});

test("fim do endereço: sublinhado, asterisco e chave que são dele ficam; os que são da frase saem", () => {
  const href = (t) => md.linkifyPostText(t).match(/href="([^"]*)"/)[1];
  for (const u of ["https://instagram.com/maria_", "https://instagram.com/__maria__", "https://exemplo.org/busca?q=a*", "https://exemplo.org/a_{b}", "https://exemplo.org/a[1]"]) {
    assert.equal(href(u), new URL(u).href);
    assert.equal(href(`Veja ${u}.`), new URL(u).href, "o ponto da frase sai");
  }
  for (const t of ["*https://exemplo.org/a*", "**https://exemplo.org/a**.", "{https://exemplo.org/a}", "[https://exemplo.org/a]", "([https://exemplo.org/a]).", "*Veja https://exemplo.org/a*", "**Veja https://exemplo.org/a**.", "*Um* e *dois: https://exemplo.org/a*"]) {
    assert.equal(href(t), "https://exemplo.org/a", t);
  }
  assert.equal(href("Isto *vale* em https://exemplo.org/busca?q=a*"), "https://exemplo.org/busca?q=a*", "os asteriscos de antes já fecharam");
});

/**
 * Letras que os métodos de texto percorrem durante `fn` (`slice` conta o pedaço copiado): mede o custo sem relógio. Passou do teto, interrompe, para um custo
 * que cresce com o quadrado falhar em vez de travar.
 */
function lettersRead(fn, ceiling) {
  const names = ["split", "slice", "replace", "match", "matchAll", "indexOf", "lastIndexOf", "trim", "includes", "endsWith"];
  const original = Object.fromEntries(names.map((n) => [n, String.prototype[n]]));
  let read = 0;
  try {
    for (const n of names) {
      String.prototype[n] = function (...args) {
        const result = original[n].apply(this, args);
        read += n === "slice" ? result.length : this.length;
        if (read > ceiling) throw new Error(`custo acima de ${ceiling} letras`);
        return result;
      };
    }
    fn();
  } finally {
    Object.assign(String.prototype, original);
  }
  return read;
}

test("texto de 500 KB feito para travar: o custo cresce em linha reta", () => {
  const casos = {
    "parênteses": (n) => `Olha https://a.b/${")".repeat(n)}`,
    colchetes: (n) => `Olha https://a.b/${"]".repeat(n)}`,
    chaves: (n) => `Olha https://a.b/${"}".repeat(n)}`,
    pares: (n) => `https://a.b/${"(".repeat(n / 2)}${")".repeat(n / 2)}`,
    misturado: (n) => `*https://a.b/${")].}*".repeat(n / 5)}`,
    "muitos endereços": (n) => "*https://a.b/c) ".repeat(n / 16),
    crases: (n) => "`".repeat(n),
    "blocos sem fim": (n) => "```a\n".repeat(n / 5),
    linhas: (n) => "\n".repeat(n) + "x",
  };
  for (const [nome, texto] of Object.entries(casos)) {
    const custo = (n) => {
      const t = texto(n);
      return lettersRead(() => md.renderPostBodyMarkdown(t), 40 * n);
    };
    const [meio, inteiro] = [custo(250_000), custo(500_000)];
    assert.ok(inteiro <= meio * 2.1, `${nome}: ${meio} letras em 250 KB, ${inteiro} em 500 KB`);
  }
});

test("endereço com mais de 2.000 letras fica como texto; até 2.000 vira link", () => {
  const de = (n) => `https://a.b/${"c".repeat(n - 12)}`;
  assert.match(md.linkifyPostText(de(2000)), /^<a /);
  assert.equal(md.linkifyPostText(de(2001)), de(2001));
  assert.match(md.linkifyPostText(`https://a.b/c${")".repeat(3000)}`), /^<a [^>]*href="https:\/\/a\.b\/c"/, "a sobra da frase não conta");
});

test("endereço sem proteção mostra http://; o https continua só com o site", () => {
  assert.match(md.linkifyPostText("http://banco.com"), />http:\/\/banco\.com<\/a>/);
  assert.match(md.linkifyPostText("https://banco.com"), />banco\.com<\/a>/);
});

test("foto que não carrega: aviso num espaço menor, sem botão de tela cheia nem marcas", () => {
  const card = mount(doc, `<article class="post post-card"><div class="post-media-container post-media-hero"><button class="post-media-lightbox-trigger" data-media-src="x"><img class="post-media-hero-img" alt="Mutirão na praça"></button><div class="photo-tag-pins"></div><div class="photo-tag-bar"></div></div></article>`);
  assert.equal(delegates.handleImageFallback(card.querySelector("img")), true);
  assert.equal(card.querySelectorAll(".post-media-lightbox-trigger, img, .photo-tag-pins, .photo-tag-bar").length, 0);
  assert.match(card.textContent, /A foto não carregou\..*Mutirão na praça/);
  const box = `${PAGE} > div.post-media-container.post-media-hero.post-aspect-16-9.is-broken`;
  assert.equal(val(box, "aspect-ratio"), "auto");
  assert.ok(parseFloat(val(box, "height")) <= 120, val(box, "height"));
});

test("Estrelados e Salvos: post da própria pessoa vem marcado como dela, também pelo cache, e o ⋯ não oferece Seguir", async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("sem rede"); };
  try {
    await localAccount.ensureLocalAccount();
    const me = await localAccount.getRouteId();
    await cacheNode.saveLocalPost(await localAccount.signPayload({ id: "meu_estrelado", type: "topic", title: "Meu", body: "x", author: me, ts: Date.now() }));
    if (!social.isStarred("meu_estrelado")) social.toggleStar("meu_estrelado");
    profileData.invalidateProfileCache();
    for (const via of ["carga", "cache"]) {
      const [p] = (await profileData.loadProfileData(me, true, me, "about")).starredPosts;
      assert.equal(p.isOwnLocalPost, true, via);
      assert.equal(actions.postMenuItems({ postId: p.id, authorRoute: p.author, isOwn: p.isOwnLocalPost }).some((i) => i.action === "follow"), false);
    }
  } finally {
    globalThis.fetch = realFetch;
    profileData.invalidateProfileCache();
  }
});

test("borrado pelo menu: a faixa entra ao borrar, uma vez só, e sai ao mostrar", () => {
  localStorage.clear();
  const card = mount(doc, `<article class="post" data-id="b1"><div class="post-content"><div class="post-content-body">x</div></div></article>`);
  const faixas = () => card.querySelectorAll("[data-local-blur-banner]").length;
  actions.applyLocalBlurStateToCard("b1", true);
  actions.applyLocalBlurStateToCard("b1", true);
  assert.equal(faixas(), 1);
  assert.equal(card.querySelector(".post-content").firstElementChild.hasAttribute("data-local-blur-banner"), true);
  assert.equal(card.querySelector('[data-action="reveal-blurred-post"]').dataset.postId, "b1");
  actions.applyLocalBlurStateToCard("b1", false);
  assert.equal(faixas(), 0);
});

test("nome longo: o ⋯ fica acima do alvo do tempo", () => {
  const head = `${PAGE} > header.post-head`;
  const tempo = Number(val(`${head} > div.post-head-who > div.post-head-line > a.post-head-time`, "z-index"));
  assert.ok(Number(val(`${head} > div.post-head-end`, "z-index")) > tempo);
  assert.equal(val(`${head} > div.post-head-end`, "position"), "relative");
});

test("foco num link do texto cortado abre o texto, sem deslocar, e recolher volta ao começo", () => {
  const root = mount(doc, `<div><div class="post-text is-clamped"><p><a href="#/tag/x">#x</a></p></div><button class="post-text-more" aria-expanded="false">mais</button></div>`);
  const text = root.querySelector(".post-text");
  const btn = root.querySelector(".post-text-more");
  text.scrollTop = 40;
  assert.equal(delegates.handlePostTextFocus(root.querySelector("a")), true);
  assert.deepEqual([text.classList.contains("is-clamped"), text.scrollTop, btn.getAttribute("aria-expanded"), btn.textContent], [false, 0, "true", "menos"]);
  assert.equal(delegates.handlePostTextFocus(root.querySelector("a")), false, "já aberto: nada a fazer");
  text.scrollTop = 40;
  delegates.handlePostTextMoreClick(btn);
  assert.deepEqual([text.classList.contains("is-clamped"), text.scrollTop], [true, 0]);
});

test("tocar no texto não sai do feed com texto escrito e não enviado no compositor ou numa resposta", () => {
  const root = mount(doc, `<div><div id="feed-inline-composer"><textarea id="inline-topic-body"></textarea></div><article class="post" data-id="p1"><div class="post-text" data-post-open><p>oi</p></div><textarea class="post-comment-input"></textarea><textarea class="post-comment-input post-comment-nested-input"></textarea></article></div>`);
  const p = root.querySelector("p");
  const toca = () => {
    const loc = { hash: "" };
    delegates.handlePostTextOpenClick(p, loc, null);
    return loc.hash;
  };
  const [resposta, aninhada] = root.querySelectorAll(".post-comment-input");
  for (const campo of [root.querySelector("#inline-topic-body"), resposta, aninhada]) {
    campo.value = "meu texto";
    assert.equal(toca(), "", "texto não enviado segura a pessoa no feed");
    campo.value = "  ";
    assert.equal(toca(), "#/t/p1");
  }
  aninhada.value = "@ana ";
  aninhada.defaultValue = "@ana ";
  assert.equal(toca(), "#/t/p1", "a menção que o app preenche não é rascunho");
  composer.bindComposerDraft(root.querySelector("#feed-inline-composer"), { ...composer.createComposerDraft(), imageDataUrl: "data:," });
  assert.equal(toca(), "", "foto anexada também conta");
});

test("computador: a mídia segue em 4:5, com a altura limitada à tela e centrada", () => {
  const css = readCss("sv-agora.css");
  const bloco = css.match(/@media \(min-width: 48em\) \{\s*\.agora-ui \.post-card \.post-media-container \{([^}]*)\}/)?.[1] ?? "";
  assert.match(bloco, /width: min\(100%, max\(\d+px, calc\(\(100dvh - \d+px\) \* 0\.8\)\)\)/);
  assert.match(bloco, /margin-inline: auto/);
});

test("editado: marcar pessoa na foto não conta como edição; mudar o texto conta, e a marca de antes não some", async () => {
  const editado = (t) => /editado/.test(render.renderPostItem({ ...base, ...t }).match(/<header[\s\S]*?<\/header>/)[0]);
  await localAccount.ensureLocalAccount();
  const me = await localAccount.getRouteId();
  const marca = async (extra) => {
    await cacheNode.saveLocalPost(await localAccount.signPayload({ id: "foto_ed", type: "topic", title: "Foto", image: "data:,", author: me, ts: 1000, ...extra }));
    await persistPhotoTags("foto_ed", [{ x: 1, y: 1, targetId: me, label: "eu" }]);
    return cacheNode.getLocalPost("foto_ed");
  };
  const soMarcado = await marca({});
  assert.ok(soMarcado.editedAt > 0, "a sincronização ainda vê a versão nova");
  assert.equal(editado(soMarcado), false);
  assert.equal(editado({ editedAt: 5 }), true, "post editado antes desta versão");
  // O app da v7.180 copia os campos que não conhece e troca só o texto e `editedAt`.
  const naAntiga = await localAccount.signPayload({ ...soMarcado, title: "Outro", editedAt: soMarcado.editedAt + 5 });
  assert.equal(editado(naAntiga), true, "texto editado num aparelho na versão anterior");
  await cacheNode.saveLocalPost(naAntiga);
  await persistPhotoTags("foto_ed", [{ x: 2, y: 2, targetId: me, label: "eu" }]);
  assert.equal(editado(await cacheNode.getLocalPost("foto_ed")), true, "marcar outra pessoa depois não apaga a marca");
  assert.equal(editado({ editedAt: 9, tagsEditedAt: 9, textEditedAt: 5 }), true);
});

test("aro: desenhado fora do fluxo, então o nome começa no mesmo ponto com e sem ele", () => {
  const av = `${PAGE} > header.post-head > a.avatar-link.post-head-avatar.has-recent`;
  assert.match(val(av, "margin") || "0", /^0/);
  assert.match(val(av, "border") || "0", /^(0|none)/);
});

test("post recebido com texto malformado some sozinho: os outros cartões continuam na tela", (t) => {
  const aviso = t.mock.method(console, "warn", () => {});
  const bom = (id) => ({ ...base, id });
  const ruins = {
    comunidade: { communityId: "\ud800", communityTitle: "Praça" },
    id: { id: "p\ud800" },
    autor: { author: "vx_\ud800" },
    republicação: { originalId: "\ud800", excerpt: "x" },
  };
  for (const [nome, ruim] of Object.entries(ruins)) {
    const posts = [bom("a"), { ...bom("ruim"), ...ruim }, bom("b")];
    const main = { innerHTML: "", querySelector: () => null, querySelectorAll: () => [] };
    render.renderFeed(main, posts);
    assert.deepEqual([...main.innerHTML.matchAll(/<article[^>]* data-id="([^"]*)"/g)].map((m) => m[1]), ["a", "b"], nome);
  }
  assert.equal(aviso.mock.callCount(), 4, "o descarte fica no console");
});
