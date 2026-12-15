/**
 * Jargão técnico que ainda aparecia em textos de tela: selo de origem do post, número da comunidade,
 * tela de status, avisos para chats do grupo, conquistas, cópia da comunidade e selo de proposta.
 * Só olha o texto que a pessoa lê: comentários saem antes da busca, e os padrões não pegam ids nem
 * nomes de função (ex.: `btn-proposal-webhook-echo`, `loadPosseWebhooks`).
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ACHIEVEMENT_CATALOG } from "../client/js/voxels.js";
import { renderStatusPage } from "../client/js/render/status.js";
import { renderPosseWebhooksSection } from "../client/js/render/network-sections.js";

const ARQUIVOS = [
  "client/js/render/topic.js",
  "client/js/render/community-home.js",
  "client/js/render/status.js",
  "client/js/render/network-sections.js",
  "client/js/render/community-governance.js",
  "client/js/voxels.js",
  "client/js/app/screens-vote.js",
  "client/js/app/community-controls.js",
];

/** Termos que não podem aparecer em texto de tela. */
const PROIBIDOS = [
  /\b[Nn]a malha\b/,
  /\bMalha\b/,
  /malha de pares/i,
  /(?<![\w-])[Ww]ebhooks?\b/,
  /\bPOSSE\b/,
  /ECDSA/,
  /slug da comunidade|&lt;slug&gt;|\(slug\)/,
  /diff unificado/i,
  /anti-brigading/i,
  /Gênesis/,
  /\b(Discord|Slack)\b/,
  /\bPermaweb\b/,
  /blobs\/cache/,
  /SHA-256/,
  /\bnó (dedicado|de apoio)\b/,
];

/** Texto que a pessoa lê: tira comentários, para a busca não pegar a documentação do código. */
function textoVisivel(arquivo) {
  return readFileSync(arquivo, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

/**
 * Confere um texto contra a lista de termos proibidos.
 * @param {string} texto Texto de tela.
 * @param {string} onde Rótulo para a mensagem de falha.
 */
function semJargao(texto, onde) {
  for (const termo of PROIBIDOS) assert.doesNotMatch(texto, termo, `${onde}: ${termo}`);
}

for (const arquivo of ARQUIVOS) {
  test(`jargão restante — ${arquivo} sem termo técnico nos textos de tela`, () => {
    semJargao(textoVisivel(arquivo), arquivo);
  });
}

test("jargão restante — títulos e descrições das conquistas em português simples", () => {
  for (const a of ACHIEVEMENT_CATALOG) semJargao(`${a.title}\n${a.description}`, a.id);
});

test("jargão restante — tela de status sem nome de algoritmo", () => {
  const main = { innerHTML: "" };
  renderStatusPage(main, { gatewayHealth: { state: "all_ok", gateways: {} }, relayStatus: { online: true }, rtcStatus: {} });
  semJargao(main.innerHTML, "#/status");
  assert.match(main.innerHTML, /Assinatura da conta/);
});

test("jargão restante — Configurações de rede: aviso aos chats do grupo sem termo técnico", () => {
  const html = renderPosseWebhooksSection(["https://exemplo.org/aviso"]);
  semJargao(html.replace(/id="[^"]*"|for="[^"]*"/g, ""), "renderPosseWebhooksSection");
  assert.match(html, /https:\/\/exemplo\.org\/aviso/);
});
