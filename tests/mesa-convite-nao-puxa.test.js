/**
 * @file O convite guardado na aba (`vox-vtt-convite`) devolve à mesa só quem segue convidado nela: criar, abrir,
 * restaurar ou conduzir outra campanha o encerra; ele vale só para a conta que entrou; a chave de Mestre nunca vira
 * identidade de jogador; e o Acampamento de quem entrou por convite lista as campanhas do aparelho.
 * Mestre e jogador na mesma origem (canal entre abas falso de `setup.js`).
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { renderDungeonView, wireDungeonView } from "../client/js/dungeon/dungeon-controller.js";
import { createAndSelectCampaign, openSavedCampaign } from "../client/js/dungeon/dungeon-persistence.js";
import { saveRestoredPackage } from "../client/js/dungeon/dungeon-restore.js";
import { generateTableInvite } from "../client/js/dungeon/dungeon-scene-actions.js";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { leaveCampaignRoom } from "../client/js/dungeon/dungeon-sync-bridge.js";
import { attachVttPlayerJoin } from "../client/js/dungeon/dungeon-vtt-join.js";
import { createCampaign } from "../client/js/dungeon/vtt-schema.js";
import { createMemoryVttBackend, createVttStore, setVttAccountResolver } from "../client/js/dungeon/vtt-store.js";
import { GUEST_INVITE_KEY } from "../client/js/dungeon/vtt-sync-codec.js";
import { waitUntil } from "./helpers/wait-until.js";

const GRIMORIO = { screen: "ficha", charId: "lyra" };
const ACAMPAMENTO = { screen: "acampamento" };
const abertas = [];

const novoDisco = () => createVttStore(createMemoryVttBackend());
const novaSessao = (extra = {}) => {
  const state = createDungeonSessionState(extra);
  abertas.push(state);
  return state;
};
const convite = () => globalThis.sessionStorage.getItem(GUEST_INVITE_KEY);

test.beforeEach(() => { globalThis.sessionStorage = new globalThis.localStorage.constructor(); });
test.afterEach(() => {
  abertas.splice(0).forEach((s) => leaveCampaignRoom(s));
  setVttAccountResolver(() => "");
});

async function mesaAlheia() {
  const gm = novaSessao({ viewerRole: "gm" });
  return { gm, href: await generateTableInvite(gm, { store: novoDisco() }), id: gm.campaignId };
}

/** Abre a rota na página com a sessão dada, como o roteador faz a cada tela. */
function navega(state, store, route, hash = "#/dungeon") {
  globalThis.location = { hash };
  const host = { dataset: {}, innerHTML: "", addEventListener() {}, querySelector: () => null, ownerDocument: { querySelector: () => null } };
  wireDungeonView(host, { ...route, state, store });
}

/** Entra na mesa alheia pelo convite; a aba guarda o convite. */
async function convidado(mesa, store = novoDisco()) {
  const state = novaSessao();
  navega(state, store, { screen: "mesa", tableId: mesa.id, joinP2p: true }, mesa.href);
  assert.ok(await waitUntil(() => state.syncStatus === "ao_vivo", 2000), "entrou pelo convite");
  assert.ok(convite(), "a aba guardou o convite");
  return { state, store };
}

/** Toca em Grimório e em Acampamento e confere que a sessão segue na campanha própria, com o mesmo par. */
async function segueNaPropria(state, store, id) {
  const { syncPeer, vttKeypair } = state;
  for (const rota of [GRIMORIO, ACAMPAMENTO]) {
    navega(state, store, rota);
    assert.ok(!(await waitUntil(() => state.joinMode === "p2p_player", 150)), `${rota.screen}: não vira jogador da mesa alheia`);
    assert.equal(state.campaignId, id);
    assert.equal(state.syncPeer, syncPeer, "o par da mesa própria segue o mesmo");
    assert.equal(state.vttKeypair, vttKeypair);
  }
}

