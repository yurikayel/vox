/**
 * @file Alvos de toque de 44 px e campos de 16 px no celular (QA ao vivo, achados de toque e legibilidade): a régua é
 * textual, sobre `client/css/sv-agora.css`, que carrega depois de `style.css` e `agora.css` e por isso vence os empates.
 * A medição no navegador fica no roteiro de QA ao vivo (375 px); aqui só se trava o contrato do CSS.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import * as css from "./helpers/css-contrato.js";

const sv = css.readCss("sv-agora.css");
const agora = css.readCss("agora.css");

test("ícones do topo e botão de ícone têm 44 px (a regra base de agora.css vinha depois da de toque)", () => {
  for (const seletor of [".agora-topbar-icon", ".agora-icon-btn"]) {
    css.assertMinTarget(sv, seletor, 44);
    assert.match(css.ruleBody(sv, seletor), /(?:^|;)\s*width:\s*2\.75rem/);
    assert.match(css.ruleBody(sv, seletor), /(?:^|;)\s*height:\s*2\.75rem/);
  }
});

test("logo, tema, botões de perfil e nota crescem a 44 px de altura", () => {
  for (const seletor of [".agora-wordmark", ".theme-mode-toggle", ".agora-ui .profile-grid-btn", ".agora-ui .profile-note-bubble"]) {
    assert.match(css.ruleBody(sv, seletor), /min-height:\s*2\.75rem/, `${seletor}: min-height de 44 px`);
  }
  assert.match(css.ruleBody(sv, ".agora-wordmark"), /min-width:\s*2\.75rem/);
});

test("avatar, nome e links de texto ganham área de 44 px por ::after invisível, sem mudar o desenho", () => {
  const alvo = css.ruleBody(sv, ".avatar-link::after");
  assert.match(alvo, /content:\s*""/);
  assert.match(alvo, /height:\s*max\(100%,\s*2\.75rem\)/);
  assert.match(css.ruleBody(sv, ".avatar-link::after"), /position:\s*absolute/);
  assert.match(css.ruleBody(sv, ".voxpedia-section .desc a"), /position:\s*relative/);
  assert.doesNotMatch(css.ruleBody(sv, ".post-author::after"), /background|border/);
});

test("campos de texto, select e textarea usam 16 px (1rem) em tela estreita ou toque", () => {
  assert.match(sv, /@media \(max-width: 47\.99em\), \(pointer: coarse\)/);
  assert.match(css.ruleBody(sv, "select"), /font-size:\s*1rem/);
  assert.match(css.ruleBody(sv, "textarea"), /font-size:\s*1rem/);
  assert.ok(sv.includes('input:not([type="checkbox"]):not([type="radio"])'), "input de texto sem checkbox/radio");
});

test("Pessoas e Voxpedia: a aba aberta aparece na barra do celular; as outras seguem na gaveta", () => {
  const corpo = css.ruleBody(agora, ".agora-ui .tab-item--secondary:not(.active)");
  assert.match(corpo, /display:\s*none/);
  assert.equal(css.ruleBody(agora, ".agora-ui .tab-item--secondary").includes("display: none"), false);
});

test("a folha continua sem !important", () => {
  css.assertNoImportant(sv, "sv-agora.css");
});
