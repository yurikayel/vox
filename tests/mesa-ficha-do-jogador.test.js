/**
 * @file A ficha do jogador é dele (pela rede): quem entra pelo convite cria a ficha no próprio celular, pelo assistente
 * (5e ou Tormenta20) ou trazendo uma ficha que já tem no aparelho; a ficha chega ao Mestre com o dono declarado (a chave
 * do jogador); outro jogador que tenta mudá-la tem a op recusada; o Mestre continua aplicando dano e condições, e a ficha
 * do jogador mostra; depois do F5 o jogador continua dono. Cliente de sinalização e transporte reais sobre o nó falso e
 * o RTC falso: nenhum tráfego externo e nenhuma espera fixa (as condições são conferidas com `waitUntil`).
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { projectCharacterPools } from "../client/js/rpg-sheet-and-lore.js";
import { generateTableInvite } from "../client/js/dungeon/dungeon-scene-actions.js";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { dispatchCampaignOp, leaveCampaignRoom } from "../client/js/dungeon/dungeon-sync-bridge.js";
import { attachVttPlayerJoin } from "../client/js/dungeon/dungeon-vtt-join.js";
import { createAndSelectCampaign } from "../client/js/dungeon/dungeon-persistence.js";
import { finishQuick } from "../client/js/dungeon/sheet-wizard.js";
import { chooseMode, openWizard, runWizardOp, stepWizard } from "../client/js/dungeon/sheet-wizard-actions.js";
import { renderWizard } from "../client/js/dungeon/sheet-wizard-view.js";
import { createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";
import { createFakeRtcNetwork } from "./helpers/fake-rtc.js";
import { createFakeSignalingNode } from "./helpers/fake-signaling-node.js";
import { cofreEmMemoria } from "./helpers/host-key-vault.js";
import { waitUntil } from "./helpers/wait-until.js";

const EMPTY = { getItem: () => null };
const config = async () => ({ loadSignalingConfig: async () => ({ signalingUrls: ["wss://no.exemplo"] }), getSignalingCandidates: (c) => c.signalingUrls });
const parado = { schedule: () => ({}), cancel: () => {} };
const deviceNet = (node, rtc) => ({ storage: EMPTY, loadSignalingConfig: config, WebSocketImpl: node.WebSocket, fetchImpl: async () => ({}), ...parado, createPeerConnection: rtc.createPeerConnection });

/** `sessionStorage` de uma aba e armazém de pares do perfil: o F5 do jogador volta com a mesma chave. */
function abaDoJogador() {
  const rows = new Map();
  const keyStore = { get: async (id) => rows.get(id), put: async (r) => { rows.set(r.id, r); }, deleteWhere: async () => {} };
  return { storage: new globalThis.localStorage.constructor(), keyStore };
}

/** Jogador que abre o convite na aba dada e espera ficar ao vivo. */
async function entra(mesa, aba) {
  const pl = createDungeonSessionState({ campaignId: "", syncPeer: null });
  const res = await attachVttPlayerJoin(pl, mesa.gm.inviteHref, { network: deviceNet(mesa.node, mesa.rtc), playerKey: aba, ...parado });
  assert.equal(res.ok, true);
  assert.ok(await waitUntil(() => pl.syncStatus === "ao_vivo", 8000), `o jogador entrou ao vivo (${pl.syncStatus})`);
  return pl;
}

/** Mesa pela rede com o Mestre e um jogador ao vivo. */
async function mesaAoVivo() {
  const node = createFakeSignalingNode();
  const rtc = createFakeRtcNetwork();
  const store = createVttStore(createMemoryVttBackend(), { hostKeyVaultFn: () => cofreEmMemoria() });
  const gm = createDungeonSessionState({ campaignId: "", syncPeer: null });
  Object.assign(gm, { viewerRole: "gm", mesaRede: true, vttKeypair: null, campaignDoc: null });
  await generateTableInvite(gm, { store, network: deviceNet(node, rtc) });
  const mesa = { node, rtc, store, gm, aba: abaDoJogador() };
  mesa.pl = await entra(mesa, mesa.aba);
  return mesa;
}

