/**
 * @file A peça da ficha de quem joga é dessa pessoa: o Mestre põe a ficha no mapa e quem criou a ficha move a peça; só ela
 * e o Mestre. A posse sai da ficha que o Mestre guarda (o autor assinado do `SHEET_UPSERT`), nunca do dono escrito por
 * quem joga; ter a peça não dá ficha a ninguém. Cobre a peça antiga (dada sem recriar), a op mandada à mão, a cena
 * fechada, a névoa na origem e no destino, a chave nova do Mestre, a faixa da vez e a mesa com dois e com três
 * pares (Mestre e uma ou duas jogadoras) por um canal em memória, sem rede.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { getActiveScene, moveTokenInScene } from "../client/js/dungeon/dungeon-scene-actions.js";
import { hydrateStateFromCampaign } from "../client/js/dungeon/dungeon-sync-bridge.js";
import { ACTION_HANDLERS } from "../client/js/dungeon/dungeon-controller-actions.js";
import { addTrayToken } from "../client/js/dungeon/token-tray-actions.js";
import { renderSafetyGmPanel } from "../client/js/dungeon/screen-table-safety.js";
import { renderTokenTray } from "../client/js/dungeon/screen-token-tray.js";
import { renderTurnBanner } from "../client/js/dungeon/screen-table-tactics.js";
import { createCampaign, createVttOp } from "../client/js/dungeon/vtt-schema.js";
import { createSceneDoc } from "../client/js/dungeon/vtt-scene-schema.js";
import { projectStateForPlayer, reduceCampaign } from "../client/js/dungeon/vtt-reducer.js";
import { persistCampaignForHost, wireHostSyncPeer } from "../client/js/dungeon/vtt-host-wire.js";
import { roomToken } from "../client/js/dungeon/dungeon-sync-bridge.js";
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
  await ACTION_HANDLERS["tray-add"](m.state, { dataset: { trayKind: "sheet", sheetId: "tuca", tokenId: antes.tokenId } }, null, { store: m.store });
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

/** Mesa com a Tuca em (1,1) e a névoa ligada: no térreo só a coluna 0 a 2 à vista; no andar 1 (menor), tudo coberto. */
async function mesaComNevoa() {
  const m = await mestre();
  await m.poe("tuca");
  const doc = structuredClone(apply(m.state.campaignDoc, GM, "TOKEN_MOVE", move(m.peca("tuca"))));
  const scene = doc.scenesById[doc.activeSceneId];
  const [terreo] = scene.floors;
  terreo.fog = { enabled: true, revealedRects: [{ x: 0, y: 0, w: 3 * terreo.grid.cellPx, h: 9999 }] };
  scene.floors = [terreo, { ...structuredClone(terreo), z: 1, name: "Sótão", widthPx: 4 * terreo.grid.cellPx, heightPx: 4 * terreo.grid.cellPx, fog: { enabled: true, revealedRects: [] } }];
  return { doc, tuca: scene.tokens.find((t) => t.sheetId === "tuca") };
}
const tucaEm = (doc) => doc.scenesById[doc.activeSceneId].tokens.find((t) => t.sheetId === "tuca");

test("névoa no destino: a peça não entra na casa nem no andar cobertos, fica à vista e segue andando", async () => {
  const { doc, tuca } = await mesaComNevoa();
  assert.ok(refused(doc, ANA, "TOKEN_MOVE", move(tuca, 3, 1)), "casa coberta");
  assert.ok(refused(doc, ANA, "TOKEN_CHANGE_FLOOR", { tokenId: tuca.tokenId, floorZ: 1 }), "andar coberto");
  assert.ok(refused(doc, ANA, "TOKEN_CHANGE_FLOOR", { tokenId: tuca.tokenId, floorZ: 0, x: 5, y: 1 }), "casa coberta pela troca de andar");
  assert.ok(refused(doc, ANA, "TOKEN_CHANGE_FLOOR", { tokenId: tuca.tokenId, floorZ: 9 }), "andar que não existe");
  assert.equal(tucaEm(apply(doc, ANA, "TOKEN_MOVE", move(tuca, 2, 1))).x, 2);
  assert.equal(tucaEm(apply(doc, GM, "TOKEN_MOVE", move(tuca, 3, 1))).x, 3, "o Mestre leva aonde quiser");
  doc.scenesById[doc.activeSceneId].floors[1].fog.enabled = false;
  assert.equal(tucaEm(apply(doc, ANA, "TOKEN_CHANGE_FLOOR", { tokenId: tuca.tokenId, floorZ: 1 })).floorZ, 1, "andar à vista");
});

