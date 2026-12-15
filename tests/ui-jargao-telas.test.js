/**
 * Varredura de jargão nas telas principais: Praça, Comunidades, Vote, DM e Mesa. Lê os módulos que montam cada tela
 * e reprova se o texto que a pessoa lê (rótulos, botões, avisos, `title`, `aria-label`, `placeholder`) trouxer termo
 * técnico de rede. Ids, classes, chaves de armazenamento, comentários e mensagens de log ficam de fora
 * (`tests/helpers/texto-de-tela.js`); os termos só contam como palavra solta, então `data-peer` ou `peerId` não pegam.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { screenTexts } from "./helpers/texto-de-tela.js";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "../client/js");

/** Palavra solta: sem letra, dígito, `-`, `_`, `.` ou `/` colados dos dois lados. */
const word = (src, flags = "iu") => new RegExp(`(?<![\\p{L}\\p{N}_./-])(?:${src})(?![\\p{L}\\p{N}_/-])`, flags);

/** Termos técnicos que não podem aparecer em texto de tela. */
const TERMOS = [
  word("peers?"),
  word("peer-to-peer"),
  word("relays?"),
  word("sync"),
  word("hash(?:es)?"),
  word("snapshots?"),
  word("payloads?"),
  word("P2P"),
  word("WebRTC"),
  word("nó"),
  word("nós (?:WebRTC|conectados|de apoio|opcionais)"),
  word("malha"),
  word("chave pública"),
];

/** Módulos de cada tela, por prefixo de nome dentro de uma pasta de `client/js`. */
const TELAS = {
  Praça: [
    ["render", /^(feed|topic|repost|home-agora|shell|compose-)/],
    ["app", /^(inline-composer|compose-topic|compose-reply|compose-inline|screens-home|home-agora)/],
    [".", /^(i18n-pt-br|permanence-notice)\.js$/],
    ["shared", /^local-advisory\.js$/],
  ],
  Comunidades: [["render", /^community/], ["app", /^(community|compose-community|screens-community)/]],
  Vote: [["render", /^(vote|proposal|assembly)/], ["app", /^(screens-vote|vote-|assembly-|compose-proposal|compose-poll)/]],
  DM: [["render", /^dm/], ["app", /^(screens-dm|dm-|aviso-roles-dm)/]],
  Mesa: [["dungeon", /^(screen-|dungeon-vtt-join|vtt-host-wire|vtt-rede-escolha|check-|notice-live)/]],
};

/**
 * Fora da varredura nesta rodada (parte 3), com teto: o número de textos com jargão só pode cair.
 * `render/voxpedia.js` é o glossário técnico (explica relay, WebRTC e P2P de propósito) e pede outra regra;
 * `render/network-steward.js` é o guia de quem sobe um servidor da comunidade, com termos de operação;
 * `dungeon/vtt-fairplay-driver.js` está travado para outra frente (aviso "não bate com o hash publicado").
 */
const PENDENTES = {
  "render/voxpedia.js": 25,
  "render/network-steward.js": 4,
  "dungeon/vtt-fairplay-driver.js": 1,
};

/** Arquivos `.js` de uma tela. */
function arquivosDaTela(regras) {
  return regras.flatMap(([dir, re]) =>
    readdirSync(path.join(ROOT, dir))
      .filter((f) => f.endsWith(".js") && re.test(f))
      .map((f) => path.join(ROOT, dir, f)),
  );
}

/** Lista "arquivo: termo → trecho" de cada texto de tela com jargão. */
function achados(arquivo) {
  const rel = path.relative(ROOT, arquivo).replace(/\\/g, "/");
  return screenTexts(arquivo).flatMap((texto) =>
    TERMOS.filter((re) => re.test(texto)).map((re) => `${rel}: ${re.source} → ${texto.trim().slice(0, 120)}`),
  );
}

for (const [tela, regras] of Object.entries(TELAS)) {
  test(`jargão nas telas — ${tela}: nenhum termo técnico no texto que a pessoa lê`, () => {
    const arquivos = arquivosDaTela(regras);
    assert.ok(arquivos.length > 0, `nenhum módulo encontrado para ${tela}`);
    assert.deepEqual(arquivos.flatMap(achados), []);
  });
}

/** Quantos textos de tela do arquivo trazem algum termo técnico. */
function textosComJargao(rel) {
  return screenTexts(path.join(ROOT, rel)).filter((texto) => TERMOS.some((re) => re.test(texto))).length;
}

for (const [rel, teto] of Object.entries(PENDENTES)) {
  test(`jargão nas telas — pendente da parte 3, ${rel}: no máximo ${teto} textos com jargão`, () => {
    assert.ok(textosComJargao(rel) <= teto, `${rel} passou do teto de ${teto} textos com jargão`);
  });
}

test("jargão nas telas — os módulos achados na revisão entram na varredura", () => {
  const cobertos = Object.values(TELAS).flatMap(arquivosDaTela).map((f) => path.relative(ROOT, f).replace(/\\/g, "/"));
  const esperados = ["permanence-notice.js", "shared/local-advisory.js", "render/shell-chrome.js", "render/shell-drawer.js",
    "render/shell-layout.js", "render/compose-chrome.js", "app/assembly-ui.js", "dungeon/vtt-rede-escolha.js"];
  assert.deepEqual(esperados.filter((rel) => !cobertos.includes(rel)), []);
});

test("jargão nas telas — a varredura pega o termo no texto e ignora id, classe e comentário", async () => {
  const { visibleFromHtml } = await import("./helpers/texto-de-tela.js");
  const pega = (t) => TERMOS.some((re) => re.test(visibleFromHtml(t)));
  assert.equal(pega('<span class="badge">Na malha</span>'), true);
  assert.equal(pega('<button title="Conectar peer">Ok</button>'), true);
  assert.equal(pega('<input placeholder="Chave pública">'), true);
  assert.equal(pega('<button data-peer="x" class="post-local-sync-hint" id="dm-peer-input">Ok</button>'), false);
  assert.equal(pega("queued-relay"), false);
  assert.equal(pega("Cada um de nós vota uma vez."), false);
});
