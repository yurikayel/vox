/**
 * @file Contrato do atalho fixo "Denunciar": usa o mesmo handler da barra, folha registrada e sem prioridade forçada.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("atalho fixo reaproveita a ação safety-report", () => {
  assert.match(read("client/js/dungeon/screen-table-safety.js"), /sv-report-fab" data-dungeon="safety-report"/);
});

test("folha registrada, alvo de 44 px, acima da faixa de conta e sem !important", () => {
  const css = read("client/css/sv-mesa-denunciar.css");
  assert.match(read("client/js/dungeon/dungeon-layout-style.js"), /sv-mesa-denunciar\.css/);
  assert.doesNotMatch(css, /!important/);
  assert.match(css, /min-height: 2\.75rem/);
  assert.match(css, /--exit-banner-h/);
});
