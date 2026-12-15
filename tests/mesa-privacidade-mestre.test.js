/**
 * @file Privacidade da mesa: o jogador nunca vê o que o Mestre escondeu (token novo na névoa), só o Mestre manda o que só
 * o Mestre pode mandar (pedaço de blob e recusa de op), a exportação sem segredos não leva segredo do Mestre e a Carta X
 * chega aos outros jogadores sem dizer quem a acionou.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { createCampaign, createNoteDoc, createVttOp } from "../client/js/dungeon/vtt-schema.js";
import { projectStateForPlayer, reduceCampaign } from "../client/js/dungeon/vtt-reducer.js";
import { createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";
import { generateRoomKey, generateVttKeypair, signVttOp, splitBlobIntoChunks } from "../client/js/dungeon/vtt-sync-codec.js";
import { createInMemorySyncHub, createVttSyncPeer, filterOpForPlayer } from "../client/js/dungeon/vtt-sync.js";
import { decodeZipStore, packVoxRpg } from "../client/js/dungeon/vtt-portable.js";
import { sha256Hex } from "../client/js/rpg-crypto-table.js";
import { settlePeers } from "./helpers/wait-until.js";

const GM = "vx_mestre";
const P1 = "vx_jogador_1";
const P2 = "vx_jogador_2";
const MARCA = "SEGREDO_DO_MESTRE";
const DEC = new TextDecoder();

/** Mesa com uma cena de piso único sob névoa: só o canto (0..2, 0..2 em células) está revelado. */
function mesaComNevoa() {
  const floor = { z: 0, grid: { cellPx: 64 }, fog: { enabled: true, revealedRects: [{ id: "r", x: 0, y: 0, w: 192, h: 192 }] } };
  return createCampaign({ id: "mesa-nevoa", name: "Mesa", gmRouteId: GM, scenesById: { s1: { sceneId: "s1", floors: [floor], tokens: [] } }, activeSceneId: "s1" });
}

test("névoa: token novo que o Mestre põe na área escondida (sem tokenId, como a tela faz) não chega ao jogador", () => {
  const op = createVttOp({ opId: "op-orc", type: "TOKEN_UPSERT", actor: GM, lamport: 1, payload: { sceneId: "s1", token: { name: "Orc Emboscado", layer: "player", x: 20, y: 20 } } });
  const depois = reduceCampaign(mesaComNevoa(), op);
  assert.equal(depois.scenesById.s1.tokens.length, 1, "o Mestre aplicou a op");
  assert.equal(projectStateForPlayer(depois, "player", P1).scenesById.s1.tokens.length, 0, "o snapshot não mostra o token");
  const out = filterOpForPlayer(depois, op, P1);
  assert.ok(!JSON.stringify(out ?? null).includes("Orc Emboscado"), `o delta não pode levar o token escondido: ${JSON.stringify(out)}`);
});

function makeStore() {
  return createVttStore(createMemoryVttBackend(), {
    requestPersistenceFn: async () => ({ persisted: true, isSupported: true }),
    estimateStorageFn: async () => ({ quota: 100000, usage: 100, percentage: 0.1, isSupported: true }),
    checkPersistenceFn: async () => true,
  });
}

test("só o Mestre manda pedaço de blob e recusa de op: o mesmo par vindo de outro jogador é ignorado", async () => {
  const [gm, player] = [await generateVttKeypair(), await generateVttKeypair()];
  const hub = createInMemorySyncHub();
  const roomKey = generateRoomKey();
  const store = makeStore();
  const rejeicoes = [];
  const blobs = [];
  const peer = createVttSyncPeer({ role: "player", campaignId: "mesa-blob", keypair: player, store, transport: hub.connect(player.routeId), roomKey, gmRouteId: gm.routeId, onRejected: (m) => rejeicoes.push(m), onBlobReceived: (h) => blobs.push(h) });
  const intruso = hub.connect("vx_intruso");
  const bytes = new TextEncoder().encode("imagem plantada por outro jogador");
  const hash = await sha256Hex(bytes);
  for (const chunk of splitBlobIntoChunks(hash, bytes)) intruso.send(player.routeId, { ...chunk, roomKey });
  intruso.send(player.routeId, { kind: "OP_REJECTED", roomKey, opId: "op-x", reason: "revoked" });
  await settlePeers(peer);
  assert.deepEqual({ blobs, rejeicoes: rejeicoes.length, guardado: Boolean(await store.getBlob(hash)) }, { blobs: [], rejeicoes: 0, guardado: false });
  const mestre = hub.connect(gm.routeId);
  for (const chunk of splitBlobIntoChunks(hash, bytes)) mestre.send(player.routeId, { ...chunk, roomKey });
  mestre.send(player.routeId, { kind: "OP_REJECTED", roomKey, opId: "op-x", reason: "unauthorized" });
  await settlePeers(peer);
  assert.deepEqual({ blobs, rejeicoes: rejeicoes.length }, { blobs: [hash], rejeicoes: 1 }, "do Mestre, os dois chegam");
  peer.close();
});

