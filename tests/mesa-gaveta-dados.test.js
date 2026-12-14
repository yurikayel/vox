/**
 * @file Mesa no celular: a gaveta "Dados e crônica" fica logo abaixo do mapa, com a bandeja de dados, as últimas linhas
 * da crônica e o botão "Só para o Mestre" (antes só na Ficha). A rolagem secreta não aparece para o jogador: nem na
 * gaveta, nem na crônica, nem no resultado, nem no dado 3D que toma a tela do aparelho da mesa.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { readCss, assertNoImportant, assertVarsDefined, ruleBody } from "./helpers/css-contrato.js";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { renderTableScreen } from "../client/js/dungeon/screen-table.js";
import { ACTION_HANDLERS } from "../client/js/dungeon/dungeon-controller-actions.js";
import * as domFocus from "../client/js/dungeon/dungeon-dom-focus.js";
import { createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";
import { recordFormulaRoll } from "../client/js/dungeon/dungeon-persistence.js";

/** Decide se o dado 3D aparece; na base a função não existia, e o teste falha por asserção, não por importação. */
function isRollShownIn3d(roll, enabled) {
  assert.equal(typeof domFocus.isRollShownIn3d, "function", "dungeon-dom-focus exporta isRollShownIn3d");
  return domFocus.isRollShownIn3d(roll, enabled);
}

const fresh = (viewerRole, extra = {}) => createDungeonSessionState({ viewerRole, campaignId: "", syncPeer: null, ...extra });

/** Trecho da gaveta, do `<details>` de abertura até o seu `</details>` (a gaveta não tem `<details>` dentro). */
function gaveta(html) {
  const start = html.indexOf('data-dungeon-details="mesa-gaveta"');
  assert.ok(start > 0, "a Mesa tem a gaveta de dados e crônica");
  return html.slice(start, html.indexOf("</details>", start));
}

const linha = (speaker, text, visibility = "public") => ({ id: `${speaker}-${text}`, speaker, badge: "Rolagem", text, visibility });

test("a gaveta fica abaixo do mapa e dos atalhos dele, antes da lista de tokens e da crônica longa, com dados e o botão Só para o Mestre", () => {
  for (const role of ["gm", "player"]) {
    const html = renderTableScreen(fresh(role));
    const at = html.indexOf('data-dungeon-details="mesa-gaveta"');
    const hud = html.indexOf('data-dungeon-zone="mapHud"');
    assert.ok(at > html.indexOf('id="dungeon-vtt-canvas"'), `${role}: depois do mapa`);
    assert.ok(hud > html.indexOf('id="dungeon-vtt-canvas"'), `${role}: o HUD segue colado ao mapa`);
    assert.ok(at > hud, `${role}: depois do HUD (Mover, Rolar d20 e os painéis não ficam longe do mapa no celular)`);
    assert.ok(at < html.indexOf("dungeon-token-roster"), `${role}: antes da lista de tokens`);
    assert.ok(at < html.indexOf('aria-label="Crônica da Mesa"'), `${role}: antes da crônica longa`);
    const g = gaveta(html);
    assert.match(g, /data-dungeon="roll-d20"/);
    assert.match(g, /data-dungeon="roll-formula-form"/);
    assert.match(g, /<button type="button"[^>]*data-dungeon="roll-secret"[^>]*aria-pressed="false"[^>]*>Só para o Mestre<\/button>/);
    assert.equal(html.split('id="dungeon-roll-input"').length, 2, `${role}: a bandeja aparece uma vez só (ids únicos)`);
  }
});

test("o botão Só para o Mestre armado aparece pressionado e avisa que vale para a próxima rolagem", () => {
  const g = gaveta(renderTableScreen(fresh("gm", { rollSecret: true })));
  assert.match(g, /class="dungeon-chip-btn is-selected"[^>]*data-dungeon="roll-secret"[^>]*aria-pressed="true"/);
  assert.match(g, /próxima rolagem/);
});

