/**
 * @file A peça de quem joga na mesa com dois e com três aparelhos (Mestre e uma ou duas jogadoras), por um canal em
 * memória, sem rede: a dona move, a alheia é recusada, a terceira pessoa segue com a dona certa sem pedir o estado de
 * novo, e o Mestre não perde o nome de ninguém na lista de silenciar e expulsar.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { hydrateStateFromCampaign } from "../client/js/dungeon/dungeon-sync-bridge.js";
import { ACTION_HANDLERS } from "../client/js/dungeon/dungeon-controller-actions.js";
import { renderSafetyGmPanel } from "../client/js/dungeon/screen-table-safety.js";
import { createCampaign } from "../client/js/dungeon/vtt-schema.js";
import { createSceneDoc } from "../client/js/dungeon/vtt-scene-schema.js";
import { wireHostSyncPeer } from "../client/js/dungeon/vtt-host-wire.js";
import { createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";
import { generateRoomKey, generateVttKeypair } from "../client/js/dungeon/vtt-sync-codec.js";
import { createInMemorySyncHub, createVttSyncPeer } from "../client/js/dungeon/vtt-sync.js";
import { settlePeers } from "./helpers/wait-until.js";
import { sheet, mestre, move } from "./helpers/mesa-peca.js";

test("dois pares: a jogadora cria a ficha, o Mestre a põe no mapa, ela move a própria peça e a alheia é recusada", async () => {
  const [gmKeys, anaKeys] = [await generateVttKeypair(), await generateVttKeypair()];
  const roomKey = generateRoomKey();
  const hub = createInMemorySyncHub();
  const [gmStore, anaStore] = [0, 1].map(() => createVttStore(createMemoryVttBackend()));
  const base = createCampaign({ id: "mesa-pares", name: "Pares", gmRouteId: gmKeys.routeId, sheetsById: { ogro: sheet("ogro", "Ogro", "") } });
  const m = await mestre(base);
  await gmStore.saveCampaign(base);
  const rejected = [];
  const comum = { campaignId: "mesa-pares", roomKey };
  const gmPeer = createVttSyncPeer({ ...comum, role: "gm", keypair: gmKeys, store: gmStore, transport: hub.connect(gmKeys.routeId) });
  const anaPeer = createVttSyncPeer({ ...comum, role: "player", keypair: anaKeys, store: anaStore, transport: hub.connect(anaKeys.routeId), gmRouteId: gmKeys.routeId, onRejected: (r) => rejected.push(r.reason) });
  const quieto = () => settlePeers(gmPeer, anaPeer);
  try {
    anaPeer.join();
    await quieto();
    await anaPeer.dispatchOp({ type: "SHEET_UPSERT", payload: { sheet: sheet("tuca", "Tuca", "vx_outra") } });
    await quieto();
    Object.assign(m.state, { vttKeypair: gmKeys, syncPeer: gmPeer });
    hydrateStateFromCampaign(m.state, await gmStore.loadCampaign("mesa-pares"));
    for (const id of ["tuca", "ogro"]) await m.poe(id);
    await quieto();
    const naMesa = async (store, id) => { const c = await store.loadCampaign("mesa-pares"); return c.scenesById[c.activeSceneId].tokens.find((t) => t.sheetId === id); };
    const [tuca, ogro] = [await naMesa(anaStore, "tuca"), await naMesa(anaStore, "ogro")];
    assert.equal(tuca.ownerRouteId, anaKeys.routeId);
    await anaPeer.dispatchOp({ type: "TOKEN_MOVE", payload: move(tuca, 2, 5) });
    await anaPeer.dispatchOp({ type: "TOKEN_MOVE", payload: move(ogro, 2, 5) });
    await quieto();
    for (const store of [gmStore, anaStore]) {
      const [t, o] = [await naMesa(store, "tuca"), await naMesa(store, "ogro")];
      assert.deepEqual([t.x, t.y, o.x, o.y], [2, 5, ogro.x, ogro.y]);
    }
    assert.deepEqual(rejected, ["unauthorized"]);
  } finally {
    gmPeer.close();
    anaPeer.close();
  }
});

/** Mesa real do Mestre (com a tela dele) e duas jogadoras com nome; a Tuca, ficha da Ana, já está no mapa como peça antiga. */
async function mesaDeTres() {
  const [gm, ana, bia] = [await generateVttKeypair(), await generateVttKeypair(), await generateVttKeypair()];
  const [roomKey, hub, id] = [generateRoomKey(), createInMemorySyncHub(), "mesa-tres"];
  const recebidas = [];
  const escuta = (t) => ({ ...t, onMessage: (fn) => t.onMessage((msg) => { recebidas.push(msg); fn(msg); }) });
  const doc = createCampaign({ id, name: "Três", gmRouteId: gm.routeId, sheetsById: { tuca: sheet("tuca", "Tuca", ana.routeId) } });
  doc.scenesById[doc.activeSceneId].tokens = [{ ...createSceneDoc({ tokens: [{ tokenId: "tok-tuca", sheetId: "tuca", name: "Tuca", layer: "player", x: 1, y: 1 }] }).tokens[0], ownerRouteId: gm.routeId }];
  const m = await mestre(doc);
  m.state.vttKeypair = gm;
  await wireHostSyncPeer(m.state, { locks: null, minorsBand: false, network: { createBroadcast: (_sala, rota) => escuta(hub.connect(rota)) } }, { pair: gm, tableId: id, roomKey, store: m.store });
  const jogadora = (keypair, displayName) => {
    const store = createVttStore(createMemoryVttBackend());
    const transport = hub.connect(keypair.routeId);
    const peer = createVttSyncPeer({ role: "player", campaignId: id, roomKey, keypair, displayName, store, transport, gmRouteId: gm.routeId });
    return { peer, store, transport, rota: keypair.routeId };
  };
  const [a, b] = [jogadora(ana, "Ana"), jogadora(bia, "Bia")];
  const quieto = () => settlePeers(m.state.syncPeer, a.peer, b.peer);
  for (const j of [a, b]) { j.peer.join(); await quieto(); }
  const tuca = async (store) => { const c = await store.loadCampaign(id); return c.scenesById[c.activeSceneId].tokens.find((t) => t.tokenId === "tok-tuca"); };
  return { m, a, b, quieto, tuca, roomKey, gm: gm.routeId, pedidos: () => recebidas.filter((x) => x.kind === "HELLO_SYNC").length, fecha: () => [m.state.syncPeer, a.peer, b.peer].forEach((p) => p.close()) };
}

