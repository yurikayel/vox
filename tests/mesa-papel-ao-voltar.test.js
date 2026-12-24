/**
 * @file Quem passou por uma mesa como convidado volta à própria campanha como Mestre (salvo a Prévia Jogador escolhida);
 * cada mesa nova tem id próprio e a sessão de convidado não marca campanha do aparelho como ativa; e a entrada pela rede
 * abandonada no meio não deixa "Conectando à mesa pela rede…" na campanha própria.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { ACTION_HANDLERS } from "../client/js/dungeon/dungeon-controller-actions.js";
import { renderDungeonView } from "../client/js/dungeon/dungeon-controller.js";
import { bootstrapDungeonPersistence, createAndSelectCampaign, openSavedCampaign } from "../client/js/dungeon/dungeon-persistence.js";
import { listCampaignsForGuest, saveRestoredPackage } from "../client/js/dungeon/dungeon-restore.js";
import { generateTableInvite } from "../client/js/dungeon/dungeon-scene-actions.js";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { leaveCampaignRoom } from "../client/js/dungeon/dungeon-sync-bridge.js";
import { attachVttPlayerJoin } from "../client/js/dungeon/dungeon-vtt-join.js";
import { leaveGuestSeatFor, resumeHostAfter } from "../client/js/dungeon/vtt-host-wire.js";
import { createCampaign } from "../client/js/dungeon/vtt-schema.js";
import { createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";
import { buildRoomInviteHref, generateRoomKey } from "../client/js/dungeon/vtt-sync-codec.js";
import { cofreEmMemoria } from "./helpers/host-key-vault.js";
import { waitUntil } from "./helpers/wait-until.js";

const PREFS = "vox-dungeon-prefs-v1";
const abertas = [];

const novoDisco = () => {
  const cofre = cofreEmMemoria();
  return createVttStore(createMemoryVttBackend(), { hostKeyVaultFn: () => cofre });
};
const novaSessao = (extra = {}) => {
  const state = createDungeonSessionState(extra);
  abertas.push(state);
  campHtml(state); // como no app: a primeira tela desenhada aplica as preferências do aparelho
  return state;
};
const mesaHtml = (state) => renderDungeonView({ screen: "mesa", tableId: state.campaignId, state });
const campHtml = (state) => renderDungeonView({ screen: "acampamento", state });

test.beforeEach(() => {
  globalThis.sessionStorage = new globalThis.localStorage.constructor();
  localStorage.removeItem(PREFS);
});
test.afterEach(() => {
  abertas.splice(0).forEach((s) => leaveCampaignRoom(s));
  localStorage.removeItem(PREFS);
});

/** Mesa de outra pessoa: as preferências gravadas ao convidar são do aparelho dela, não deste. */
async function mesaDoAmigo() {
  const gm = novaSessao();
  const href = await generateTableInvite(gm, { store: novoDisco() });
  localStorage.removeItem(PREFS);
  return { gm, href, id: gm.campaignId };
}

async function visita(state, mesa) {
  assert.deepEqual(await attachVttPlayerJoin(state, mesa.href, { store: novoDisco() }), { ok: true });
  assert.ok(await waitUntil(() => state.syncStatus === "ao_vivo", 2000), "entrou como convidado");
  assert.equal(state.viewerRole, "player");
}