/** O jogador cria a ficha no próprio celular pelo assistente (Rápido, no sistema dado). */
async function criaPeloAssistente(pl, nome, sistema) {
  await openWizard(pl);
  await chooseMode(pl, { dataset: { mode: "quick" } }, { sheetSystem: sistema });
  await stepWizard(pl, { dataset: { dir: "finish" } }, { sheetName: nome });
  assert.equal(pl.sheetWizard, null, `o assistente fechou (${pl.campaignNotice})`);
}

const discoDoMestre = async (mesa) => mesa.store.loadCampaign(mesa.gm.campaignId);
const fichaPorNome = (doc, nome) => Object.values(doc?.sheetsById || {}).find((s) => s.attributes_lww?.name === nome);
const pv = (sheet) => projectCharacterPools(sheet.pools_base, sheet.delta_ledger).pools.hp_current;
const fecha = (...states) => states.forEach((s) => { try { leaveCampaignRoom(s); } catch { /* já fechado */ } });

/** Mesa com a ficha "Lia" do jogador (5e, ou o sistema dado) já gravada no Mestre. */
async function mesaComFicha(sistema = "5e") {
  const mesa = await mesaAoVivo();
  await criaPeloAssistente(mesa.pl, "Lia", sistema);
  assert.ok(await waitUntil(async () => fichaPorNome(await discoDoMestre(mesa), "Lia"), 8000), "a ficha chegou ao Mestre");
  mesa.ficha = fichaPorNome(await discoDoMestre(mesa), "Lia");
  return mesa;
}

test("o jogador cria a ficha no celular (Tormenta20) e o Mestre a vê com o dono certo", async () => {
  const mesa = await mesaComFicha("t20");
  assert.equal(mesa.ficha.owner_pubkey_p256, mesa.pl.vttKeypair.routeId, "o dono é a chave do jogador");
  assert.equal(mesa.ficha.system?.id, "t20");
  assert.equal(mesa.pl.sheet?.character_id, mesa.ficha.character_id, "o celular do jogador mostra a ficha dele");
  assert.ok(await waitUntil(() => mesa.gm.campaignDoc?.sheetsById?.[mesa.ficha.character_id], 8000), "a tela do Mestre tem a ficha");
  fecha(mesa.gm, mesa.pl);
});

test("outro jogador tenta mudar a ficha e a op é recusada", async () => {
  const mesa = await mesaComFicha();
  const bia = await entra(mesa, abaDoJogador());
  assert.notEqual(bia.vttKeypair.routeId, mesa.pl.vttKeypair.routeId);
  const forjada = { ...mesa.ficha, attributes_lww: { ...mesa.ficha.attributes_lww, name: "Roubada" } };
  await dispatchCampaignOp(bia, "SHEET_UPSERT", { sheet: forjada }).catch(() => {});
  await dispatchCampaignOp(bia, "SHEET_DELTA", { sheetId: mesa.ficha.character_id, target_pool: "hp_current", delta: -5, reason: "Mesa" }).catch(() => {});
  await dispatchCampaignOp(bia, "ROLL_RECORDED", { speaker: "Bia", rollResult: { formula: "1d20", total: 7, visibility: "public", rolls: [{ sides: 20, value: 7, kept: true }] } });
  assert.ok(await waitUntil(async () => (await discoDoMestre(mesa)).rolls.length === 1, 8000), "a rolagem de Bia, enviada depois das ops forjadas, chegou");
  const disco = await discoDoMestre(mesa);
  const ficha = disco.sheetsById[mesa.ficha.character_id];
  assert.equal(ficha.attributes_lww.name, "Lia", "o nome não mudou");
  assert.equal(ficha.owner_pubkey_p256, mesa.pl.vttKeypair.routeId, "o dono não mudou");
  assert.equal(pv(ficha), pv(mesa.ficha), "os PV não mudaram");
  assert.ok(!fichaPorNome(disco, "Roubada"));
  fecha(mesa.gm, mesa.pl, bia);
});

test("o Mestre aplica dano e condição, e a ficha do jogador mostra", async () => {
  const mesa = await mesaComFicha();
  const id = mesa.ficha.character_id;
  const antes = pv(mesa.ficha);
  await dispatchCampaignOp(mesa.gm, "SHEET_DELTA", { sheetId: id, target_pool: "hp_current", delta: -3, reason: "Dano" }, { store: mesa.store });
  await dispatchCampaignOp(mesa.gm, "SHEET_CONDITION_SET", { sheetId: id, conditionId: "prone", on: true }, { store: mesa.store });
  assert.ok(await waitUntil(() => mesa.pl.sheet && pv(mesa.pl.sheet) === antes - 3, 8000), `o jogador vê o dano (${mesa.pl.sheet && pv(mesa.pl.sheet)})`);
  assert.ok(await waitUntil(() => (mesa.pl.sheet.system_choices?.conditions || []).includes("prone"), 8000), "o jogador vê a condição");
  fecha(mesa.gm, mesa.pl);
});

