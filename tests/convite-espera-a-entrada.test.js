/**
 * @file Convite de mesa (`wireDungeonView` com `joinP2p`): sem a entrada completa nada é conectado, e o aviso diz o
 * porquê; com a entrada completa o convite segue como sempre.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { wireDungeonView } from "../client/js/dungeon/dungeon-controller.js";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { generateRoomKey } from "../client/js/dungeon/vtt-sync-codec.js";
import { drainMicrotasks, waitUntil } from "./helpers/wait-until.js";

function makeHost() {
  return { dataset: {}, innerHTML: "", listeners: {}, ownerDocument: { querySelector: () => null }, addEventListener(t, fn) { this.listeners[t] = fn; }, querySelector: () => null };
}

class Channel {
  static opened = 0;
  constructor() { Channel.opened += 1; }
  set onmessage(_fn) {}
  postMessage() {}
  close() {}
}

function openInvite(entryHold) {
  globalThis.localStorage?.clear();
  globalThis.BroadcastChannel = Channel;
  Channel.opened = 0;
  const state = createDungeonSessionState();
  globalThis.location = { hash: `#/dungeon/entrar/convite-espera?gm=vx_gm#k=${generateRoomKey()}` };
  wireDungeonView(makeHost(), { screen: "mesa", state, joinP2p: true, entryHold });
  return state;
}

test("convite com a entrada por fazer: nada conecta e o aviso manda concluir a entrada", async () => {
  const state = openInvite(() => "entrada");
  await waitUntil(() => state.campaignNotice, 1000);
  assert.match(state.campaignNotice, /conclua primeiro a sua entrada/);
  await drainMicrotasks();
  assert.equal(state.joinMode === "p2p_player", false);
  assert.equal(Channel.opened, 0, "nenhum canal aberto");
  assert.ok(!state.syncPeer, "nenhum par criado");
});

test("convite de conta que a idade não deixa entrar: nada conecta e o aviso é de erro", async () => {
  const state = openInvite(() => "idade");
  await waitUntil(() => state.campaignNotice, 1000);
  assert.match(state.campaignNotice, /faixa de idade/);
  assert.equal(state.noticeError, true);
  await drainMicrotasks();
  assert.equal(Channel.opened, 0);
  assert.ok(!state.syncPeer);
});

test("convite com a entrada completa conecta como antes, sem passo a mais", async () => {
  const state = openInvite(() => "");
  await waitUntil(() => state.joinMode === "p2p_player", 1000);
  assert.ok(Channel.opened > 0);
  state.syncPeer?.close?.();
});

test("o aviso de espera some quando a entrada fecha ou quando já não há convite; outro aviso fica", async () => {
  const state = openInvite(() => "entrada");
  await waitUntil(() => state.campaignNotice, 1000);
  globalThis.location = { hash: "#/dungeon" };
  wireDungeonView(makeHost(), { screen: "acampamento", state, entryHold: () => "entrada" });
  await drainMicrotasks();
  assert.equal(state.campaignNotice, "", "sem convite pendente o aviso não vale");
  state.campaignNotice = "Outro aviso da mesa.";
  wireDungeonView(makeHost(), { screen: "acampamento", state, entryHold: () => "" });
  await drainMicrotasks();
  assert.equal(state.campaignNotice, "Outro aviso da mesa.", "só o texto da espera é retirado");
});

test("falta só o nome: o convite pede o nome (também o guardado na aba), e outros motivos não abrem o pedido", async () => {
  for (const [why, pede] of [["nome", 1], ["idade", 0], ["entrada", 0]]) {
    let abriu = 0;
    globalThis.localStorage?.clear();
    globalThis.BroadcastChannel = Channel;
    const state = createDungeonSessionState();
    globalThis.location = { hash: `#/dungeon/entrar/convite-nome?gm=vx_gm#k=${generateRoomKey()}` };
    wireDungeonView(makeHost(), { screen: "mesa", state, joinP2p: true, entryHold: () => why, askName: () => { abriu += 1; } });
    await waitUntil(() => state.campaignNotice, 1000);
    assert.equal(abriu, pede, `motivo ${why}`);
  }
});