test("a recusa da névoa é a mesma com ou sem algo escondido no destino", async () => {
  const { doc, tuca } = await mesaComNevoa();
  const cheio = apply(doc, GM, "TOKEN_UPSERT", { token: { tokenId: "tok-emboscada", name: "Emboscada", layer: "gm", x: 3, y: 1 } });
  for (const d of [doc, cheio]) {
    const v = projectStateForPlayer(d, "player", ANA);
    const state = { campaignDoc: v, scene: v.scenesById[v.activeSceneId], joinMode: "p2p_player", vttKeypair: { routeId: ANA }, rollError: "", syncPeer: { dispatchOp: () => assert.fail("nem sai do aparelho") } };
    await moveTokenInScene(state, tuca.tokenId, 3, 1);
    assert.equal(state.rollError, "A névoa cobre esse lugar. A peça ficou onde estava.");
  }
});

test("posição sempre dentro do mapa do andar da peça, ao mover e ao trocar de andar", async () => {
  const { doc, tuca } = await mesaComNevoa();
  const longe = { tokenId: tuca.tokenId, x: 1e9, y: 1e9 };
  const noSotao = tucaEm(apply(doc, GM, "TOKEN_CHANGE_FLOOR", { ...longe, floorZ: 1 }));
  assert.deepEqual([noSotao.floorZ, noSotao.x, noSotao.y], [1, 3, 3]);
  const depois = tucaEm(apply(apply(doc, GM, "TOKEN_CHANGE_FLOOR", { tokenId: tuca.tokenId, floorZ: 1 }), GM, "TOKEN_MOVE", longe));
  assert.deepEqual([depois.x, depois.y], [3, 3], "limite do andar da peça, não do andar na tela do Mestre");
});

const lido = (doc, quem, id) => projectStateForPlayer(doc, "player", quem).sheetsById[id]?.pools_base;
const dano = (sheetId) => ({ sheetId, target_pool: "hp_current", delta: -5 });

test("id de ficha parecido não alcança a ficha de outra pessoa nem do Mestre", async () => {
  for (const alvo of ["ogro", "tuca"]) {
    for (const id of [`${alvo} `, ` ${alvo}`, `${alvo}\u00a0`, `${alvo}\n`, `${alvo}\u200b`, alvo.toUpperCase(), [alvo]]) {
      const nome = JSON.stringify(id);
      const base = campanha();
      const enviada = apply(base, BIA, "SHEET_UPSERT", { sheet: sheet(id, "Bia", BIA) });
      const forjada = structuredClone(base); // ficha já gravada por uma versão antiga
      forjada.sheetsById[String(id)] = String(id) === alvo ? forjada.sheetsById[alvo] : sheet(String(id), "Bia", BIA);
      for (const doc of [enviada, forjada]) {
        const m = await mestre(structuredClone(doc));
        await m.poe(String(id));
        const fim = m.state.campaignDoc;
        assert.equal(lido(fim, BIA, alvo), undefined, `${nome}: leitura`);
        assert.ok(refused(fim, BIA, "SHEET_DELTA", dano(alvo)), `${nome}: gravação`);
        assert.equal(m.peca(alvo)?.ownerRouteId === BIA, false, `${nome}: peça`);
      }
    }
  }
});

test("id de ficha fora do formato: a mesa recusa a ficha nova; a já gravada não vai ao mapa, e o Mestre lê o motivo", async () => {
  const base = campanha();
  for (const id of ["ogro ", "ogro\u200b", "", ["nova"]]) assert.ok(refused(base, BIA, "SHEET_UPSERT", { sheet: sheet(id, "Bia", BIA) }), JSON.stringify(id));
  const antiga = structuredClone(base);
  antiga.sheetsById["ogro "] = sheet("ogro ", "Bia", BIA);
  assert.equal(refused(antiga, BIA, "SHEET_UPSERT", { sheet: sheet("ogro ", "Bia", BIA) }), false, "a dona segue gravando a ficha antiga");
  const m = await mestre(antiga);
  await m.poe("ogro ");
  assert.equal(m.peca("ogro"), undefined);
  assert.match(m.state.mapNotice, /não pode ir ao mapa/);
});

