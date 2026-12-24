/**
 * Varredura de jargão nas telas principais: Praça, Comunidades, Vote, DM e Mesa. Lê os módulos que montam cada tela
 * e reprova se o texto que a pessoa lê (rótulos, botões, avisos, `title`, `aria-label`, `placeholder`) trouxer termo
 * técnico de rede. Ids, classes, chaves de armazenamento, comentários e mensagens de log ficam de fora
 * (`tests/helpers/texto-de-tela.js`); os termos só contam como palavra solta, então `data-peer` ou `peerId` não pegam.
 * No fim, as palavras fixas do produto, em todo o cliente: a ação é "Publicar" (nunca "Postar") e os pontos do
 * personagem são "Vida" (nunca "PV").
 */
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { screenTexts, visibleFromHtml } from "./helpers/texto-de-tela.js";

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

test("jargão nas telas — a varredura pega o termo no texto e ignora id, classe e comentário", () => {
  const pega = (t) => TERMOS.some((re) => re.test(visibleFromHtml(t)));
  assert.equal(pega('<span class="badge">Na malha</span>'), true);
  assert.equal(pega('<button title="Conectar peer">Ok</button>'), true);
  assert.equal(pega('<input placeholder="Chave pública">'), true);
  assert.equal(pega('<button data-peer="x" class="post-local-sync-hint" id="dm-peer-input">Ok</button>'), false);
  assert.equal(pega("queued-relay"), false);
  assert.equal(pega("Cada um de nós vota uma vez."), false);
});

/**
 * Palavras que o produto não usa e a que vale no lugar. O substantivo "post" continua. "PV" conta também em "PV/PM"
 * e só em maiúsculas; `-` e `_` colados são de id ou classe.
 */
const PALAVRAS_FIXAS = [
  { certa: "Publicar", re: /(?<![\p{L}\p{N}_-])(?:re)?post(?:ar|ando|ad[oa]s?|a|am|e|em|ou|ei|amos|aram|aria)(?![\p{L}\p{N}_-])/iu },
  { certa: "Vida", re: /(?<![\p{L}\p{N}_-])PVs?(?![\p{L}\p{N}_-])/u },
];

/** Módulos e páginas do cliente versionados, menos o código de terceiros. */
function arquivosDoCliente() {
  const raiz = path.join(ROOT, "../..");
  const lista = execFileSync("git", ["ls-files", "-z", "client/*.js", "client/*.html"], { cwd: raiz, encoding: "utf8" });
  return lista.split("\0").filter((f) => f && !f.startsWith("client/vendor/")).map((f) => path.join(raiz, f));
}

/** Textos de tela de um módulo (com as mensagens de erro) ou de uma página HTML. */
function textosDoCliente(arquivo) {
  if (arquivo.endsWith(".js")) return screenTexts(arquivo, { errors: true });
  return [visibleFromHtml(readFileSync(arquivo, "utf8").replace(/<!--[\s\S]*?-->|<(script|style)\b[\s\S]*?<\/\1>/g, " "))];
}

/** Lista "use X: trecho" das palavras trocadas num texto de tela. */
const trocadas = (texto) => PALAVRAS_FIXAS.filter(({ re }) => re.test(texto)).map(({ certa, re }) => `use "${certa}": ${texto.slice(Math.max(0, texto.search(re) - 40)).replace(/\s+/g, " ").slice(0, 90)}`);

test('palavras fixas — nenhum texto do cliente diz "Postar" nem "PV"', () => {
  const arquivos = arquivosDoCliente();
  assert.ok(arquivos.length > 300, `a varredura leu só ${arquivos.length} arquivos`);
  const erros = arquivos.flatMap((f) => textosDoCliente(f).flatMap(trocadas).map((t) => `${path.basename(f)}: ${t}`));
  assert.deepEqual(erros, []);
});

test("palavras fixas — a varredura pega rótulo, atributo e frase, e deixa passar o substantivo e os ids", () => {
  const pega = (t) => trocadas(visibleFromHtml(t)).length > 0;
  for (const t of ["<b>Postar</b>", '<a aria-label="Postar agora">+</a>', "Postando…", "+1 PV", "Defesa, PV/PM", '<i title="PV de Ana"></i>']) {
    assert.equal(pega(t), true, t);
  }
  for (const t of ["Novo post", "Posts", "Publicando…", "Dado de Vida", '<a id="btn-postar" class="pv">Publicar</a>', "hp_current"]) {
    assert.equal(pega(t), false, t);
  }
});
