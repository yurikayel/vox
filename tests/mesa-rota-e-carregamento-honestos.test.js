/**
 * @file A falta de dado não vira dado plausível (invariantes I6 a I8): a campanha aberta é a da rota ou nenhuma, a
 * contagem de campanhas só aparece depois da leitura do disco, e o jogador não vê a cena de demonstração antes do
 * primeiro estado do Mestre.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { renderDungeonView } from "../client/js/dungeon/dungeon-controller.js";
import { bootstrapDungeonPersistence } from "../client/js/dungeon/dungeon-persistence.js";
import { generateTableInvite } from "../client/js/dungeon/dungeon-scene-actions.js";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { attachVttPlayerJoin } from "../client/js/dungeon/dungeon-vtt-join.js";
import { renderVttConnection } from "../client/js/dungeon/vtt-rede-escolha.js";
import { createCampaign } from "../client/js/dungeon/vtt-schema.js";
import { createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";
import { createInMemorySyncHub } from "../client/js/dungeon/vtt-sync.js";
import { waitUntil } from "./helpers/wait-until.js";

const novaSessao = () => createDungeonSessionState({ viewerRole: "gm", campaignId: "", syncPeer: null });

/**
 * Disco com duas campanhas; a "Recente" é a que `campaigns[0]` aponta.
 * @returns {Promise<object>} Store.
 */
async function discoComDuasCampanhas() {
  const store = createVttStore(createMemoryVttBackend());
  await store.saveCampaign(createCampaign({ id: "antiga", name: "Mesa Antiga", updatedAt: 1000 }));
  await store.saveCampaign(createCampaign({ id: "recente", name: "Mesa Recente", updatedAt: 9000 }));
  return store;
}

test("F5 na rota da mesa Antiga abre a Antiga, não a mais recente (I6)", async () => {
  const store = await discoComDuasCampanhas();
  const state = novaSessao();
  await bootstrapDungeonPersistence(state, store, "antiga");
  assert.equal(state.campaignId, "antiga");
  assert.match(renderDungeonView({ screen: "mesa", tableId: "antiga", state, store }), /dungeon-vtt-canvas/);
});

test("rota de mesa que não existe não abre outra campanha e a tela diz que não achou (I6)", async () => {
  const store = await discoComDuasCampanhas();
  const state = novaSessao();
  await bootstrapDungeonPersistence(state, store, "nao-existe");
  assert.equal(state.campaignId, "");
  const html = renderDungeonView({ screen: "mesa", tableId: "nao-existe", state, store });
  assert.match(html, /<h1[^>]*id="dungeon-table-missing"[^>]*>Mesa não encontrada<\/h1>/);
  assert.match(html, /href="#\/dungeon"/);
  assert.doesNotMatch(html, /Mesa Recente|dungeon-vtt-canvas/);
});

test("rota sem id de mesa segue abrindo a campanha mais recente", async () => {
  const store = await discoComDuasCampanhas();
  const semId = novaSessao();
  await bootstrapDungeonPersistence(semId, store);
  assert.equal(semId.campaignId, "recente");
  const padrao = novaSessao();
  await bootstrapDungeonPersistence(padrao, store, "vila-nova");
  assert.equal(padrao.campaignId, "recente", "o id padrão da rota não é um pedido de mesa");
  assert.doesNotMatch(renderDungeonView({ screen: "mesa", tableId: "vila-nova", state: padrao, store }), /Mesa não encontrada/);
});

test("com a mesa já aberta, navegar para um id que não existe mostra 'não encontrada' em vez da mesa atual (I6)", async () => {
  const store = await discoComDuasCampanhas();
  const state = novaSessao();
  await bootstrapDungeonPersistence(state, store, "recente");
  const html = renderDungeonView({ screen: "mestre", tableId: "sumiu", state, store });
  assert.match(html, /Mesa não encontrada/);
  assert.equal(state.tableId, "recente", "a sessão não adota o id que não existe");
  const trocando = renderDungeonView({ screen: "mestre", tableId: "antiga", state, store });
  assert.doesNotMatch(trocando, /Mesa não encontrada/, "id que existe no disco está só trocando de mesa");
});

test("a contagem de campanhas só aparece depois da leitura do disco (I7)", async () => {
  const store = await discoComDuasCampanhas();
  const state = novaSessao();
  const antes = renderDungeonView({ screen: "acampamento", state, store });
  assert.match(antes, /Carregando campanhas/);
  assert.doesNotMatch(antes, /0 campanha\(s\)|Nenhuma campanha salva/);
  await bootstrapDungeonPersistence(state, store);
  const depois = renderDungeonView({ screen: "acampamento", state, store });
  assert.match(depois, /2 campanha\(s\) salva\(s\)/);
  assert.doesNotMatch(depois, /Carregando campanhas/);
});

/**
 * Convite válido de um Mestre que já fechou a aba: ninguém responde ao jogador.
 * @returns {Promise<{network: object, convite: string}>} Transporte da mesa e link do convite.
 */
async function conviteDeMestreAusente() {
  const hub = createInMemorySyncHub();
  const network = { createBroadcast: (_room, peerId) => hub.connect(peerId) };
  const gm = novaSessao();
  const convite = await generateTableInvite(gm, { store: createVttStore(createMemoryVttBackend()), network });
  gm.syncPeer.close();
  return { network, convite };
}

test("jogador recém-entrado não vê a cena de demonstração e a tela diz 'conectando' até o Mestre responder (I8)", async () => {
  const { network, convite } = await conviteDeMestreAusente();
  const semMestre = createDungeonSessionState({ campaignId: "", syncPeer: null });
  assert.equal((await attachVttPlayerJoin(semMestre, convite, { network })).ok, true);
  assert.deepEqual(semMestre.scene.tokens, [], "sem Lyra nem Sentinela antes do primeiro estado do Mestre");
  assert.deepEqual(semMestre.chronicle, []);
  assert.equal(semMestre.syncStatus, "conectando");
  assert.match(renderVttConnection(semMestre), /role="status"[^>]*>Conectando à mesa do Mestre/);
  semMestre.syncPeer.close();
});

test("estado do jogador: 'ao_vivo' quando o Mestre responde, 'mestre_inacessivel' quando ele não responde (I8)", async () => {
  const hub = createInMemorySyncHub();
  const network = { createBroadcast: (_room, peerId) => hub.connect(peerId) };
  const gm = novaSessao();
  const href = await generateTableInvite(gm, { store: createVttStore(createMemoryVttBackend()), network });
  const jogador = createDungeonSessionState({ campaignId: "", syncPeer: null });
  await attachVttPlayerJoin(jogador, href, { network });
  assert.ok(await waitUntil(() => jogador.syncStatus === "ao_vivo"));
  assert.equal(renderVttConnection(jogador), "");
  const orfao = createDungeonSessionState({ campaignId: "", syncPeer: null });
  const semEspera = { schedule: (fn) => { queueMicrotask(fn); return 1; }, cancel: () => {} };
  const ausente = await conviteDeMestreAusente();
  await attachVttPlayerJoin(orfao, ausente.convite, { network: ausente.network, ...semEspera });
  assert.ok(await waitUntil(() => orfao.syncStatus === "mestre_inacessivel"));
  for (const s of [gm, jogador, orfao]) s.syncPeer.close();
});
