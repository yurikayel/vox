/**
 * @file A peça da ficha de quem joga é dessa pessoa: o Mestre põe a ficha no mapa e quem criou a ficha move a peça; só ela
 * e o Mestre. A posse sai da ficha que o Mestre guarda (o autor assinado do `SHEET_UPSERT`), nunca do dono escrito por
 * quem joga. Cobre a peça antiga (dada sem recriar), a op mandada à mão, a cena fechada, a névoa, a vez no combate e a
 * mesa com dois pares (Mestre e jogadora) por um canal em memória, sem rede.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { getActiveScene } from "../client/js/dungeon/dungeon-scene-actions.js";
import { hydrateStateFromCampaign } from "../client/js/dungeon/dungeon-sync-bridge.js";
import { ACTION_HANDLERS } from "../client/js/dungeon/dungeon-controller-actions.js";
import { addTrayToken } from "../client/js/dungeon/token-tray-actions.js";
import { renderTokenTray } from "../client/js/dungeon/screen-token-tray.js";
import { renderTurnBanner } from "../client/js/dungeon/screen-table-tactics.js";
import { createCampaign, createVttOp } from "../client/js/dungeon/vtt-schema.js";
import { createSceneDoc } from "../client/js/dungeon/vtt-scene-schema.js";
import { projectStateForPlayer, reduceCampaign } from "../client/js/dungeon/vtt-reducer.js";
import { createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";
import { generateRoomKey, generateVttKeypair } from "../client/js/dungeon/vtt-sync-codec.js";
import { createInMemorySyncHub, createVttSyncPeer } from "../client/js/dungeon/vtt-sync.js";
import { settlePeers } from "./helpers/wait-until.js";

const GM = "vx_gm";
const ANA = "vx_ana";
const BIA = "vx_bia";
const sheet = (id, name, owner) => ({ schema_version: "1.0.0", character_id: id, attributes_lww: { name }, pools_base: { hp_max: 20 }, owner_pubkey_p256: owner });
let seq = 0;
const op = (actor, type, payload) => createVttOp({ opId: `op-${(seq += 1)}`, type, actor, payload, lamport: seq });
const apply = (doc, actor, type, payload) => reduceCampaign(doc, op(actor, type, payload));
const refused = (doc, actor, type, payload) => apply(doc, actor, type, payload) === doc;

/** Campanha do Mestre: Tuca (ficha enviada pela Ana), Rui (pela Bia) e Ogro, ficha do Mestre sem dono. */
function campanha() {
  const doc = createCampaign({ id: "mesa-peca", name: "Mesa", gmRouteId: GM, sheetsById: { ogro: sheet("ogro", "Ogro", "") } });
  const comAna = apply(doc, ANA, "SHEET_UPSERT", { sheet: sheet("tuca", "Tuca", ANA) });
  return apply(comAna, BIA, "SHEET_UPSERT", { sheet: sheet("rui", "Rui", BIA) });
}

async function mestre(doc = campanha()) {
  const store = createVttStore(createMemoryVttBackend());
  const state = createDungeonSessionState({ viewerRole: "gm", campaignId: "", syncPeer: null });
  hydrateStateFromCampaign(state, await store.saveCampaign(doc));
  state.vttKeypair = { routeId: GM };
  const poe = (sheetId) => addTrayToken(state, { kind: "sheet", sheetId }, { store });
  return { state, store, poe, peca: (sheetId) => getActiveScene(state).tokens.find((t) => t.sheetId === sheetId) };
}

const move = (tok, x = 1, y = 1) => ({ tokenId: tok.tokenId, x, y });

test("a ficha de quem joga vai ao mapa com a peça dela: ela move, outra pessoa não, o Mestre sim", async () => {
  const m = await mestre();
  await m.poe("tuca");
  const tuca = m.peca("tuca");
  assert.equal(tuca.ownerRouteId, ANA);
  const doc = m.state.campaignDoc;
  assert.equal(apply(doc, ANA, "TOKEN_MOVE", move(tuca)).scenesById[doc.activeSceneId].tokens.find((t) => t.sheetId === "tuca").x, 1);
  assert.ok(refused(doc, BIA, "TOKEN_MOVE", move(tuca)), "outra jogadora não move");
  assert.equal(refused(doc, GM, "TOKEN_MOVE", move(tuca)), false, "o Mestre move");
});

