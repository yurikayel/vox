/**
 * @file Gênero da marca: "a Vox" (feminino) e "o subVersus" (masculino). Cobre o detector e a varredura do repositório.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { findBrandGenderViolations, scanRepo, compareWithDebt } from "../scripts/brand-gender-audit.mjs";

const regras = (t, allowed) => findBrandGenderViolations(t, allowed).map((h) => h.match);

test("reprova artigo masculino antes de Vox, com maiúscula ou não", () => {
  for (const t of ["o Vox", "O Vox abre", "do Vox", "no Vox", "No Vox", "ao Vox", "pelo Vox", "num Vox"]) {
    assert.equal(findBrandGenderViolations(`Texto: ${t}.`).length, 1, t);
  }
});

test("aceita o gênero feminino da Vox e o masculino do subVersus", () => {
  for (const t of ["a Vox", "A Vox", "da Vox", "na Vox", "à Vox", "pela Vox", "o subVersus", "do subVersus", "no subVersus", "Abrir Vox"]) {
    assert.deepEqual(findBrandGenderViolations(t), [], t);
  }
});

test("reprova subVersus no feminino", () => {
  for (const t of ["a subVersus", "da subVersus", "na subVersus", "pela subVersus"]) {
    assert.equal(findBrandGenderViolations(t).length, 1, t);
  }
});

test("ignora URL, identificador, nome de arquivo e nome composto", () => {
  const ok = ["https://exemplo.org/o Vox", "https://github.com/yurikayel/vox/tree/main/o-Vox", "const oVox = 1; do_Vox();", "vox-embed.js e Vox.js", "o Vox Relay", "no Vox Populi", "o Vox PWA"];
  for (const t of ok) assert.deepEqual(findBrandGenderViolations(t), [], t);
});

test("reprova no fim de frase e em HTML", () => {
  assert.deepEqual(regras("Abra o Vox."), ["o Vox"]);
  assert.deepEqual(regras("<p>Bem-vindo ao Vox</p>"), ["ao Vox"]);
});

test("aceita só a frase exata da lista de exceções", () => {
  assert.deepEqual(regras("o Vox de terceiro", ["o Vox de terceiro"]), []);
  assert.deepEqual(regras("o Vox aqui", ["o Vox de terceiro"]), ["o Vox"]);
});

test("a catraca reprova arquivo novo ou pior, e dívida paga", () => {
  const hit = [{ line: 1, match: "o Vox", rule: "vox-feminino" }];
  assert.equal(compareWithDebt({ "a.js": hit }, {}).novos.length, 1);
  assert.equal(compareWithDebt({ "a.js": hit }, { "a.js": 1 }).novos.length, 0);
  assert.deepEqual(compareWithDebt({}, { "a.js": 1 }).pagos, ["a.js"]);
});

test("o repositório não tem gênero errado da marca fora da dívida", () => {
  const { novos } = compareWithDebt(scanRepo(), JSON.parse(fs.readFileSync(new URL("../scripts/brand-gender-debt.json", import.meta.url), "utf8")).arquivos);
  assert.deepEqual(novos, []);
});