test("criar e conduzir a própria campanha encerra o convite: Grimório e Acampamento não puxam de volta", async () => {
  const { state, store } = await convidado(await mesaAlheia());
  const minha = await createAndSelectCampaign(state, "Minha", { store });
  assert.equal(convite(), null);
  await generateTableInvite(state, { store });
  assert.ok(state.syncPeer, "conduz a própria mesa");
  await segueNaPropria(state, store, minha.id);
});

test("abrir uma campanha salva encerra o convite", async () => {
  const { state, store } = await convidado(await mesaAlheia());
  await store.saveCampaign(createCampaign({ id: "minha", name: "Minha" }));
  await openSavedCampaign(state, "minha", store);
  assert.equal(convite(), null);
  await segueNaPropria(state, store, "minha");
});

test("restaurar um backup encerra o convite", async () => {
  const { state, store } = await convidado(await mesaAlheia());
  await saveRestoredPackage(state, { campaign: createCampaign({ id: "copia", name: "Cópia" }), blobs: new Map() }, store, "voxrpg-zip");
  assert.equal(convite(), null);
  await segueNaPropria(state, store, "copia");
});

test("recarregar na rota da própria campanha encerra o convite", async () => {
  const { store } = await convidado(await mesaAlheia());
  await store.saveCampaign(createCampaign({ id: "minha", name: "Minha" }));
  const depois = novaSessao();
  navega(depois, store, { screen: "mesa", tableId: "minha" });
  assert.ok(await waitUntil(() => depois.campaignId === "minha", 1000));
  await segueNaPropria(depois, store, "minha");
  assert.equal(convite(), null);
});

test("o convidado que toca em Jogar na Mesa da própria campanha sai da mesa alheia e abre a dele", async () => {
  const store = novoDisco();
  await store.saveCampaign(createCampaign({ id: "minha", name: "Minha" }));
  const { state } = await convidado(await mesaAlheia(), store);
  navega(state, store, { screen: "mesa", tableId: "minha" });
  assert.ok(await waitUntil(() => state.campaignId === "minha", 1000), "abriu a própria");
  await segueNaPropria(state, store, "minha");
});

test("sessão com campanha própria aberta não é trocada por um convite que ficou na aba", async () => {
  const { state, store } = await convidado(await mesaAlheia());
  const sobra = convite();
  const minha = await createAndSelectCampaign(state, "Minha", { store });
  globalThis.sessionStorage.setItem(GUEST_INVITE_KEY, sobra);
  await segueNaPropria(state, store, minha.id);
});

test("conduzir sem ter campanha aberta (convite gerado da sessão) também encerra o convite guardado", async () => {
  await convidado(await mesaAlheia());
  const gm = novaSessao({ viewerRole: "gm" });
  await generateTableInvite(gm, { store: novoDisco() });
  assert.equal(convite(), null);
});

test("a campanha criada enquanto a entrada pelo convite ainda liga não é trocada quando a entrada termina", async () => {
  const mesa = await mesaAlheia();
  const state = novaSessao();
  const entrada = attachVttPlayerJoin(state, mesa.href, { store: novoDisco() });
  Object.assign(leaveCampaignRoom(state), { campaignId: "minha" }); // o que criar ou abrir faz com a sala
  assert.equal((await entrada).ok, false);
  assert.notEqual(state.joinMode, "p2p_player");
  assert.equal(state.campaignId, "minha");
  assert.equal(state.syncPeer, null);
  assert.equal(convite(), null);
});

test("a chave de Mestre da própria mesa não vira identidade de jogador em outra mesa", async () => {
  const mesa = await mesaAlheia();
  const store = novoDisco();
  const state = novaSessao({ viewerRole: "gm" });
  await generateTableInvite(state, { store });
  const chaveDeMestre = state.vttKeypair.routeId;
  await attachVttPlayerJoin(state, mesa.href, { store: novoDisco() });
  assert.equal(state.campaignId, mesa.id, "abrir um convite de propósito entra na mesa");
  assert.notEqual(state.vttKeypair.routeId, chaveDeMestre);
});

