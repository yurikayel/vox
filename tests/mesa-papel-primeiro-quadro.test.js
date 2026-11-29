/**
 * @file O 1º quadro da Mesa já mostra o papel certo. O estado nasce como mestre e o papel salvo só era aplicado depois, ao
 * ligar a tela; o quadro desenhado antes dizia "Visão: Mestre" até a leitura do cofre redesenhar, e um clique nessa janela
 * trocava o papel do estado (jogador → mestre) sem mudar o texto (nightly: E2E da Mesa a 390 px).
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { renderDungeonView } from "../client/js/dungeon/dungeon-controller.js";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { saveDungeonPrefs } from "../client/js/dungeon/dungeon-persistence.js";

const papel = (html) => html.match(/data-dungeon="toggle-viewer-role"[^>]*>([^<]*)</)?.[1].trim();

test("Mesa sem preferências: o 1º quadro, desenhado antes de ligar a tela, já é jogador", () => {
  globalThis.localStorage?.clear();
  const state = createDungeonSessionState();
  assert.equal(papel(renderDungeonView({ screen: "mesa", state })), "Visão: Jogador");
  assert.equal(state.viewerRole, "player");
});

test("Mesa com papel salvo: o 1º quadro mostra o salvo", () => {
  globalThis.localStorage?.clear();
  saveDungeonPrefs({ viewerRole: "gm" });
  const state = createDungeonSessionState();
  assert.equal(papel(renderDungeonView({ screen: "mesa", state })), "Visão: Mestre");
  globalThis.localStorage?.clear();
});

test("Mesa com papel de jogador salvo: o 1º quadro mostra jogador, não o padrão do estado", () => {
  globalThis.localStorage?.clear();
  saveDungeonPrefs({ viewerRole: "player" });
  const state = createDungeonSessionState();
  assert.equal(papel(renderDungeonView({ screen: "mesa", state })), "Visão: Jogador");
  assert.equal(state.viewerRole, "player");
  globalThis.localStorage?.clear();
});

test("jogador de convite P2P não recebe o papel das preferências no 1º quadro", () => {
  globalThis.localStorage?.clear();
  saveDungeonPrefs({ viewerRole: "gm" });
  const state = createDungeonSessionState({ viewerRole: "player", joinMode: "p2p_player" });
  renderDungeonView({ screen: "mesa", state });
  assert.equal(state.viewerRole, "player");
  globalThis.localStorage?.clear();
});