test("depois do F5 o jogador continua dono e pode editar a ficha", async () => {
  const mesa = await mesaComFicha();
  mesa.pl.syncPeer.close();
  const depois = await entra(mesa, mesa.aba);
  assert.equal(depois.vttKeypair.routeId, mesa.pl.vttKeypair.routeId, "a mesma chave");
  assert.ok(await waitUntil(() => depois.sheet?.character_id === mesa.ficha.character_id, 8000), "o celular volta com a ficha dele");
  const editada = { ...depois.campaignDoc.sheetsById[mesa.ficha.character_id] };
  editada.attributes_lww = { ...editada.attributes_lww, name: "Lia Forte" };
  await dispatchCampaignOp(depois, "SHEET_UPSERT", { sheet: editada });
  assert.ok(await waitUntil(async () => (await discoDoMestre(mesa)).sheetsById[mesa.ficha.character_id].attributes_lww.name === "Lia Forte", 8000), "a edição do dono chegou");
  assert.equal((await discoDoMestre(mesa)).sheetsById[mesa.ficha.character_id].owner_pubkey_p256, depois.vttKeypair.routeId);
  fecha(mesa.gm, mesa.pl, depois);
});

test("o jogador traz uma ficha que já tem no aparelho: chega uma cópia ao Mestre, com ele como dono", async () => {
  const mesa = await mesaAoVivo();
  const doAparelho = createVttStore(createMemoryVttBackend());
  const casa = createDungeonSessionState({ campaignId: "", syncPeer: null });
  await createAndSelectCampaign(casa, "Aventura de casa", { system: "5e", store: doAparelho });
  assert.equal((await finishQuick(casa, "Kael", { store: doAparelho, systemId: "5e" })).ok, true);
  await openWizard(mesa.pl);
  await runWizardOp("wizard-mode", mesa.pl, { dataset: { mode: "device" } }, {}, { store: doAparelho });
  const lista = mesa.pl.sheetWizard.deviceSheets || [];
  const n = lista.findIndex((f) => f.name === "Kael");
  assert.ok(n >= 0, JSON.stringify(lista));
  assert.match(renderWizard(mesa.pl.sheetWizard), /Trazer Kael/);
  await runWizardOp("wizard-device-pick", mesa.pl, { dataset: { index: String(n) } }, {}, { store: doAparelho });
  assert.equal(mesa.pl.sheetWizard, null, `o assistente fechou (${mesa.pl.campaignNotice})`);
  assert.ok(await waitUntil(async () => fichaPorNome(await discoDoMestre(mesa), "Kael"), 8000), "a cópia chegou ao Mestre");
  const copia = fichaPorNome(await discoDoMestre(mesa), "Kael");
  const original = lista[n];
  assert.notEqual(copia.character_id, original.sheetId, "é uma cópia, com id novo");
  assert.equal(copia.owner_pubkey_p256, mesa.pl.vttKeypair.routeId, "o dono é a chave do jogador");
  assert.ok((await doAparelho.loadCampaign(original.campaignId)).sheetsById[original.sheetId], "a original fica no aparelho");
  fecha(mesa.gm, mesa.pl);
});

test("Do aparelho sem fichas guardadas: o assistente diz e não grava nada", async () => {
  const pl = createDungeonSessionState({ campaignId: "", syncPeer: null });
  await openWizard(pl);
  await runWizardOp("wizard-mode", pl, { dataset: { mode: "device" } }, {}, { store: createVttStore(createMemoryVttBackend()) });
  assert.deepEqual(pl.sheetWizard.deviceSheets, []);
  assert.match(renderWizard(pl.sheetWizard), /Nenhuma ficha guardada neste aparelho/);
  await runWizardOp("wizard-device-pick", pl, { dataset: { index: "0" } }, {}, {});
  assert.ok(pl.sheetWizard, "nada a trazer: o assistente continua aberto");
});