test("ter a peça não dá a ficha: o redutor não grava peça de ficha alheia em nome de quem não é a dona", async () => {
  const token = { tokenId: "tok-x", sheetId: "ogro", name: "Ogro", layer: "player", x: 1, y: 1, ownerRouteId: BIA };
  const cena = createSceneDoc({ sceneId: "sc-nova", name: "Nova", tokens: [token] });
  for (const doc of [apply(campanha(), GM, "TOKEN_UPSERT", { token }), apply(campanha(), GM, "SCENE_UPSERT", { scene: cena, setActive: true })]) {
    assert.equal(doc.scenesById[doc.activeSceneId].tokens.find((t) => t.tokenId === "tok-x").ownerRouteId, GM);
    assert.equal(lido(doc, BIA, "ogro"), undefined);
    assert.ok(refused(doc, BIA, "SHEET_DELTA", dano("ogro")));
  }
});

test("ficha que se diz reduzida não escapa da regra no aparelho do Mestre", async () => {
  const token = (sheetId) => ({ token: { tokenId: "tok-x", sheetId, name: "X", layer: "player", x: 1, y: 1, ownerRouteId: BIA } });
  const casos = [
    ["jogadora manda a própria", apply(campanha(), ANA, "SHEET_UPSERT", { sheet: { ...sheet("tuca", "Tuca", ""), reduced: true } }), "tuca"],
    ["Mestre importa sem dono", apply(campanha(), GM, "SHEET_UPSERT", { sheet: { ...sheet("lobo", "Lobo", ""), reduced: true } }), "lobo"],
  ];
  const antiga = campanha();
  antiga.sheetsById.tuca.reduced = true;
  for (const [caso, base, id] of [...casos, ["já gravada com a marca", antiga, "tuca"]]) {
    const doc = apply(base, GM, "TOKEN_UPSERT", token(id));
    assert.equal(doc.scenesById[doc.activeSceneId].tokens.find((t) => t.tokenId === "tok-x").ownerRouteId, GM, caso);
    assert.equal(lido(doc, BIA, id), undefined, `${caso}: leitura`);
    assert.ok(refused(doc, BIA, "SHEET_DELTA", dano(id)), `${caso}: gravação`);
  }
});

test("peça gravada antes da ficha não abre a ficha que chega depois, seja de quem for", async () => {
  const token = { tokenId: "tok-x", sheetId: "nova", name: "Nova", layer: "player", x: 1, y: 1, ownerRouteId: BIA };
  for (const [quem, dona] of [[GM, ""], [ANA, ANA]]) {
    const doc = apply(apply(campanha(), GM, "TOKEN_UPSERT", { token }), quem, "SHEET_UPSERT", { sheet: sheet("nova", "Nova", dona) });
    assert.equal(lido(doc, BIA, "nova"), undefined, `${quem}: leitura`);
    assert.ok(refused(doc, BIA, "SHEET_DELTA", dano("nova")), `${quem}: gravação`);
  }
});

test("peça que o Mestre revela já em nome da Ana: a Bia, que ainda não tem a ficha, aceita o movimento seguinte", () => {
  const token = { tokenId: "tok-x", sheetId: "tuca", name: "Tuca", x: 1, y: 1, ownerRouteId: ANA };
  const escondida = apply(campanha(), GM, "TOKEN_UPSERT", { token: { ...token, layer: "gm" } });
  const daBia = projectStateForPlayer(escondida, "player", BIA);
  assert.equal(daBia.sheetsById.tuca, undefined);
  const revelada = reduceCampaign(daBia, op(GM, "TOKEN_UPSERT", { token: { ...token, layer: "player" } }));
  assert.equal(refused(revelada, ANA, "TOKEN_MOVE", { tokenId: "tok-x", x: 2, y: 1 }), false);
});

