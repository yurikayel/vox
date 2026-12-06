/**
 * @file Lote 4 da Mesa: avatar de iniciais, selo de turno e folha registrada, sem prioridade forçada.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { readCss } from "./helpers/css-contrato.js";
import { initialsOf, renderAvatar } from "../client/js/dungeon/sv-avatar.js";
import { createDefaultScene } from "../client/js/dungeon/vtt-scene-schema.js";
import { renderInitiativePanel } from "../client/js/dungeon/screen-table-tactics.js";
import { SV_SHEETS } from "../client/js/dungeon/dungeon-layout-style.js";

test("iniciais: uma palavra usa 2 letras, várias usam primeira e última, vazio vira ?", () => {
  assert.equal(initialsOf("Lyra"), "LY");
  assert.equal(initialsOf("Sentinela da Cripta"), "SC");
  assert.equal(initialsOf("Lyra (Você)"), "LV");
  assert.equal(initialsOf("  "), "?");
  assert.equal(initialsOf(undefined), "?");
});

test("avatar: decorativo e escapa o nome", () => {
  const html = renderAvatar("<b>x</b>", true);
  assert.match(html, /aria-hidden="true"/);
  assert.match(html, /is-gm/);
  assert.doesNotMatch(html, /<b>/);
});

test("iniciativa: linha traz avatar e o selo do turno atual", () => {
  const scene = createDefaultScene();
  const [a] = scene.tokens;
  const state = {
    initiative: { active: true, round: 1, turnIndex: 0, entries: [{ id: "e1", tokenId: a.tokenId, name: a.name, roll: 15, hidden: false }] },
  };
  const html = renderInitiativePanel(state, scene, true);
  assert.match(html, /class="sv-avatar"/);
  assert.match(html, /class="sv-turn-pill">◀ TURNO/);
});

test("folha de token registrada e sem !important", () => {
  assert.ok(SV_SHEETS.some((s) => s.href === "css/sv-mesa-token.css"));
  assert.doesNotMatch(readCss("sv-mesa-token.css"), /!important/);
});
