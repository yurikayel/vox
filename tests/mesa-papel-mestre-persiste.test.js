import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import * as scene from "../client/js/dungeon/dungeon-scene-actions.js";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";
import { hasStoredViewerRole, loadDungeonPrefs, saveDungeonPrefs } from "../client/js/dungeon/dungeon-persistence.js";

function limpa() {
  
  globalThis.localStorage?.clear?.();
}

test("#957: o Mestre que abre o convite grava o papel gm, para o F5 não o devolver a jogador", async () => {
  limpa();
  const state = createDungeonSessionState();
  assert.equal(state.viewerRole, "gm");
  assert.equal(hasStoredViewerRole(), false);
  await scene.generateTableInvite(state, { store: createVttStore(createMemoryVttBackend()) });
  assert.equal(hasStoredViewerRole(), true);
  assert.equal(loadDungeonPrefs().viewerRole, "gm");
  state.syncPeer?.destroy?.();
  state.syncPeer?.stop?.();
});

test("#957: não sobrescreve a escolha explícita de Prévia Jogador", async () => {
  limpa();
  saveDungeonPrefs({ viewerRole: "player" });
  const state = createDungeonSessionState();
  await scene.generateTableInvite(state, { store: createVttStore(createMemoryVttBackend()) });
  assert.equal(loadDungeonPrefs().viewerRole, "player");
  state.syncPeer?.destroy?.();
  state.syncPeer?.stop?.();
});
