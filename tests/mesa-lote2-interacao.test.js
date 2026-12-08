/**
 * @file Lote 2 da Mesa: dock de ferramentas recolhível (bottom sheet no celular), menu de ações do token,
 * iniciativa recolhível com PV na linha (sem vazar PV a jogador) e hierarquia de botões de Mensagens e Pacto.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readCss, ruleBody } from "./helpers/css-contrato.js";
import { createDefaultScene } from "../client/js/dungeon/vtt-scene-schema.js";
import { renderInitiativeHp, renderInitiativePanel, renderTacticalToolbar } from "../client/js/dungeon/screen-table-tactics.js";
import { renderPactStepHtml } from "../client/js/render/welcome-pact.js";

const src = (p) => readFileSync(new URL(`../client/${p}`, import.meta.url), "utf8");

test("dock: ferramentas ficam num <details> aberto no desktop, com os mesmos botões de ação", () => {
  const scene = createDefaultScene();
  const html = renderTacticalToolbar({ activeTool: "ruler" }, scene, scene.floors[0], true);
  assert.match(html, /<details class="sv-dock" data-dungeon-details="sv-dock" data-sv-dock open>/);
  assert.match(html, /<summary class="sv-dock-handle">/);
  assert.equal((html.match(/data-dungeon="select-tool"/g) || []).length, 8);
  assert.match(html, /data-tool="ruler"[^>]*aria-pressed="true"|aria-pressed="true"[^>]*data-tool="ruler"/);
});

test("dock: no celular nasce recolhido e o CSS o transforma em bottom sheet fixo", () => {
  globalThis.window = { matchMedia: () => ({ matches: true }) };
  try {
    const scene = createDefaultScene();
    const html = renderTacticalToolbar({ activeTool: "select" }, scene, scene.floors[0], false);
    assert.doesNotMatch(html, /data-sv-dock open/);
  } finally {
    delete globalThis.window;
  }
  const css = readCss("sv-mesa-visual.css");
  assert.match(css, /@media \(max-width: 40em\) \{\s*\.sv-dock \{\s*position: fixed;/);
});

test("menu do token: Revelar/Ocultar e Remover ficam no menu recolhido e só para o Mestre", () => {
  const code = src("js/dungeon/screen-table.js");
  assert.match(code, /<details class="sv-token-menu" data-dungeon-details="[^"]*"><summary[^>]*aria-label="Ações de \$\{tokName\}"/);
  assert.match(code, /sv-danger" data-dungeon="remove-token"/);
});

test("iniciativa: recolhível e com PV na linha, respeitando hpVisible para o jogador", () => {
  const scene = createDefaultScene();
  const [a] = scene.tokens;
  const tok = { ...a, hpCurrent: 7, hpMax: 20 };
  assert.match(renderInitiativeHp({ ...tok, hpVisible: "exact" }, false), /7\/20/);
  assert.match(renderInitiativeHp({ ...tok, hpVisible: "bar" }, false), /<progress[^>]*value="7"[^>]*max="20"/);
  assert.equal(renderInitiativeHp({ ...tok, hpVisible: "status" }, false), "");
  assert.match(renderInitiativeHp({ ...tok, hpVisible: "status" }, true), /7\/20/);
  assert.equal(renderInitiativeHp({ ...tok, hpCurrent: null }, true), "");
  const state = {
    viewerRole: "gm",
    selectedTokenId: "",
    initiative: { active: true, round: 1, turnIndex: 0, entries: [{ id: "e1", tokenId: a.tokenId, name: a.name, roll: 15, hidden: false }] },
  };
  const html = renderInitiativePanel(state, scene, true);
  assert.match(html, /<details class="sv-collapsible" data-dungeon-details="sv-initiative" data-sv-initiative open>/);
  assert.match(html, /class="sv-init-hp"/);
});

test("Mensagens e Pacto: uma ação principal por tela e as demais discretas (fantasma)", () => {
  assert.match(src("js/render/dm.js"), /id="btn-copy-my-dm-link" class="agora-btn agora-btn--ghost"/);
  const pact = renderPactStepHtml();
  assert.match(pact, /id="btn-pact-accept" class="agora-btn agora-btn--primary/);
  assert.match(pact, /id="btn-pact-settings" class="agora-btn agora-btn--ghost/);
  assert.equal((pact.match(/agora-btn--primary/g) || []).length, 1);
});