test("três pares: o Mestre dá a peça, a Ana move, e a Bia segue com a dona certa, sem pedir o estado de novo, e na lista", async () => {
  const t = await mesaDeTres();
  try {
    assert.equal(t.pedidos(), 2, "só as duas entradas");
    await ACTION_HANDLERS["tray-add"](t.m.state, { dataset: { trayKind: "sheet", sheetId: "tuca", tokenId: "tok-tuca" } }, null, { store: t.m.store });
    await t.quieto();
    for (const [nome, store] of [["Mestre", t.m.store], ["Ana", t.a.store], ["Bia", t.b.store]]) assert.equal((await t.tuca(store)).ownerRouteId, t.a.rota, `dona no aparelho: ${nome}`);
    await t.a.peer.dispatchOp({ type: "TOKEN_MOVE", payload: { tokenId: "tok-tuca", x: 4, y: 2 } });
    await t.quieto();
    for (const store of [t.m.store, t.a.store, t.b.store]) assert.deepEqual([(await t.tuca(store)).x, (await t.tuca(store)).ownerRouteId], [4, t.a.rota]);
    assert.equal(t.pedidos(), 2, "nenhum pedido de estado a mais");
    const lista = renderSafetyGmPanel(t.m.state);
    for (const nome of ["Ana", "Bia"]) for (const acao of ["Silenciar", "Expulsar:"]) assert.ok(lista.includes(`aria-label="${acao} ${nome}"`), `${acao} ${nome}`);
    assert.equal((await t.b.store.loadCampaign("mesa-tres")).sheetsById.tuca.pools_base, undefined, "a Bia segue sem a ficha da Ana");
  } finally {
    t.fecha();
  }
});

test("pedido de estado sem nome não apaga o nome que a pessoa já deu; um nome novo troca", async () => {
  const t = await mesaDeTres();
  try {
    const pede = async (extra) => { t.b.transport.send(t.gm, { kind: "HELLO_SYNC", roomKey: t.roomKey, ...extra }); await t.quieto(); return t.m.state.syncPeer.getPeerNames()[t.b.rota]; };
    assert.equal(await pede({}), "Bia");
    assert.ok(renderSafetyGmPanel(t.m.state).includes('aria-label="Expulsar: Bia"'));
    assert.equal(await pede({ roomKey: "outra-sala", name: "Intrusa" }), "Bia");
    assert.equal(await pede({}), "Bia", "nome de outra sala não entra");
    assert.equal(await pede({ name: "Beatriz" }), "Beatriz");
    assert.equal(await pede({}), "Beatriz");
  } finally {
    t.fecha();
  }
});