test("a ficha muda de dona pelo Mestre: a peça sai do nome da antiga, que perde leitura e gravação", async () => {
  const m = await mestre();
  await m.poe("tuca");
  const doc = apply(m.state.campaignDoc, GM, "SHEET_UPSERT", { sheet: { ...m.state.campaignDoc.sheetsById.tuca, owner_pubkey_p256: BIA } });
  assert.notEqual(tucaEm(doc).ownerRouteId, ANA);
  assert.equal(lido(doc, ANA, "tuca"), undefined);
  assert.ok(refused(doc, ANA, "SHEET_DELTA", dano("tuca")));
});

test("peça de ficha que não existe: a ficha nova com o mesmo id e nome não a alcança, e a bandeja não a oferece", async () => {
  const doc = createCampaign({ id: "mesa-orfa", name: "Órfã", gmRouteId: GM, sheetsById: { ogro: sheet("ogro", "Ogro", "") } });
  assert.ok(doc.scenesById[doc.activeSceneId].tokens.some((t) => t.sheetId === "lyra"), "a cena inicial traz a peça órfã");
  const m = await mestre(apply(doc, ANA, "SHEET_UPSERT", { sheet: sheet("lyra", "Lyra", ANA) }));
  const orfa = getActiveScene(m.state).tokens.find((t) => t.tokenId === "tok-lyra");
  assert.deepEqual([orfa.sheetId, orfa.ownerRouteId], ["", GM]);
  assert.doesNotMatch(renderTokenTray(m.state, getActiveScene(m.state)), /Dar /);
  await m.poe("lyra");
  assert.equal(m.peca("lyra").ownerRouteId, ANA, "a ficha dela ganha peça própria");
});

test("dar a peça: um toque dá só a que o botão cita, nunca a escondida", async () => {
  const m0 = await mesaAntiga();
  const antiga = m0.peca("tuca");
  const extra = (d, t) => apply(d, GM, "TOKEN_UPSERT", { token: { ...antiga, ...t } });
  const doc = extra(extra(m0.state.campaignDoc, { tokenId: "tok-lobo", name: "Lobo", layer: "gm" }), { tokenId: "tok-corvo", name: "Corvo", x: 6 });
  const m = await mestre(doc);
  const donos = () => Object.fromEntries(getActiveScene(m.state).tokens.filter((t) => t.sheetId === "tuca").map((t) => [t.name, t.ownerRouteId]));
  const botao = () => renderTokenTray(m.state, getActiveScene(m.state)).match(/data-token-id="([^"]*)" aria-label="Dar a peça (\S+)/);
  const toca = (tokenId) => ACTION_HANDLERS["tray-add"](m.state, { dataset: { trayKind: "sheet", sheetId: "tuca", tokenId } }, null, { store: m.store });
  assert.equal(botao()[2], "Tuca");
  await toca(botao()[1]);
  assert.deepEqual(donos(), { Tuca: ANA, Lobo: GM, Corvo: GM });
  assert.equal(botao()[2], "Corvo");
  await toca("tok-lobo");
  assert.equal(donos().Lobo, GM, "peça escondida não se dá nem com o id dela");
  await toca(botao()[1]);
  assert.deepEqual([donos(), botao()], [{ Tuca: ANA, Lobo: GM, Corvo: ANA }, null]);
});

test("convite novo com outra chave: fichas e peças da rota antiga do Mestre seguem dele; as da jogadora, dela", async () => {
  const doc = campanha();
  doc.sheetsById.ogro.owner_pubkey_p256 = GM;
  const m = await mestre(doc);
  for (const id of ["tuca", "ogro"]) await m.poe(id);
  const NOVA = "vx_gm_nova";
  await persistCampaignForHost(m.state, { routeId: NOVA }, m.store, roomToken(m.state));
  m.state.vttKeypair = { routeId: NOVA };
  assert.equal(m.state.campaignDoc.gmRouteId, NOVA);
  assert.equal(m.state.campaignDoc.sheetsById.ogro.owner_pubkey_p256, NOVA);
  assert.deepEqual([m.peca("ogro").ownerRouteId, m.peca("tuca").ownerRouteId], [NOVA, ANA]);
  assert.doesNotMatch(renderTokenTray(m.state, getActiveScene(m.state)), /Dar /);
});

test("faixa da vez: a faixa diz 'Sua vez!' só à dona da peça", async () => {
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
