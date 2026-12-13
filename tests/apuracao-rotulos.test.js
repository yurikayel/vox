/**
 * @file Rótulos da apuração: prazo inválido, resultado provisório e votos fora do prazo aparecem em português simples
 * (até 40 caracteres no rótulo), sem chave técnica e com forma além de cor.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { installFakeDom } from "./helpers/cov-t2-dom.mjs";

globalThis.fetch = () => Promise.reject(new Error("offline"));
installFakeDom();

const { renderProposalStatusBadge } = await import("../client/js/render/community-governance.js");
const { renderProposalTally, renderProposalVotingBox } = await import("../client/js/render/proposal.js");
const { TEXTOS_APURACAO } = await import("../client/js/render/community-governance.js");
const css = readFileSync(new URL("../client/css/style.css", import.meta.url), "utf8");

const TECNICO = /\binvalid\b|provisional|lateVotes|\bmerged\b/i;
const base = { yes: 2, no: 1, abstain: 0, totalEligible: 3, ineligibleCount: 0, state: "merged", provisional: false, lateVotes: [] };

/**
 * Texto visível, sem tags.
 * @param {string} html
 * @returns {string}
 */
const visivel = (html) => html.replace(/<[^>]*>/g, " ");

/**
 * Atributos e classes não contam como texto para a pessoa.
 * @param {string} html
 * @returns {string}
 */
const semTecnico = (html) => visivel(html);

test("prazo inválido: selo próprio, não vira 'Em votação'", () => {
  const html = renderProposalStatusBadge("invalid");
  assert.match(visivel(html), /Prazo inválido/);
  assert.doesNotMatch(visivel(html), /Em votação/);
  assert.match(html, /status-invalid/);
  assert.doesNotMatch(semTecnico(html), TECNICO);
});

test("rótulos curtos (até 40 caracteres)", () => {
  for (const { rotulo } of Object.values(TEXTOS_APURACAO)) assert.ok(rotulo.length <= 40, rotulo);
});

test("provisório, tardio e prazo inválido aparecem na apuração, sem chave técnica", () => {
  const prov = renderProposalTally({ ...base, provisional: true, lateVotes: [{}, {}] });
  assert.match(visivel(prov), /Resultado provisório/);
  assert.match(visivel(prov), /Votos fora do prazo: 2/);
  assert.match(visivel(prov), /não entram na contagem/);
  assert.doesNotMatch(semTecnico(prov), TECNICO);
  const inv = renderProposalTally({ ...base, state: "invalid" });
  assert.match(visivel(inv), /não tem um prazo válido/);
  assert.doesNotMatch(semTecnico(inv), TECNICO);
});

test("sem provisório nem voto tardio, nada extra aparece", () => {
  const html = renderProposalTally({ ...base, state: "open" });
  assert.doesNotMatch(html, /apuracao-nota/);
});

test("cédula de prazo inválido não diz 'encerrada' nem oferece voto", () => {
  const html = renderProposalVotingBox({ id: "p" }, { ...base, state: "invalid" }, { isEligible: true, isMember: true, userAddress: "a" });
  assert.match(visivel(html), /Não dá para votar/);
  assert.doesNotMatch(html, /vote-btn/);
  assert.doesNotMatch(semTecnico(html), TECNICO);
});

test("forma além de cor: símbolo no texto e borda própria no CSS", () => {
  assert.match(visivel(renderProposalStatusBadge("invalid")), /⚠/);
  const bloco = css.match(/\.status-pill\.status-invalid\s*\{([^}]*)\}/)?.[1] || "";
  assert.match(bloco, /border:[^;]*\bgroove\b/, "invalid usa borda groove, diferente de solid/double/dashed/dotted");
  for (const k of ["provisorio", "tardio", "invalido"]) assert.match(css, new RegExp(`\\.apuracao-nota-${k}\\s*\\{[^}]*border-left-style`));
});
