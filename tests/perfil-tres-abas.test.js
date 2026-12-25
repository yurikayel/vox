/**
 * @file Perfil com três abas (Posts, Amizades e Sobre), iguais para a dona e para quem visita. Nota e conquistas saem da
 * tela sem apagar o que está guardado; o número de seguidores, que o app não conhece, também sai. Em perfil alheio a ação
 * principal é "Seguir", e as amizades da pessoa não aparecem. A 320 px os rótulos quebram linha em vez de serem cortados.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import * as social from "../client/js/social.js";
import * as profileNote from "../client/js/profile-note.js";
import { loadVoxelReceipts, saveVoxelReceipt, createVoxelReceipt } from "../client/js/voxels.js";
import { normalizeProfileTab, renderProfile, renderProfileTabContent } from "../client/js/render/profile.js";
import { readCss, ruleBody } from "./helpers/css-contrato.js";

const DONA = "vx_dona_tres_abas";
const OUTRA = "vx_outra_tres_abas";

/** HTML do perfil de `address`. */
function perfil(address, isSelf, opts = {}) {
  const main = { innerHTML: "" };
  renderProfile(main, address, opts.memberships || [], isSelf, opts);
  return main.innerHTML;
}

/** Textos das abas, na ordem. */
function abas(html) {
  const nav = /<nav class="profile-grid-tabs"[\s\S]*?<\/nav>/.exec(html)[0];
  return [...nav.matchAll(/<a [^>]*>([^<]*)<\/a>/g)].map((m) => m[1].trim());
}

/** Texto da linha de números. */
function numeros(html) {
  return /<div class="profile-grid-stats"[\s\S]*?<\/div>/.exec(html)[0].replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

test("as mesmas três abas para a dona e para quem visita, mesmo sem apresentação", () => {
  for (const html of [perfil(DONA, true), perfil(OUTRA, false)]) assert.deepEqual(abas(html), ["Posts", "Amizades", "Sobre"]);
});

test("nota e conquistas saem do Perfil, e o que está guardado continua no aparelho", async () => {
  profileNote.setNote(DONA, "volto já");
  saveVoxelReceipt(await createVoxelReceipt({ routeId: DONA, category: "agora", action: "agora_structured_proposal", amount: 10, proof: {} }));
  const antes = [profileNote.getNote(DONA)?.text, loadVoxelReceipts(DONA).length];
  assert.deepEqual(antes, ["volto já", 1]);
  for (const tab of ["posts", "about", "voxels"]) {
    const html = perfil(DONA, true, { activeTab: tab });
    assert.doesNotMatch(html, /profile-note-bubble|volto já|civic-highlight|Insígnias|Conquistas|voxel/i, tab);
  }
  assert.deepEqual([profileNote.getNote(DONA)?.text, loadVoxelReceipts(DONA).length], antes);
});

test("o link antigo de conquistas abre Posts, e o de seguidores abre Amizades", () => {
  assert.equal(normalizeProfileTab("voxels", true), "posts");
  assert.equal(normalizeProfileTab("followers", true), "following");
});

test("os números só dizem o que o aparelho sabe: sem seguidores, e sem 'seguindo' de outra pessoa", () => {
  social.toggleWatch(OUTRA);
  try {
    assert.equal(numeros(perfil(DONA, true)), "0 publicações 1 seguindo");
    const visita = perfil(OUTRA, false, { posts: [{ id: "a", title: "A" }], stats: { posts: 9, followers: 40, following: 12 } });
    assert.equal(numeros(visita), "1 publicação");
    assert.doesNotMatch(visita, /seguidor/i);
  } finally {
    social.toggleWatch(OUTRA);
  }
});

test("em perfil alheio, Seguir é a única ação principal e ocupa a linha; nada mais se chama Conectar", () => {
  const html = perfil(OUTRA, false);
  assert.match(html, /<button[^>]*profile-grid-btn-primary profile-grid-btn-main btn-watch-profile"[^>]*>\s*Seguir\s*</);
  assert.equal((html.match(/profile-grid-btn-primary/g) || []).length, 1);
  assert.doesNotMatch(html, /Conectar/);
  assert.match(html, /id="btn-qr-connect-link"/, "o código QR continua à mão");
});

test("Amizades de outra pessoa não mostra lista nem finge que está vazia", () => {
  social.toggleWatch("vx_amiga_minha");
  try {
    for (const tab of ["following", "followers"]) {
      const html = renderProfileTabContent(tab, { address: OUTRA, isCurrentWallet: false });
      assert.match(html, /As amizades de cada conta aparecem só para ela\./);
      assert.doesNotMatch(html, /vx_amiga_minha|Nenhuma|Encontrar pessoas/);
    }
    assert.match(renderProfileTabContent("following", { address: DONA, isCurrentWallet: true }), /vx_amiga_minha/);
  } finally {
    social.toggleWatch("vx_amiga_minha");
  }
});

test("posts salvos ficam em Sobre, só para a dona, e a página deles marca Sobre", () => {
  const link = new RegExp(`href="#/u/${DONA}\\?tab=saved"[^>]*>Posts salvos neste aparelho`);
  assert.match(perfil(DONA, true, { activeTab: "about" }), link);
  assert.doesNotMatch(perfil(OUTRA, false, { activeTab: "about" }), /tab=saved/);
  const salvos = perfil(DONA, true, { activeTab: "saved", savedPosts: [{ id: "s1", title: "S" }] });
  assert.match(salvos, /data-tab="about" aria-current="page"/);
  assert.match(salvos, /href="#\/t\/s1"/);
});

test("Sobre de outra pessoa: não mostra os meus estrelados como dela, e vazio diz isso", () => {
  const vazio = perfil(OUTRA, false, { activeTab: "about", starredPosts: [{ id: "meu", title: "Meu", body: "x", author: DONA }] });
  assert.doesNotMatch(vazio, /Estrelados|#\/t\/meu/);
  assert.match(vazio, /Nada por aqui ainda\./);
  assert.doesNotMatch(perfil(OUTRA, false, { activeTab: "about", readme: "oi" }), /Nada por aqui ainda/);
});

test("a 320 px: o botão quebra linha em vez de cortar o texto, e os números não são colunas espremidas", () => {
  const css = readCss("style.css");
  const celular = css.slice(css.indexOf("Ações do perfil: 2x2 no mobile"));
  const botao = ruleBody(celular, ".profile-grid-btn");
  assert.match(botao, /white-space: normal/);
  assert.doesNotMatch(botao, /ellipsis|overflow: hidden/);
  assert.match(ruleBody(css, ".profile-grid-tab"), /min-height: var\(--ui-target-min\)/, "aba só com texto não fica menor que o alvo de toque");
  const linha = ruleBody(readCss("agora.css"), ".agora-ui .profile-grid-stats");
  assert.match(linha, /flex-wrap: wrap/);
  assert.doesNotMatch(linha, /grid-template-columns/);
});
