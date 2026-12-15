/**
 * @file Cair e voltar (R5), recarregar: o jogador que entrou pelo convite e recarrega a página numa tela interna do
 * subVersus (Grimório em `#/dungeon/ficha/...`, o Mapa em `#/dungeon/mesa/<mesa>`) volta à mesma mesa do Mestre, na
 * mesma tela e com o mesmo painel aberto (Crônica, Ficha), sem abrir o link de novo. Rota de outra mesa e aba que nunca
 * entrou por convite seguem como antes. Mestre e jogador na mesma origem (canal entre abas falso de `setup.js`).
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import * as guardian from "../client/js/app/screens-guardian-link.js";
import { wireDungeonView } from "../client/js/dungeon/dungeon-controller.js";
import { generateTableInvite } from "../client/js/dungeon/dungeon-scene-actions.js";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";
import * as codec from "../client/js/dungeon/vtt-sync-codec.js";
import { isPersonalStorageKey } from "../client/js/identity/local-wipe.js";
import { waitUntil } from "./helpers/wait-until.js";

const novaAba = () => new globalThis.localStorage.constructor();

function makeHost() {
  return {
    dataset: {},
    innerHTML: "",
    addEventListener() {},
    querySelector: () => null,
    ownerDocument: { querySelector: () => null },
  };
}

/** A página: `location.hash`, o `sessionStorage` da aba e os eventos da janela (`pagehide`). */
function novaPagina(aba) {
  const janela = new EventTarget();
  globalThis.sessionStorage = aba;
  globalThis.addEventListener = janela.addEventListener.bind(janela);
  globalThis.removeEventListener = janela.removeEventListener.bind(janela);
  return { sai: () => janela.dispatchEvent(new Event("pagehide")) };
}

async function mesaDoMestre() {
  const store = createVttStore(createMemoryVttBackend());
  const gm = createDungeonSessionState({ viewerRole: "gm", campaignId: "", syncPeer: null });
  const href = await generateTableInvite(gm, { store });
  return { gm, href, id: gm.campaignId };
}

/** Abre a rota na página, como o roteador faz depois de carregar: sessão nova da Mesa e a tela montada. */
function abreRota(hash, route) {
  globalThis.location = { hash };
  const state = createDungeonSessionState();
  wireDungeonView(makeHost(), { ...route, state, store: createVttStore(createMemoryVttBackend()) });
  return state;
}

const aoVivo = (state) => waitUntil(() => state.syncStatus === "ao_vivo", 2000);

/** Entra pelo convite numa aba nova e abre um painel; devolve a página e a sessão. */
async function entrouPeloConvite(mesa, painel = "") {
  const pagina = novaPagina(novaAba());
  const state = abreRota(mesa.href, { screen: "mesa", tableId: mesa.id, joinP2p: true });
  assert.ok(await aoVivo(state), "entrada inicial pelo convite");
  state.hudPanel = painel || null;
  return { pagina, state };
}

/** Recarrega a página: a sessão anterior sai (`pagehide`) e a rota abre com sessão nova, na mesma aba. */
function recarrega(antes, hash, route) {
  antes.pagina.sai();
  antes.state.syncPeer?.close();
  return abreRota(hash, route);
}

test("recarregar no Grimório (#/dungeon/ficha) devolve o jogador à mesa do Mestre, sem abrir o link de novo", async () => {
  const mesa = await mesaDoMestre();
  const antes = await entrouPeloConvite(mesa);
  const depois = recarrega(antes, "#/dungeon/ficha/lyra", { screen: "ficha", charId: "lyra" });
  assert.ok(await aoVivo(depois), `volta ao vivo (${depois.syncStatus})`);
  assert.equal(depois.joinMode, "p2p_player", "continua como jogador convidado");
  assert.equal(depois.campaignId, mesa.id, "na mesma mesa");
  depois.syncPeer?.close();
  mesa.gm.syncPeer?.close();
});

test("recarregar no Mapa da mesa com a Crônica aberta volta à mesma mesa com a Crônica aberta", async () => {
  const mesa = await mesaDoMestre();
  const antes = await entrouPeloConvite(mesa, "chronicle");
  const depois = recarrega(antes, `#/dungeon/mesa/${mesa.id}`, { screen: "mesa", tableId: mesa.id });
  assert.ok(await aoVivo(depois), `volta ao vivo (${depois.syncStatus})`);
  assert.equal(depois.campaignId, mesa.id);
  assert.equal(depois.hudPanel, "chronicle", "o painel aberto antes de recarregar volta aberto");
  depois.syncPeer?.close();
  mesa.gm.syncPeer?.close();
});

test("rota de outra mesa não puxa a aba de volta para a mesa do convite", async () => {
  const mesa = await mesaDoMestre();
  const antes = await entrouPeloConvite(mesa);
  const depois = recarrega(antes, "#/dungeon/mesa/outra-mesa", { screen: "mesa", tableId: "outra-mesa" });
  await waitUntil(() => depois.persistenceReady, 1000);
  assert.notEqual(depois.joinMode, "p2p_player", "a rota de outra mesa segue o caminho de sempre");
  mesa.gm.syncPeer?.close();
});

test("aba que nunca entrou por convite abre o Grimório como sempre, sem entrar em mesa nenhuma", async () => {
  novaPagina(novaAba());
  const state = abreRota("#/dungeon/ficha/lyra", { screen: "ficha", charId: "lyra" });
  await waitUntil(() => state.persistenceReady, 1000);
  assert.notEqual(state.joinMode, "p2p_player");
});

test("Sair rápido: recarregar depois não devolve a aba à mesa do convite", async () => {
  const mesa = await mesaDoMestre();
  const antes = await entrouPeloConvite(mesa);
  guardian.quickExit({ storage: globalThis.sessionStorage, local: novaAba(), go: () => {} });
  const depois = recarrega(antes, "#/dungeon/ficha/lyra", { screen: "ficha", charId: "lyra" });
  await waitUntil(() => depois.persistenceReady, 1000);
  assert.notEqual(depois.joinMode, "p2p_player", "o convite guardado saiu com o Sair rápido");
  mesa.gm.syncPeer?.close();
});

test("a chave do convite guardado é a mesma na Mesa e no Sair rápido, e sai no apagar-conta", () => {
  assert.equal(codec.GUEST_INVITE_KEY, "vox-vtt-convite");
  assert.equal(guardian.MESA_INVITE_KEY, codec.GUEST_INVITE_KEY, "a tela de ajuda usa a mesma chave que a mesa");
  assert.equal(isPersonalStorageKey(codec.GUEST_INVITE_KEY), true);
  assert.equal(codec.PLAYER_SEAT_KEY, "vox-vtt-assentos");
  assert.equal(isPersonalStorageKey(codec.PLAYER_SEAT_KEY), true, "o assento de jogador (localStorage) também é pessoal");
});