test("ficha do Mestre, sem dono ou anterior ao convite, e token simples continuam do Mestre", async () => {
  for (const owner of ["", "local", GM]) {
    const doc = campanha();
    doc.sheetsById.ogro.owner_pubkey_p256 = owner;
    const m = await mestre(doc);
    await m.poe("ogro");
    assert.equal(m.peca("ogro").ownerRouteId, GM, `dono "${owner}"`);
    assert.ok(refused(m.state.campaignDoc, ANA, "TOKEN_MOVE", move(m.peca("ogro"))));
  }
  const m = await mestre();
  await addTrayToken(m.state, { kind: "simple", name: "Goblin" }, { store: m.store });
  assert.equal(getActiveScene(m.state).tokens.find((t) => t.name === "Goblin").ownerRouteId, GM);
});

test("o dono que a jogadora escreve não vale: nem na ficha nova, nem sobre a ficha de outra ou do Mestre", async () => {
  let doc = apply(campanha(), BIA, "SHEET_UPSERT", { sheet: sheet("isca", "Isca", ANA) });
  assert.equal(doc.sheetsById.isca.owner_pubkey_p256, BIA, "vale quem assinou");
  for (const id of ["tuca", "ogro"]) assert.ok(refused(doc, BIA, "SHEET_UPSERT", { sheet: sheet(id, "Minha", BIA) }), id);
  const m = await mestre(doc);
  for (const id of ["isca", "tuca", "ogro"]) await m.poe(id);
  assert.deepEqual(["isca", "tuca", "ogro"].map((id) => m.peca(id).ownerRouteId), [BIA, ANA, GM]);
  doc = m.state.campaignDoc;
  for (const id of ["tuca", "ogro"]) {
    const tok = m.peca(id);
    assert.ok(refused(doc, BIA, "TOKEN_UPSERT", { token: { ...tok, ownerRouteId: BIA } }), `tomar ${id} à mão`);
    assert.ok(refused(doc, BIA, "TOKEN_LAYER_SET", { tokenId: tok.tokenId, layer: "gm" }));
    assert.ok(refused(doc, BIA, "TOKEN_CHANGE_FLOOR", { tokenId: tok.tokenId, floorZ: 0, x: 0, y: 0 }));
  }
});

/** Mesa antiga: a peça da Tuca foi gravada como do Mestre, já ferida, com condição e fora do lugar de origem. */
async function mesaAntiga() {
  const doc = campanha();
  const antiga = { tokenId: "tok-antigo", sheetId: "tuca", name: "Tuca", layer: "player", x: 4, y: 3, hpMax: 20, hpCurrent: 7, color: "#112233", hpVisible: "status", conditions: [{ id: "caido" }], ownerRouteId: GM };
  return mestre(apply(doc, GM, "TOKEN_UPSERT", { token: antiga }));
}

test("peça antiga: o Mestre a dá a quem joga pela bandeja, a mesma peça, sem recriar", async () => {
  const m = await mesaAntiga();
  const antes = m.peca("tuca");
  assert.ok(refused(m.state.campaignDoc, ANA, "TOKEN_MOVE", move(antes)), "antes ela não move");
  const html = renderTokenTray(m.state, getActiveScene(m.state));
  assert.match(html, /data-sheet-id="tuca"[^>]*aria-label="Dar a peça Tuca a quem joga com ela"[^>]*>Dar a quem joga</);
  const total = getActiveScene(m.state).tokens.length;
  await ACTION_HANDLERS["tray-add"](m.state, { dataset: { trayKind: "sheet", sheetId: "tuca" } }, null, { store: m.store });
  assert.deepEqual(m.peca("tuca"), { ...antes, ownerRouteId: ANA });
  assert.equal(getActiveScene(m.state).tokens.length, total);
  assert.match(m.state.mapNotice, /Tuca.*quem joga/);
  assert.equal(refused(m.state.campaignDoc, ANA, "TOKEN_MOVE", move(antes)), false);
  assert.match(renderTokenTray(m.state, getActiveScene(m.state)), /disabled aria-label="No mapa: Tuca"/, "depois de dada, não oferece de novo");
});

test("peça antiga: ficha sem dono de mesa não oferece dar, e o clique não muda a posse", async () => {
  const m = await mestre();
  await m.poe("ogro");
  assert.doesNotMatch(renderTokenTray(m.state, getActiveScene(m.state)), /Dar a/);
  const doc = m.state.campaignDoc;
  await m.poe("ogro");
  assert.equal(m.state.campaignDoc, doc);
  assert.match(m.state.mapNotice, /já está no mapa/);
});

