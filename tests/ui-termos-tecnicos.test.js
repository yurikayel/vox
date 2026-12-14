/**
 * Texto das telas comuns (fundar comunidade, regras, proposta, voto, escrever post, barra da comunidade):
 * nada de jargão técnico à vista de quem entra. Termos técnicos só em telas de operação.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const ARQUIVOS = [
  "client/js/render/profile-compose-wizards.js",
  "client/js/render/compose-chrome.js",
  "client/js/render/community-governance.js",
  "client/js/render/community-topics.js",
  "client/js/render/community-toolbar.js",
  "client/js/render/proposal.js",
  "client/js/render/vote.js",
  "client/js/render/community-neighbors.js",
  "client/js/app/account-exit-banner.js",
];

/** Termos que não podem voltar nas telas comuns. */
const PROIBIDOS = [
  /\(slug\)/,
  /Assinatura criptográfica/,
  /malha de pares/,
  /Diff unificado/,
  /@@ -1,2/,
  /Disparar Webhook/,
  /Discord \/ Slack/,
  /💾 Gênesis/,
  /marco de corte/,
  /anti-brigading/,
  /anti-spam/,
  /Quarentena para chave/,
  /chave ECDSA/,
  /Ecoar no QG/,
  /Disparar Webhook/,
  /Espelho relay/,
  /<code>\$\{escapeHtml\(code\)\}<\/code>/,
];

/** Texto que a pessoa lê: tira comentários, para o aviso não pegar a documentação do código. */
function textoVisivel(arquivo) {
  return readFileSync(arquivo, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

for (const arquivo of ARQUIVOS) {
  test(`termos técnicos — ${arquivo} não traz jargão nas telas comuns`, () => {
    const texto = textoVisivel(arquivo);
    for (const termo of PROIBIDOS) assert.doesNotMatch(texto, termo, `${arquivo}: ${termo}`);
  });
}