function veComoMestre(state) {
  assert.equal(state.viewerRole, "gm");
  assert.match(mesaHtml(state), /#\/dungeon\/mestre\//, "a aba Escudo está na tela");
}

test("o convidado que cria a própria campanha a vê como Mestre", async () => {
  const state = novaSessao();
  await visita(state, await mesaDoAmigo());
  await createAndSelectCampaign(state, "Minha", { store: novoDisco() });
  veComoMestre(state);
});

test("quem visita a mesa de um amigo e reabre ou restaura a própria campanha volta como Mestre", async () => {
  const store = novoDisco();
  const state = novaSessao();
  const minha = await createAndSelectCampaign(state, "Minha", { store });
  const amigo = await mesaDoAmigo();
  await visita(state, amigo);
  await openSavedCampaign(state, minha.id, store);
  veComoMestre(state);
  await visita(state, amigo);
  await saveRestoredPackage(state, { campaign: createCampaign({ id: "copia", name: "Cópia" }), blobs: new Map() }, store, "voxrpg-zip");
  veComoMestre(state);
});

test("quem abre o próprio convite e volta pela rota da Mesa volta como Mestre", async () => {
  const store = novoDisco();
  const state = novaSessao();
  const { id } = await createAndSelectCampaign(state, "Minha", { store });
  const href = await generateTableInvite(state, { store });
  await attachVttPlayerJoin(state, href, { store: novoDisco() });
  assert.equal(state.viewerRole, "player");
  assert.equal(leaveGuestSeatFor(state, id), true);
  await resumeHostAfter(openSavedCampaign(state, id, store), state, { store });
  veComoMestre(state);
});

test("a Prévia Jogador escolhida na própria campanha segue valendo depois da visita", async () => {
  const store = novoDisco();
  const state = novaSessao();
  const minha = await createAndSelectCampaign(state, "Minha", { store });
  ACTION_HANDLERS["toggle-viewer-role"](state, null, null, {});
  assert.equal(state.viewerRole, "player");
  await visita(state, await mesaDoAmigoSemMexerNasPrefs());
  await openSavedCampaign(state, minha.id, store);
  assert.equal(state.viewerRole, "player");
});

test("recarregar na Mesa da própria campanha, que nunca teve convite, abre como Mestre", async () => {
  const store = novoDisco();
  const { id } = await createAndSelectCampaign(novaSessao(), "Minha", { store });
  for (const [prefs, papel] of [[null, "gm"], ['{"viewerRole":"player"}', "player"]]) {
    if (prefs) localStorage.setItem(PREFS, prefs);
    const state = createDungeonSessionState();
    abertas.push(state);
    renderDungeonView({ screen: "mesa", tableId: id, state });
    await bootstrapDungeonPersistence(state, store, id);
    assert.equal(state.viewerRole, papel);
  }
});

async function mesaDoAmigoSemMexerNasPrefs() {
  const prefs = localStorage.getItem(PREFS);
  const mesa = await mesaDoAmigo();
  localStorage.setItem(PREFS, prefs);
  return mesa;
}

test("cada mesa aberta pelo convite sem campanha tem id próprio; a mesa antiga vila-nova segue com o id dela", async () => {
  const [a, b] = [await mesaDoAmigo(), await mesaDoAmigo()];
  assert.notEqual(a.id, b.id);
  assert.notEqual(a.id, "vila-nova");
  assert.ok(a.href.includes(`/entrar/${a.id}?`), "o convite leva o id da mesa");
  assert.equal(Object.values(a.gm.campaignDoc.sheetsById)[0].campaign_id, a.id, "a ficha aponta para a mesa dela");
  const store = novoDisco();
  await store.saveCampaign(createCampaign({ id: "vila-nova", name: "Antiga" }));
  const dona = novaSessao();
  await openSavedCampaign(dona, "vila-nova", store);
  assert.match(await generateTableInvite(dona, { store }), /\/entrar\/vila-nova\?/);
  assert.equal(dona.campaignId, "vila-nova");
});

test("na mesa antiga vila-nova de um amigo, a vila-nova do aparelho não aparece como ativa nem leva à mesa dele", async () => {
  const doAmigo = novoDisco();
  await doAmigo.saveCampaign(createCampaign({ id: "vila-nova", name: "Do amigo" }));
  const gm = novaSessao();
  await openSavedCampaign(gm, "vila-nova", doAmigo);
  const href = await generateTableInvite(gm, { store: doAmigo });
  const store = novoDisco();
  await store.saveCampaign(createCampaign({ id: "vila-nova", name: "A minha antiga" }));
  await store.saveCampaign(createCampaign({ id: "outra", name: "Outra minha" }));
  const state = novaSessao();
  await visita(state, { href });
  await listCampaignsForGuest(state, store);
  const html = campHtml(state);
  assert.match(html, /A minha antiga/);
  assert.doesNotMatch(html, /Ativa neste aparelho/);
  assert.doesNotMatch(html, /href="#\/dungeon\/mesa\/vila-nova">Jogar na Mesa/, "esse endereço é o da mesa do amigo nesta aba");
  assert.match(html, /href="#\/dungeon\/mesa\/outra">Jogar na Mesa/);
  assert.match(html, /aria-label="Abrir Campanha A minha antiga"/, "abrir a própria continua à mão");
  await openSavedCampaign(state, "vila-nova", store);
  assert.match(campHtml(state), /Ativa neste aparelho/);
  assert.equal(state.tableName, "A minha antiga");
});

/** Entrada pela rede parada na leitura do endereço do nó: a tela já diz "Conectando…". */
function entradaPresa(state) {
  let solta;
  let lendo = false;
  const config = new Promise((resolve) => { solta = () => resolve({ loadSignalingConfig: async () => ({ signalingUrls: ["wss://no.exemplo"] }), getSignalingCandidates: (c) => c.signalingUrls }); });
  class SemRede { send() {} close() {} addEventListener() {} }
  const network = { storage: { getItem: () => null }, loadSignalingConfig: () => { lendo = true; return config; }, WebSocketImpl: SemRede, fetchImpl: async () => ({}), schedule: () => 0, cancel: () => {}, createPeerConnection: () => ({}) };
  const href = buildRoomInviteHref({ tableId: "mesa-longe", gmRouteId: "vx_gm", roomKey: generateRoomKey(), rede: true });
  return { solta, presa: () => lendo, entrada: attachVttPlayerJoin(state, href, { store: novoDisco(), network }) };
}

test("criar a própria campanha enquanto a rede do convite carrega não deixa a tela em Conectando", async () => {
  const state = novaSessao();
  const { solta, presa, entrada } = entradaPresa(state);
  assert.ok(await waitUntil(presa, 2000), "a entrada chegou à leitura do endereço do nó");
  await createAndSelectCampaign(state, "Minha", { store: novoDisco() });
  solta();
  assert.deepEqual(await entrada, { ok: false, error: "sala_deixada" });
  assert.equal(state.vttConnection, null);
  assert.doesNotMatch(mesaHtml(state), /Conectando à mesa pela rede/);
});

test("a entrada abandonada não apaga nem troca a conexão da mesa que a pessoa passou a conduzir", async () => {
  const state = novaSessao();
  const { solta, presa, entrada } = entradaPresa(state);
  assert.ok(await waitUntil(presa, 2000), "a entrada chegou à leitura do endereço do nó");
  await createAndSelectCampaign(state, "Minha", { store: novoDisco() });
  const minha = { transport: "rede", status: "open", convite: true };
  state.vttConnection = minha;
  solta();
  await entrada;
  assert.equal(state.vttConnection, minha);
});
