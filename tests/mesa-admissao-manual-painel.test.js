/**
 * @file M1, admissão manual na interface e na abertura da mesa: mesa aberta com a faixa 13+ ligada nasce de porta
 * fechada (gravado no documento, mesmo com Mestre adulto, e sobrevive ao F5); e a fila "pedindo para entrar" do Mestre
 * mostra o nome anunciado, um trecho do identificador e o aviso de nome repetido.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { TIER_ADULT, declareTier } from "../client/js/age-gate.js";
import { wireDungeonView } from "../client/js/dungeon/dungeon-controller.js";
import { generateTableInvite } from "../client/js/dungeon/dungeon-scene-actions.js";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { attachVttPlayerJoin } from "../client/js/dungeon/dungeon-vtt-join.js";
import { renderSafetyGmPanel } from "../client/js/dungeon/screen-table-safety.js";
import { ALWAYS_ALLOWED_ACTIONS } from "../client/js/dungeon/table-age-gate.js";
import { createCampaign } from "../client/js/dungeon/vtt-schema.js";
import { createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";
import { createInMemorySyncHub } from "../client/js/dungeon/vtt-sync.js";
import { cofreEmMemoria } from "./helpers/host-key-vault.js";
import { waitUntil } from "./helpers/wait-until.js";

/** Liga a faixa 13+ pelo gancho de teste do aparelho (só vale em host local) durante `fn`. */
async function comFaixa13Ligada(fn) {
  const anterior = globalThis.location;
  globalThis.location = { ...anterior, hostname: "localhost" };
  globalThis.__VOX_TEST_MINORS__ = true;
  try {
    return await fn();
  } finally {
    delete globalThis.__VOX_TEST_MINORS__;
    globalThis.location = anterior;
  }
}

/** Mestre abre a mesa (gera o convite) sobre um hub em memória. */
async function abreMesa(opts = {}) {
  const hub = createInMemorySyncHub();
  const network = { createBroadcast: (_room, peerId) => hub.connect(peerId) };
  const cofre = cofreEmMemoria(); // sem cofre de chaves a sessão do anfitrião não é guardada e o F5 não a retoma
  const store = createVttStore(createMemoryVttBackend(), { hostKeyVaultFn: () => cofre });
  const gm = createDungeonSessionState({ viewerRole: "gm", campaignId: "", syncPeer: null });
  const href = await generateTableInvite(gm, { store, network, ...opts });
  return { store, network, gm, href, id: gm.campaignId };
}

async function jogadorAbreConvite(mesa) {
  const state = createDungeonSessionState({ campaignId: "", syncPeer: null });
  assert.equal((await attachVttPlayerJoin(state, mesa.href, { network: mesa.network })).ok, true);
  return state;
}

test("mesa aberta com a faixa 13+ ligada nasce com admissão manual gravada no documento, mesmo com Mestre 18+", async () => {
  const mesa = await comFaixa13Ligada(() => {
    declareTier(TIER_ADULT); // o Mestre é adulto: a porta fechada vem da faixa ligada no aparelho, não da idade dele
    return abreMesa();
  });
  localStorage.clear();
  const doc = await mesa.store.loadCampaign(mesa.id);
  assert.equal(doc.safety.admission, "manual", "a porta fechada está no documento, não na memória da aba");
  assert.equal(mesa.gm.campaignDoc.safety.admission, "manual", "a sessão do Mestre já enxerga a porta fechada");
  mesa.gm.syncPeer.close();
});

test("com a faixa 13+ desligada, a mesa abre com a admissão automática (a porta só fecha na primeira expulsão)", async () => {
  const mesa = await abreMesa();
  assert.equal((await mesa.store.loadCampaign(mesa.id)).safety.admission, "auto");
  mesa.gm.syncPeer.close();
});

test("mesa da faixa 13+: quem abre o convite espera o Mestre, e a porta segue fechada depois do F5 do Mestre", async () => {
  const mesa = await abreMesa({ minorsBand: true });
  const jogador = await jogadorAbreConvite(mesa);
  assert.ok(await waitUntil(() => jogador.tableAccess === "waiting", 1500), "o primeiro jogador já entra pela fila");
  assert.equal(jogador.campaignDoc, null);
  mesa.gm.syncPeer.close();
  const depois = createDungeonSessionState({ campaignId: "", syncPeer: null });
  const tela = { dataset: {}, innerHTML: "", addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] };
  wireDungeonView(tela, { screen: "mesa", tableId: mesa.id, state: depois, store: mesa.store, network: mesa.network });
  assert.ok(await waitUntil(() => depois.syncPeer, 1500), "o Mestre retoma a mesa");
  assert.equal(depois.campaignDoc.safety.admission, "manual");
  assert.ok(await waitUntil(() => (depois.tablePendingPeers || []).some((p) => p.routeId === jogador.vttKeypair.routeId), 1500), "o pedido de quem esperava volta à fila do Mestre recarregado");
  depois.syncPeer.close();
});

const GM = "vx_00000000000000000001";
const ANA = "vx_0000000000aaaaa11111";
const PEDE = "vx_0000000000bbbbb22222";
const painel = (extra) => renderSafetyGmPanel({
  campaignDoc: createCampaign({ id: "m", name: "Mesa", gmRouteId: GM, safety: { admission: "manual", admitted: [ANA] } }),
  viewerRole: "gm", joinMode: "local", syncPeer: { getPeerNames: () => ({ [ANA]: "Ana" }) }, ...extra,
});

test("fila do Mestre: cada pedido mostra o nome, um trecho do routeId e os botões Deixar entrar e Recusar", () => {
  const html = painel({ tablePendingPeers: [{ routeId: PEDE, name: "Bia <b>" }] });
  assert.match(html, /Pedindo para entrar/);
  assert.match(html, /Bia &lt;b&gt;/, "o nome anunciado sai escapado");
  assert.match(html, /bbbbb 22222/, "o trecho do identificador aparece ao lado do nome");
  assert.match(html, new RegExp(`data-dungeon="safety-admit" data-route-id="${PEDE}"[^>]*aria-label="Deixar entrar: `));
  assert.match(html, new RegExp(`data-dungeon="safety-refuse" data-route-id="${PEDE}"`));
  assert.doesNotMatch(html, /Mesmo nome de alguém da mesa/);
});

test("fila do Mestre: pedido com o nome de alguém que já está na mesa vem marcado", () => {
  const html = painel({ tablePendingPeers: [{ routeId: PEDE, name: "ana" }] });
  assert.match(html, /Mesmo nome de alguém da mesa/);
});

test("fila vazia com a porta fechada explica a espera; com a porta aberta e sem pedidos, a fila não aparece", () => {
  assert.match(painel({ tablePendingPeers: [] }), /Ninguém esperando/);
  assert.match(painel({}), /A entrada desta mesa é por aprovação/);
  const aberta = renderSafetyGmPanel({ campaignDoc: createCampaign({ id: "m", name: "Mesa", gmRouteId: GM }), viewerRole: "gm", joinMode: "local" });
  assert.doesNotMatch(aberta, /Pedindo para entrar/);
});

test("deixar entrar e recusar são moderação: seguem permitidos com a escrita da mesa bloqueada pela faixa", () => {
  assert.ok(ALWAYS_ALLOWED_ACTIONS.has("safety-admit") && ALWAYS_ALLOWED_ACTIONS.has("safety-refuse"));
});
