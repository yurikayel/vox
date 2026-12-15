/**
 * @file Tipografia sem caixa alta (consolidação com as telas de design): botões, selos, filtros, contadores e rótulos de
 * seção não usam `text-transform: uppercase`, e o rótulo da barra inferior do celular deixa os 9 px. Trava o contrato do
 * CSS pela cascata (especificidade e ordem das folhas de `client/index.html`). A medida no navegador (375 e 320 px, sem
 * rolagem horizontal e sem botão quebrando linha) fica no roteiro de QA ao vivo.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import * as css from "./helpers/css-contrato.js";
import { compararEspecificidade, especificidade, regrasAchatadas, ultimoCompound } from "./helpers/css-regras-estaticas.js";

/** Folhas carregadas antes de `sv-agora.css`, na ordem de `client/index.html`. */
const ANTERIORES = ["style.css", "agora.css", "sv-tokens.css"];
const SV = regrasAchatadas(css.readCss("sv-agora.css"));
/** Classes que a camada nova tira da caixa alta. */
const CLASSES = [
  "agora-btn", "agora-label", "agora-stat-label", "agora-filter-btn", "agora-pill", "agora-stamp", "feed-tab-chip",
  "post-pinned-ribbon", "profile-grid-stat-label", "profile-grid-tab", "compose-step-count", "dm-context-kicker", "genesis-brand-name"
];
const REM_PX = 16;

/**
 * Classe da lista que o último compound do seletor mira, ou `null`.
 * @param {string} seletor Seletor simples (sem vírgula).
 * @returns {string|null} Nome da classe.
 */
function classeAlvo(seletor) {
  const fim = ultimoCompound(seletor);
  return CLASSES.find((c) => new RegExp(`\\.${c}(?![\\w-])`).test(fim)) ?? null;
}

/**
 * Regra de `sv-agora.css` que tira a caixa alta da classe.
 * @param {string} classe Nome da classe.
 * @returns {{seletor: string, corpo: Map<string, string>}|undefined} Regra encontrada.
 */
function regraNova(classe) {
  return SV.find((r) => classeAlvo(r.seletor) === classe && r.corpo.get("text-transform") === "none");
}

test("cada classe da lista tem regra sem caixa alta em sv-agora.css", () => {
  for (const c of CLASSES) assert.ok(regraNova(c), `.${c} sem regra text-transform: none`);
});

test("a regra nova vence toda caixa alta das folhas anteriores (mesma especificidade ou maior)", () => {
  for (const nome of ANTERIORES) {
    for (const r of regrasAchatadas(css.readCss(nome))) {
      const valor = r.corpo.get("text-transform") ?? "";
      const classe = classeAlvo(r.seletor);
      if (!classe || !valor.startsWith("uppercase") || /:(?:hover|focus|active)/.test(r.seletor)) continue;
      assert.ok(!valor.includes("!important"), `${nome}: ${r.seletor} usa !important`);
      const nova = regraNova(classe);
      const cmp = compararEspecificidade(especificidade(nova.seletor), especificidade(r.seletor));
      assert.ok(cmp >= 0, `${nome}: ${r.seletor} vence ${nova.seletor}`);
    }
  }
});

test("rótulo da barra inferior do celular: sem caixa alta e com piso de 10 px", () => {
  const regra = regrasAchatadas(css.readCss("agora.css")).filter((r) => r.seletor === ".agora-ui .tab-item .tab-label" && r.corpo.has("text-transform")).at(-1);
  assert.ok(regra, "regra do rótulo no celular");
  assert.equal(regra.corpo.get("text-transform"), "none");
  const piso = /clamp\(([\d.]+)rem/.exec(regra.corpo.get("font-size") ?? "");
  assert.ok(piso && Number.parseFloat(piso[1]) * REM_PX >= 10, `font-size: ${regra.corpo.get("font-size")}`);
});

test("sv-agora.css segue sem !important", () => {
  css.assertNoImportant(css.readCss("sv-agora.css"), "sv-agora.css");
});
