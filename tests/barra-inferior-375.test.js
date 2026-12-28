/**
 * @file Garante que a barra inferior do celular em 375 px dê folga real ao rótulo "Comunidades" em uma linha
 * mesmo com fontes mais largas no Linux CI (#1031): sem `padding-inline` largo na barra, sem `gap` roubando
 * largura das 5 colunas e com o termo preferido do `clamp()` mantendo o piso de 10 px sem passar de 10,2 px em 375 px.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import * as css from "./helpers/css-contrato.js";
import { regrasAchatadas } from "./helpers/css-regras-estaticas.js";

const REGRAS_AGORA = regrasAchatadas(css.readCss("agora.css"));
const REM_PX = 16;
const LARGURA_CELULAR = 375;

/**
 * Última regra para o seletor informado que contém a propriedade pedida.
 * @param {string} seletor Seletor CSS exato.
 * @param {string} prop Propriedade CSS esperada.
 * @returns {string|undefined} Valor declarado, ou `undefined`.
 */
function ultimaDeclaracao(seletor, prop) {
  return REGRAS_AGORA.filter((r) => r.seletor === seletor && r.corpo.has(prop)).at(-1)?.corpo.get(prop);
}

test("barra inferior em 375 px: coluna alargada (padding-inline <= 2px e gap 0) para caber 'Comunidades'", () => {
  const padRaw = ultimaDeclaracao(".agora-ui .app-sidebar.tab-bar", "padding-inline");
  assert.ok(padRaw, "padding-inline explícito em .agora-ui .app-sidebar.tab-bar");
  const padPx = Number.parseFloat(padRaw);
  assert.ok(padPx <= 2, `padding-inline deveria ser <= 2px, recebeu: ${padRaw}`);

  const gapRaw = ultimaDeclaracao(".agora-ui .tab-nav", "gap");
  assert.equal(gapRaw, "0", `gap em .agora-ui .tab-nav deveria ser 0, recebeu: ${gapRaw}`);
});

test("barra inferior em 375 px: rótulo mantém piso de 10 px e cabe em 74,2 px com fontes Linux", () => {
  const fontRaw = ultimaDeclaracao(".agora-ui .tab-item .tab-label", "font-size");
  const match = /clamp\(\s*([\d.]+)rem\s*,\s*([\d.]+)vw\s*,\s*([\d.]+)rem\s*\)/.exec(fontRaw ?? "");
  assert.ok(match, `font-size esperado em clamp(rem, vw, rem), recebeu: ${fontRaw}`);
  const floorPx = Number.parseFloat(match[1]) * REM_PX;
  const at375Px = (Number.parseFloat(match[2]) / 100) * LARGURA_CELULAR;
  assert.ok(floorPx >= 10, `piso abaixo de 10 px: ${floorPx}`);
  assert.ok(at375Px <= 10.2, `rótulo em 375 px muito largo (${at375Px.toFixed(3)} px > 10.2 px): ${fontRaw}`);

  // DejaVu Sans (Linux CI) não tem peso 600: 600 sobe para 700 (negrito, ~20% mais largo) e estoura 75 px em "Comunidades".
  const weightRaw = ultimaDeclaracao(".agora-ui .tab-item .tab-label", "font-weight");
  const weight = Number.parseInt(weightRaw ?? "", 10);
  assert.ok(Number.isFinite(weight) && weight <= 500, `font-weight deve ser <= 500 para não cair em negrito no Linux, recebeu: ${weightRaw}`);

  const svAgoraRegras = regrasAchatadas(css.readCss("sv-agora.css"));
  const svTracking = svAgoraRegras.filter((r) => r.seletor === ".agora-ui .tab-item .tab-label" && r.corpo.has("letter-spacing")).at(-1)?.corpo.get("letter-spacing");
  const agoraTracking = ultimaDeclaracao(".agora-ui .tab-item .tab-label", "letter-spacing");
  assert.ok(Number.parseFloat(agoraTracking ?? "0") < 0, `letter-spacing em agora.css deve dar folga (< 0), recebeu: ${agoraTracking}`);
  assert.ok(Number.parseFloat(svTracking ?? "0") < 0, `letter-spacing em sv-agora.css deve dar folga (< 0), recebeu: ${svTracking}`);
});