test("as últimas três linhas visíveis da crônica ficam na gaveta; o segredo do Mestre não aparece para o jogador", () => {
  const chronicle = [linha("Ana", "abriu a porta"), linha("Bia", "achou a chave"), linha("Mestre", "Segredo do Mestre: 17", "gm"), linha("Caio", "subiu a escada"), linha("Duda", "acendeu a tocha")];
  const player = renderTableScreen(fresh("player", { chronicle, lastFormulaRoll: { ok: true, formula: "1d20", total: 17, rolls: [], visibility: "gm", label: "Segredo do Mestre" } }));
  assert.doesNotMatch(player, /Segredo do Mestre/);
  const g = gaveta(player);
  assert.doesNotMatch(g, /abriu a porta/);
  for (const t of ["achou a chave", "subiu a escada", "acendeu a tocha"]) assert.match(g, new RegExp(t));
  const gm = gaveta(renderTableScreen(fresh("gm", { chronicle })));
  assert.match(gm, /Segredo do Mestre: 17/);
  assert.doesNotMatch(gm, /achou a chave/);
});

test("Rolar d20 com Só para o Mestre armado sai secreto, desarma o botão e não mexe no dado à vista", async () => {
  const state = fresh("gm", { rollSecret: true });
  state.lastRoll = { dieSides: 20, value: 0, committed: false }; // valor que nenhum d20 tira: a comparação não depende da sorte
  const before = state.lastRoll.value;
  const res = await ACTION_HANDLERS["roll-d20"](state, { dataset: {} }, null, { store: createVttStore(createMemoryVttBackend()) });
  assert.equal(res.visibility, "gm");
  assert.equal(state.rolls.at(-1).visibility, "gm");
  assert.equal(state.rollSecret, false);
  assert.equal(state.lastRoll.value, before);
  const secretText = state.chronicle.at(-1).text;
  assert.ok(gaveta(renderTableScreen(state)).includes(secretText), "o Mestre vê");
  state.viewerRole = "player";
  assert.doesNotMatch(renderTableScreen(state), /Rolar d20: 1d20/, "o jogador não vê");
  assert.equal(isRollShownIn3d(res, true), false, "o dado 3D não mostra a rolagem secreta na tela da mesa");
});

test("fórmula com Só para o Mestre armado não troca o d20 à vista na bandeja", async () => {
  const state = fresh("gm", { rollSecret: true });
  state.lastRoll = { dieSides: 20, value: 0, committed: false }; // valor que nenhum d20 tira: a comparação não depende da sorte
  const before = state.lastRoll.value;
  const res = await recordFormulaRoll(state, "1d20+3 # Furtividade", { store: createVttStore(createMemoryVttBackend()) });
  assert.equal(res.visibility, "gm");
  assert.equal(state.lastRoll.value, before);
  await recordFormulaRoll(state, "1d20 # Público", { store: createVttStore(createMemoryVttBackend()) });
  assert.equal(state.lastRoll.value, state.rolls.at(-1).rolls[0].value, "a rolagem pública continua mostrando o d20");
});

test("o dado 3D mostra a rolagem pública e respeita a preferência desligada", () => {
  assert.equal(isRollShownIn3d({ ok: true, total: 5, visibility: "public" }, true), true);
  assert.equal(isRollShownIn3d({ ok: true, attack: { ok: true, visibility: "blind" } }, true), false);
  assert.equal(isRollShownIn3d({ ok: true, total: 5 }, false), false);
  assert.equal(isRollShownIn3d({ ok: false }, true), false);
});

test("folha da gaveta: alvo de 44 px no puxador, texto que quebra e sem !important", () => {
  const css = readCss("sv-mesa-dados.css");
  assertNoImportant(css, "sv-mesa-dados.css");
  assertVarsDefined(css, "sv-mesa-dados.css");
  assert.match(ruleBody(css, ".sv-mesa-gaveta > summary"), /min-height:\s*2\.75rem/);
  assert.match(ruleBody(css, ".sv-gaveta-linhas li"), /overflow-wrap:\s*anywhere/);
});
