/**
 * @file Contrato do atalho fixo "Denunciar": usa o mesmo handler da barra, folha registrada e sem prioridade forçada.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { renderMesaReportFormHtml } from "../client/js/dungeon/mesa-report.js";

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

test("PM-111: Carta X e Denunciar fixos reaproveitam as ações da barra, e Outro motivo já vem marcado", () => {
  const safety = read("client/js/dungeon/screen-table-safety.js");
  assert.match(safety, /sv-report-fab sv-xcard-fab" data-dungeon="safety-xcard"/);
  assert.match(renderMesaReportFormHtml(), /value="outro" checked/);
  assert.match(read("client/css/sv-mesa-denunciar.css"), /\.sv-report-fab\.sv-xcard-fab/);
});

test("PM-111: Guardar denúncia fica fixo no rodapé da folha (visível sem rolar a 375x667)", () => {
  assert.match(read("client/js/dungeon/mesa-report.js"), /sv-safety-actions sv-report-actions"><button type="submit"/);
  assert.match(read("client/css/sv-mesa-denunciar.css"), /\.sv-report-actions \{[^}]*position: sticky;[^}]*bottom: 0/);
});