test("o Acampamento do convidado lista as campanhas do aparelho, na entrada e depois de recarregar", async () => {
  const mesa = await mesaAlheia();
  const store = novoDisco();
  await store.saveCampaign(createCampaign({ id: "minha", name: "Cripta Guardada" }));
  const { state } = await convidado(mesa, store);
  const recarregada = novaSessao();
  navega(recarregada, store, ACAMPAMENTO);
  assert.ok(await waitUntil(() => recarregada.syncStatus === "ao_vivo", 2000), "recarregar devolve à mesa");
  for (const s of [state, recarregada]) {
    assert.equal(s.campaignId, mesa.id, "segue convidado na mesma mesa");
    const html = renderDungeonView({ ...ACAMPAMENTO, state: s });
    assert.match(html, /Cripta Guardada/);
    assert.doesNotMatch(html, /Nenhuma campanha salva/);
  }
});

test("o convite guardado vale só para a conta que entrou", async () => {
  const mesa = await mesaAlheia();
  setVttAccountResolver(() => "vx_a");
  await convidado(mesa);
  const store = novoDisco();
  setVttAccountResolver(() => "vx_b");
  const daB = novaSessao();
  navega(daB, store, ACAMPAMENTO);
  assert.ok(!(await waitUntil(() => daB.joinMode === "p2p_player", 150)), "a outra conta não entra na mesa");
  assert.equal(daB.persistenceReady, true, "e lê o próprio Acampamento");
  setVttAccountResolver(() => "vx_a");
  const daA = novaSessao();
  navega(daA, store, GRIMORIO);
  assert.ok(await waitUntil(() => daA.syncStatus === "ao_vivo", 2000), "a conta que entrou volta à mesa ao recarregar");
});

test("o convidado que abre do disco a campanha de mesmo id sai da sala: ela é aberta como própria", async () => {
  const mesa = await mesaAlheia();
  const store = novoDisco();
  await store.saveCampaign(createCampaign({ id: mesa.id, name: "Cópia no aparelho" }));
  const state = novaSessao();
  await attachVttPlayerJoin(state, mesa.href, { store: novoDisco() });
  await openSavedCampaign(state, mesa.id, store);
  assert.equal(state.joinMode, undefined);
  assert.equal(state.syncPeer, null, "não fica na sala do Mestre com o documento do disco");
  assert.equal(convite(), null);
});

/** Store do convidado que segura a gravação do estado do Mestre até `solta()`: a mensagem já chegou e ainda é conferida. */
function storeQueSegura() {
  const store = novoDisco();
  let solta;
  let segurou = false;
  const porta = new Promise((resolve) => { solta = resolve; });
  const saveCampaign = async (camp) => { segurou = true; await porta; return store.saveCampaign(camp); };
  return { store: { ...store, saveCampaign }, solta, segurou: () => segurou };
}

test("o estado do Mestre que acaba de ser conferido depois da saída não troca a campanha própria", async () => {
  const mesa = await mesaAlheia();
  const lento = storeQueSegura();
  const state = novaSessao();
  await attachVttPlayerJoin(state, mesa.href, { store: lento.store });
  assert.ok(await waitUntil(lento.segurou, 2000), "o estado do Mestre chegou e está sendo conferido");
  const minha = await createAndSelectCampaign(state, "Minha", { store: novoDisco() });
  const { syncStatus } = state;
  lento.solta();
  assert.ok(!(await waitUntil(() => state.campaignId !== minha.id || state.syncStatus !== syncStatus, 150)), "a sessão não volta para a mesa alheia");
  assert.equal(state.campaignDoc.name, "Minha");
});

test("o estado que chegou pela ligação caída não põe a nova ligação ao vivo antes da hora", async () => {
  const mesa = await mesaAlheia();
  const lento = storeQueSegura();
  const state = novaSessao();
  await attachVttPlayerJoin(state, mesa.href, { store: lento.store });
  assert.ok(await waitUntil(lento.segurou, 2000), "o estado do Mestre chegou e está sendo conferido");
  mesa.gm.syncPeer.close(); // ninguém responde à nova ligação
  await state._redeRetry();
  lento.solta();
  assert.ok(!(await waitUntil(() => state.syncStatus === "ao_vivo", 150)), "só a ligação nova põe o jogador ao vivo");
  assert.equal(state.syncStatus, "conectando");
});
