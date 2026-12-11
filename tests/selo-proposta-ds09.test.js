/**
 * @file DS-09: o selo de estado da proposta tem rótulo único em português, sem jargão, legível sem emoji e sem cor,
 * e cada estado tem borda de forma própria no CSS.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { installFakeDom } from "./helpers/cov-t2-dom.mjs";

globalThis.fetch = () => Promise.reject(new Error("offline"));
installFakeDom();

const { renderProposalStatusBadge } = await import("../client/js/render/community-governance.js");
const css = readFileSync(new URL("../client/css/style.css", import.meta.url), "utf8");

const STATES = ["open", "merged", "rejected", "expired"];
const JARGAO = /merged|\byes\b|\bno\b|ADR-/i;

/**
 * Texto do selo sem tags HTML nem emoji.
 * @param {string} html
 * @returns {string}
 */
function textoPuro(html) {
  return html.replace(/<[^>]*>/g, "").replace(/\p{Extended_Pictographic}|\p{S}|\uFE0F/gu, "").trim();
}

test("DS-09: rótulo de cada estado é único, em português e sem jargão", () => {
  const rotulos = STATES.map((s) => textoPuro(renderProposalStatusBadge(s)));
  rotulos.forEach((r, i) => {
    assert.ok(/^\p{L}[\p{L} ]*$/u.test(r), `${STATES[i]}: rótulo limpo, veio "${r}"`);
    assert.doesNotMatch(r, JARGAO, `${STATES[i]}: sem jargão`);
  });
  assert.equal(new Set(rotulos).size, STATES.length, "rótulos distintos");
  assert.equal(textoPuro(renderProposalStatusBadge("merged")), "Aprovada");
});

test("DS-09: estado inclui classe própria e o estado desconhecido cai em votação", () => {
  for (const s of STATES) assert.match(renderProposalStatusBadge(s), new RegExp(`status-${s}\\b`));
  assert.equal(textoPuro(renderProposalStatusBadge("zzz")), textoPuro(renderProposalStatusBadge("open")));
});

test("DS-09: cada estado tem forma de borda própria, não só cor", () => {
  const formas = STATES.map((s) => {
    const bloco = css.match(new RegExp(`\\.status-pill\\.status-${s}\\s*\\{([^}]*)\\}`))?.[1] || "";
    const estilo = bloco.match(/border(?:-style)?:[^;]*?\b(solid|double|dashed|dotted)\b/)?.[1];
    assert.ok(estilo, `${s}: declara estilo de borda`);
    return estilo;
  });
  assert.equal(new Set(formas).size, STATES.length, `formas distintas, veio ${formas}`);
});