test("peça antiga: quando o nome da peça não é o da ficha, o botão diz qual peça o Mestre vai dar", async () => {
  const doc = apply(campanha(), GM, "TOKEN_UPSERT", { token: { tokenId: "tok-npc", sheetId: "tuca", name: "Sentinela <b>", layer: "player", x: 4, y: 3, ownerRouteId: GM } });
  const m = await mestre(doc);
  const html = renderTokenTray(m.state, getActiveScene(m.state));
  assert.match(html, /aria-label="Dar a peça Sentinela &lt;b&gt; a quem joga com Tuca">Dar Sentinela &lt;b&gt; a quem joga</);
  assert.equal(m.peca("tuca").ownerRouteId, GM, "nada muda sem o clique do Mestre");
});

test("peça antiga: na visão de jogador ninguém dá peça", async () => {
  const m = await mesaAntiga();
  m.state.viewerRole = "player";
  await m.poe("tuca");
  assert.equal(m.peca("tuca").ownerRouteId, GM);
  assert.equal(renderTokenTray(m.state, getActiveScene(m.state)), "");
});

test("cena que o Mestre não abriu: a dona não move nem muda de andar a própria peça de lá, mesmo à mão", async () => {
  const m = await mestre();
  await m.poe("tuca");
  const tuca = m.peca("tuca");
  const outra = createSceneDoc({ sceneId: "sc-secreta", name: "Secreta", tokens: [{ ...tuca, x: 5, y: 5 }] });
  const doc = apply(m.state.campaignDoc, GM, "SCENE_UPSERT", { scene: outra });
  assert.notEqual(doc.activeSceneId, "sc-secreta");
  for (const [type, extra] of [["TOKEN_MOVE", {}], ["TOKEN_CHANGE_FLOOR", { floorZ: 0 }]]) {
    assert.ok(refused(doc, ANA, type, { ...move(tuca), ...extra, sceneId: "sc-secreta" }), `${type} na cena fechada`);
    assert.equal(refused(doc, ANA, type, { ...move(tuca), ...extra }), false, `${type} na cena aberta`);
  }
});

test("névoa e Camada do Mestre: a peça que a dona não vê não se move por ela", async () => {
  const m = await mestre();
  await m.poe("tuca");
  const tuca = m.peca("tuca");
  const doc = m.state.campaignDoc;
  const oculta = apply(doc, GM, "TOKEN_LAYER_SET", { tokenId: tuca.tokenId, layer: "gm" });
  const nevoa = structuredClone(doc);
  nevoa.scenesById[nevoa.activeSceneId].floors[0].fog = { enabled: true, revealedRects: [] };
  for (const [nome, d] of [["camada do Mestre", oculta], ["névoa", nevoa]]) {
    assert.ok(refused(d, ANA, "TOKEN_MOVE", move(tuca)), `${nome}: mover`);
    assert.ok(refused(d, ANA, "TOKEN_CHANGE_FLOOR", { ...move(tuca), floorZ: 0 }), `${nome}: andar`);
    const visao = projectStateForPlayer(d, "player", ANA);
    assert.equal(visao.scenesById[visao.activeSceneId].tokens.some((t) => t.sheetId === "tuca"), false, nome);
  }
});

test("vez no combate: a faixa diz 'Sua vez!' só à dona da peça", async () => {
  const m = await mestre();
  await m.poe("tuca");
  const tuca = m.peca("tuca");
  const doc = structuredClone(m.state.campaignDoc);
  doc.initiative = { active: true, round: 1, turnIndex: 0, entries: [{ id: "e1", tokenId: tuca.tokenId, name: "Tuca", roll: 12, hidden: false }] };
  const faixa = (quem) => {
    const v = projectStateForPlayer(doc, "player", quem);
    return renderTurnBanner({ initiative: v.initiative, vttKeypair: { routeId: quem } }, v.scenesById[v.activeSceneId]);
  };
  assert.match(faixa(ANA), /Sua vez!/);
  assert.match(faixa(BIA), /Vez de Tuca/);
});

test("a peça não abre a ficha de ninguém: a outra jogadora segue sem ler nem gravar a ficha da dona", async () => {
  const m = await mestre();
  await m.poe("tuca");
  const doc = m.state.campaignDoc;
  assert.equal(projectStateForPlayer(doc, "player", BIA).sheetsById.tuca.pools_base, undefined);
  assert.ok(refused(doc, BIA, "SHEET_DELTA", { sheetId: "tuca", target_pool: "hp_current", delta: -5 }));
  assert.equal(refused(doc, ANA, "SHEET_DELTA", { sheetId: "tuca", target_pool: "hp_current", delta: -5 }), false);
});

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
