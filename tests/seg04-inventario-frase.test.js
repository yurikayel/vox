/**
 * @file SEG-04 — inventário dos caminhos que levam a frase de recuperação para fora da tela: copiar para a área de
 * transferência, compartilhar, gerar arquivo (`Blob`, download). Varre os módulos que mostram, montam ou carregam a
 * frase (lista fixa + descoberta por quem usa as funções que entregam as palavras) e só falha se aparecer um
 * caminho que não está na lista aprovada abaixo. A lista registra o que existe hoje e por quê; não aprova nada novo.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as espree from "espree";

const CLIENT_JS = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "client", "js");

/** Módulos que mostram, montam ou carregam a frase (caminhos relativos a `client/js`). */
const PHRASE_MODULES = [
  "render/recovery-phrase.js",
  "app/screens-phrase-view.js",
  "app/screens-phrase.js",
  "app/phrase-print.js",
  "app/guardians-flow.js",
  "email-kit.js",
  "identity/account-phrase.js",
  "identity/recovery-phrase.js",
  "identity/identity-seed.js",
];

/** Quem usa uma destas funções recebe as palavras da frase e entra na varredura, mesmo sem estar na lista fixa. */
const PHRASE_CARRIERS = /\b(getAccountPhrase|renderPhraseWordsHtml|printPhraseCard|entropyToWords)\b/;

/** Caminhos de saída procurados no código (comentários não contam). */
const PATTERNS = {
  "clipboard.writeText": /\bclipboard\s*\??\.\s*writeText\b/,
  "navigator.share": /\bnavigator\s*\??\.\s*share\b/,
  "new Blob": /\bnew\s+Blob\b/,
  downloadBlob: /\bdownloadBlob\b/,
  createObjectURL: /\bcreateObjectURL\b/,
  'execCommand("copy")': /\bexecCommand\s*\(\s*["']copy["']/,
};

/**
 * Caminhos aprovados que existem hoje. Chave: `módulo → padrão`. Todos são do kit de acesso por e-mail
 * (`email-kit.js`), que só leva a frase se a pessoa marcar "incluir a frase" (vem desmarcado).
 */
const APPROVED = {
  "email-kit.js": {
    "clipboard.writeText": "copyEmailKit: copia o texto do e-mail do kit de acesso; a frase só vai nele com a caixa marcada",
    "new Blob": "downloadEmailKitFile: baixa o mesmo texto do kit como .txt; a frase só vai nele com a caixa marcada",
    downloadBlob: "downloadEmailKitFile: entrega do .txt do kit de acesso",
  },
};

/**
 * Código do arquivo sem comentários (os comentários viram espaços, preservando o resto).
 *
 * @param {string} file Caminho relativo a `client/js`.
 * @returns {string} Código sem comentários.
 */
function codeOf(file) {
  const src = fs.readFileSync(path.join(CLIENT_JS, file), "utf8");
  const { comments } = espree.parse(src, { ecmaVersion: "latest", sourceType: "module", comment: true, range: true });
  let out = src;
  for (const c of [...comments].reverse()) out = out.slice(0, c.range[0]) + " ".repeat(c.range[1] - c.range[0]) + out.slice(c.range[1]);
  return out;
}

/**
 * Todos os `.js` sob `client/js`, em caminhos relativos com `/`.
 *
 * @param {string} [dir] Pasta atual da recursão.
 * @returns {string[]} Caminhos relativos.
 */
function listJs(dir = CLIENT_JS) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const abs = path.join(dir, e.name);
    if (e.isDirectory()) return listJs(abs);
    return e.name.endsWith(".js") ? [path.relative(CLIENT_JS, abs).split(path.sep).join("/")] : [];
  });
}

/**
 * Módulos a varrer: a lista fixa mais quem usa as funções que entregam a frase.
 *
 * @returns {string[]} Caminhos relativos a `client/js`.
 */
function scannedModules() {
  const carriers = listJs().filter((f) => PHRASE_CARRIERS.test(codeOf(f)));
  return [...new Set([...PHRASE_MODULES, ...carriers])].sort();
}

/**
 * Caminhos de saída achados, no formato `módulo → padrão`.
 *
 * @returns {Array<{ file: string, pattern: string }>} Achados.
 */
function findExitPaths() {
  return scannedModules().flatMap((file) => {
    const code = codeOf(file);
    return Object.entries(PATTERNS).filter(([, re]) => re.test(code)).map(([pattern]) => ({ file, pattern }));
  });
}

test("SEG-04: os módulos da lista fixa existem (renomear exige atualizar o inventário)", () => {
  for (const file of PHRASE_MODULES) assert.ok(fs.existsSync(path.join(CLIENT_JS, file)), `sumiu: ${file}`);
});

test("SEG-04: os módulos de tela e de cartão da frase não copiam, não compartilham e não baixam", () => {
  const screenModules = ["render/recovery-phrase.js", "app/screens-phrase-view.js", "app/screens-phrase.js", "app/phrase-print.js"];
  const hits = findExitPaths().filter((h) => screenModules.includes(h.file));
  assert.deepEqual(hits, [], "a tela da frase não tem saída por cópia, compartilhamento ou arquivo");
});

test("SEG-04: nenhum caminho novo de cópia, compartilhamento ou download da frase fora da lista aprovada", () => {
  const unknown = findExitPaths().filter((h) => !APPROVED[h.file]?.[h.pattern]);
  assert.deepEqual(
    unknown,
    [],
    `caminho novo em módulo da frase: ${JSON.stringify(unknown)}. Se for intencional, registre em APPROVED (e no PR) com o motivo.`
  );
});

test("SEG-04: a varredura enxerga os caminhos aprovados de hoje (não é uma varredura vazia por engano)", () => {
  const seen = new Set(findExitPaths().map((h) => `${h.file}|${h.pattern}`));
  for (const [file, patterns] of Object.entries(APPROVED)) {
    for (const pattern of Object.keys(patterns)) assert.ok(seen.has(`${file}|${pattern}`), `não achou ${file} → ${pattern}`);
  }
});
