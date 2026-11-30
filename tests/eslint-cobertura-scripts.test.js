/**
 * @file O lint que o CI e o `npm run validate` rodam (`lint:all`, e o `lint` do dia a dia) passa por todas as pastas de
 * código de produção do cliente: `client/aviso`, `client/embed`, `client/boot-frame-guard.js`, `client/vendor` e `workers`.
 * Sem isso a configuração do ESLint (conferida em `eslint-cobertura.test.js`) vale no papel e o comando nunca olha o arquivo.
 * O teste lê os padrões do `package.json` e roda `lintFiles` com eles, para provar que cada um acha arquivos reais, que
 * não ficam fora da configuração e que a lista de padrões do comando os inclui.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ESLint } from "eslint";

const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));

/** Padrões do comando `eslint …` de um script do package.json, sem as aspas. */
function padroes(script) {
  const linha = pkg.scripts[script];
  assert.ok(linha, `o script ${script} existe`);
  return [...linha.matchAll(/"([^"]+)"|(\S+)/g)].map((m) => m[1] ?? m[2]).filter((t) => t !== "eslint" && !t.startsWith("--"));
}

/** O que cada pasta precisa ter: o padrão no comando e um arquivo real que ele acha. */
const COBERTURA = [
  ["client/aviso/**/*.js", "client/aviso/aviso-link.js"],
  ["client/embed/**/*.js", "client/embed/vox-embed.js"],
  ["client/boot-frame-guard.js", "client/boot-frame-guard.js"],
  ["client/vendor/**/*.js", "client/vendor/arweave-1.15.7.bundle.js"],
  ["workers/**/*.js", "workers/turn/"],
];

for (const script of ["lint", "lint:all"]) {
  test(`${script}: o comando inclui cada pasta de produção do cliente e os workers`, () => {
    const lista = padroes(script);
    for (const [padrao] of COBERTURA) assert.ok(lista.includes(padrao), `${script} não inclui ${padrao} (${lista.join(" ")})`);
  });
}

test("lintFiles com os padrões reais de lint:all acha o arquivo de cada pasta e nenhum fica fora da configuração", async () => {
  const eslint = new ESLint({ cwd: process.cwd() });
  const nova = padroes("lint:all").filter((p) => COBERTURA.some(([padrao]) => padrao === p));
  assert.equal(nova.length, COBERTURA.length, "os cinco padrões estão no comando");
  const resultados = await eslint.lintFiles(nova);
  const caminhos = resultados.map((r) => r.filePath.replace(/\\/g, "/"));
  for (const [padrao, arquivo] of COBERTURA) {
    assert.ok(caminhos.some((c) => c.includes(`/${arquivo}`)), `o padrão ${padrao} não achou ${arquivo}`);
  }
  const fora = resultados.filter((r) => r.messages.some((m) => /ignored|no matching configuration/i.test(m.message)));
  assert.deepEqual(fora.map((r) => r.filePath), [], "nenhum arquivo dessas pastas fica sem configuração");
  assert.equal(resultados.reduce((n, r) => n + r.errorCount, 0), 0, "e todos passam como estão");
});

test("o vendor só tem as 3 regras de eval: um update legítimo desliga com eslint-disable no topo, revisado no PR", async () => {
  const eslint = new ESLint({ cwd: process.cwd() });
  const [com] = await eslint.lintText('/* eslint-disable no-new-func */\nconst f = new Function("return this");\n', { filePath: "client/vendor/arweave-1.15.7.bundle.js" });
  assert.equal(com.errorCount, 0, "com o eslint-disable no topo o update passa");
  const [sem] = await eslint.lintText('const f = new Function("return this");\n', { filePath: "client/vendor/arweave-1.15.7.bundle.js" });
  assert.deepEqual(sem.messages.map((m) => m.ruleId), ["no-new-func"], "sem o comentário reprova");
});