test("exportar sem segredos: nenhum arquivo do pacote leva segredo do Mestre (campaign.json inclusive)", async () => {
  const camp = createCampaign({
    id: "mesa-export",
    name: "Mesa",
    gmRouteId: GM,
    notesById: {
      plano: createNoteDoc({ id: "plano", title: "Plano", publicMarkdown: `${MARCA} nota só do Mestre`, visibility: "gm_only" }),
      pista: createNoteDoc({ id: "pista", title: "Pista", publicMarkdown: "porta sul", gmSecretMarkdown: `${MARCA} na nota` }),
    },
    sheetsById: {
      heroi: { character_id: "heroi", name: "Heroína", class_name: "Guerreira" },
      "ficha-vilao": { character_id: "ficha-vilao", name: `${MARCA} Lorde Sombrio`, class_name: "Necromante" },
    },
    scenesById: {
      s1: {
        sceneId: "s1",
        tokens: [
          { tokenId: "heroina", name: "Heroína", layer: "player", sheetId: "heroi", x: 0, y: 0 },
          { tokenId: "vilao", name: `${MARCA} vilao`, layer: "gm", sheetId: "ficha-vilao", avatarBlobHash: "hashdovilao" },
        ],
      },
    },
    chronicle: [{ id: "c1", speaker: "Mestre", text: `${MARCA} na crônica`, visibility: "gm" }],
  });
  const zip = await packVoxRpg(camp, new Map([["hashdovilao", new Uint8Array([1, 2, 3])]]), { includeGmSecrets: false });
  const files = decodeZipStore(zip);
  const vazam = [...files].filter(([name, data]) => name === "assets/hashdovilao" || DEC.decode(data).includes(MARCA)).map(([name]) => name);
  assert.deepEqual(vazam, [], "arquivos com segredo do Mestre");
  assert.ok(files.has("notas/pista.md"), "a nota pública continua no pacote");
  assert.ok(files.has("fichas/heroi.md"), "a ficha de token visível continua no pacote");
  assert.ok(!files.has("fichas/ficha-vilao.md"), "a ficha ligada só a token escondido fica fora");
});

test("exportar sem segredos: a ficha do monstro escondido na névoa fica fora; a do token revelado vai", async () => {
  const base = mesaComNevoa();
  const tokens = [
    { tokenId: "guarda", name: "Guarda", layer: "player", sheetId: "ficha-guarda", x: 1, y: 1 },
    { tokenId: "orc", name: "Orc", layer: "player", sheetId: "ficha-orc", x: 20, y: 20 },
  ];
  const camp = createCampaign({
    ...base,
    sheetsById: { "ficha-guarda": { character_id: "ficha-guarda", name: "Guarda" }, "ficha-orc": { character_id: "ficha-orc", name: `${MARCA} Orc` } },
    scenesById: { s1: { ...base.scenesById.s1, tokens } },
  });
  const files = decodeZipStore(await packVoxRpg(camp, new Map(), { includeGmSecrets: false }));
  const vazam = [...files].filter(([, data]) => DEC.decode(data).includes(MARCA)).map(([name]) => name);
  assert.deepEqual({ vazam, guarda: files.has("fichas/ficha-guarda.md") }, { vazam: [], guarda: true });
});

test("Carta X: chega aos outros jogadores sem o autor (nem rota, nem chave, nem assinatura) e ainda conta no estado deles", async () => {
  const p1 = await generateVttKeypair();
  const mesa = createCampaign({ id: "mesa-x", name: "Mesa", gmRouteId: GM });
  const op = await signVttOp(createVttOp({ opId: "op-xcard", type: "SAFETY_XCARD", lamport: 1, payload: {} }), p1);
  const depois = reduceCampaign(mesa, op);
  assert.equal(depois.safety.xCard.count, 1);
  const out = filterOpForPlayer(depois, op, P2);
  const texto = JSON.stringify(out);
  assert.ok(!texto.includes(p1.routeId) && !texto.includes(op.sig) && !texto.includes(p1.publicJwk.x), `a op não pode identificar quem acionou: ${texto}`);
  const visaoDoP2 = reduceCampaign(projectStateForPlayer(mesa, "player", P2), out);
  assert.equal(visaoDoP2.safety.xCard.count, 1, "o outro jogador vê a Carta X");
});
