/**
 * @file Cair e voltar (R5), aba fechada: o jogador que fecha a aba e abre o link do convite de novo volta à mesma mesa
 * com a mesma identidade de jogador (o mesmo `routeId`), sem passar de novo pela porta do Mestre e sem perder o token
 * dele. Duas abas abertas ao mesmo tempo seguem sendo dois jogadores; "Sair rápido" e outra conta não herdam a
 * identidade. Hub em memória, armazém de pares em memória e travas entre abas falsas: nada de rede.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { quickExit } from "../client/js/app/screens-guardian-link.js";
import { holdMesaTabLock } from "../client/js/app/storage-durability-flow.js";
import { generateTableInvite } from "../client/js/dungeon/dungeon-scene-actions.js";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { dispatchCampaignOp } from "../client/js/dungeon/dungeon-sync-bridge.js";
import { attachVttPlayerJoin } from "../client/js/dungeon/dungeon-vtt-join.js";
import { createMemoryVttBackend, createVttStore, setVttAccountResolver } from "../client/js/dungeon/vtt-store.js";
import { createInMemorySyncHub } from "../client/js/dungeon/vtt-sync.js";
import { waitUntil } from "./helpers/wait-until.js";

const novoArmazenamento = () => new globalThis.localStorage.constructor();

/** Armazém de pares em memória, no lugar do IndexedDB (um por perfil de navegador). */
function novoArmazem() {
  const rows = new Map();
  return {
    rows,
    get: async (id) => rows.get(id),
    put: async (record) => { rows.set(record.id, record); },
    deleteWhere: async (match) => { for (const [id, r] of rows) if (match(r)) rows.delete(id); },
  };
}

/**
 * Perfil de navegador: `localStorage`, armazém de pares e travas entre abas (Web Locks com `ifAvailable`) comuns a
 * todas as abas. Cada aba tem o próprio `sessionStorage`; fechar a aba solta as travas que ela segurava.
 */
function perfilDoNavegador() {
  const presas = new Map();
  const perfil = { local: novoArmazenamento(), keyStore: novoArmazem() };
  perfil.aba = () => {
    const minhas = new Set();
    const locks = {
      request: async (name, opts, fn) => {
        const cb = typeof opts === "function" ? opts : fn;
        if (presas.has(name)) return cb(null);
        presas.set(name, minhas);
        minhas.add(name);
        return cb({ name });
      },
    };
    const fecha = () => { minhas.forEach((n) => presas.delete(n)); minhas.clear(); };
    return { storage: novoArmazenamento(), locks, fecha };
  };
  /** Recarrega a aba: a página solta as travas, a sessão da aba (`sessionStorage`) fica. */
  perfil.recarrega = (aba) => {
    aba.fecha();
    return { ...perfil.aba(), storage: aba.storage };
  };
  return perfil;
}

/** Mesa com convite gerado, sobre um hub em memória. */
async function mesaComConvite() {
  const hub = createInMemorySyncHub();
  const network = { createBroadcast: (_room, peerId) => hub.connect(peerId) };
  const store = createVttStore(createMemoryVttBackend());
  const gm = createDungeonSessionState({ viewerRole: "gm", campaignId: "", syncPeer: null });
  const href = await generateTableInvite(gm, { store, network });
  return { store, network, gm, href, id: gm.campaignId };
}

/** Abre o convite numa aba do perfil: sessão nova da página, com os armazenamentos da aba e do perfil. */
async function abreConvite(mesa, perfil, aba) {
  const state = createDungeonSessionState({ campaignId: "", syncPeer: null });
  const playerKey = { storage: aba.storage, keyStore: perfil.keyStore, local: perfil.local, locks: aba.locks };
  const res = await attachVttPlayerJoin(state, mesa.href, { network: mesa.network, playerKey });
  assert.equal(res.ok, true);
  return state;
}

const naMesa = (jogador, mesa) => waitUntil(() => jogador.campaignDoc?.id === mesa.id, 1500);
const naFila = (mesa) => (mesa.gm.tablePendingPeers || []).map((p) => p.routeId);
/** Expulsar alguém fecha a porta: dali em diante, identidade nova espera o Mestre deixar entrar. */
const fechaPorta = (mesa) => dispatchCampaignOp(mesa.gm, "SAFETY_EXPEL", { routeId: "vx_outra_pessoa" }, { store: mesa.store });

/** Entra pela aba A, a porta fecha, a aba A é fechada. */
async function jogouEFechou(mesa, perfil) {
  const a = perfil.aba();
  const antes = await abreConvite(mesa, perfil, a);
  assert.ok(await naMesa(antes, mesa), "entrada inicial");
  await fechaPorta(mesa);
  antes.syncPeer.close();
  return { a, antes };
}

test("fecha a aba e abre o link de novo: mesma identidade, volta à mesa sem pedir para entrar", async () => {
  const mesa = await mesaComConvite();
  const perfil = perfilDoNavegador();
  const { a, antes } = await jogouEFechou(mesa, perfil);
  a.fecha();
  const depois = await abreConvite(mesa, perfil, perfil.aba());
  assert.equal(depois.vttKeypair.routeId, antes.vttKeypair.routeId, "a aba nova retoma a identidade da aba fechada");
  assert.ok(await naMesa(depois, mesa), "volta a receber a mesa");
  assert.equal(depois.tableAccess, "ok", "não fica na porta esperando o Mestre");
  assert.deepEqual(naFila(mesa), [], "nenhum pedido novo na fila do Mestre");
  depois.syncPeer.close();
});

test("o token do jogador continua dele depois de fechar a aba e voltar pelo link", async () => {
  const mesa = await mesaComConvite();
  const perfil = perfilDoNavegador();
  const { a, antes } = await jogouEFechou(mesa, perfil);
  const sceneId = mesa.gm.scene.sceneId;
  const token = { tokenId: "tk-lyra", name: "Lyra", layer: "player", ownerRouteId: antes.vttKeypair.routeId, x: 1, y: 1 };
  await dispatchCampaignOp(mesa.gm, "TOKEN_UPSERT", { sceneId, token }, { store: mesa.store });
  a.fecha();
  const depois = await abreConvite(mesa, perfil, perfil.aba());
  assert.ok(await naMesa(depois, mesa));
  const meu = (depois.scene?.tokens || []).find((t) => t.tokenId === "tk-lyra");
  assert.equal(meu?.ownerRouteId, depois.vttKeypair.routeId, "o jogador que volta ainda é o dono do token");
  depois.syncPeer.close();
});

test("duas abas abertas ao mesmo tempo seguem sendo dois jogadores", async () => {
  const mesa = await mesaComConvite();
  const perfil = perfilDoNavegador();
  const um = await abreConvite(mesa, perfil, perfil.aba());
  const dois = await abreConvite(mesa, perfil, perfil.aba());
  assert.notEqual(dois.vttKeypair.routeId, um.vttKeypair.routeId, "a aba que segue aberta não cede a identidade");
  um.syncPeer.close();
  dois.syncPeer.close();
});

test("Sair rápido: a aba seguinte não retoma a identidade esquecida", async () => {
  const mesa = await mesaComConvite();
  const perfil = perfilDoNavegador();
  const a = perfil.aba();
  const antes = await abreConvite(mesa, perfil, a);
  quickExit({ storage: a.storage, local: perfil.local, go: () => {} });
  antes.syncPeer.close();
  a.fecha();
  const depois = await abreConvite(mesa, perfil, perfil.aba());
  assert.notEqual(depois.vttKeypair.routeId, antes.vttKeypair.routeId);
  depois.syncPeer.close();
});

test("outra conta no mesmo aparelho não herda a identidade da aba fechada", async () => {
  const mesa = await mesaComConvite();
  const perfil = perfilDoNavegador();
  setVttAccountResolver(() => "vx_conta_a");
  try {
    const a = perfil.aba();
    const comA = await abreConvite(mesa, perfil, a);
    comA.syncPeer.close();
    a.fecha();
    setVttAccountResolver(() => "vx_conta_b");
    const comB = await abreConvite(mesa, perfil, perfil.aba());
    assert.notEqual(comB.vttKeypair.routeId, comA.vttKeypair.routeId);
    comB.syncPeer.close();
  } finally {
    setVttAccountResolver(() => "");
  }
});

test("aba recarregada fora da Mesa segura o id: a aba nova que abre o link é outro jogador", async () => {
  const mesa = await mesaComConvite();
  const perfil = perfilDoNavegador();
  const a = perfil.aba();
  const antes = await abreConvite(mesa, perfil, a);
  antes.syncPeer.close();
  const aRecarregada = perfil.recarrega(a); // recarrega na Praça: o boot do app roda, a Mesa não
  assert.equal(await holdMesaTabLock({ storage: aRecarregada.storage, locks: aRecarregada.locks }), true, "o boot pega a trava do id da aba");
  const b = await abreConvite(mesa, perfil, perfil.aba());
  const aDeVolta = await abreConvite(mesa, perfil, aRecarregada);
  assert.equal(aDeVolta.vttKeypair.routeId, antes.vttKeypair.routeId, "a aba A volta à Mesa com a mesma identidade");
  assert.notEqual(b.vttKeypair.routeId, aDeVolta.vttKeypair.routeId, "a aba nova não toma o id da aba viva");
  b.syncPeer.close();
  aDeVolta.syncPeer.close();
});

test("aba cujo id foi tomado por outra enquanto recarregava entra com outro id, sem dividir a identidade", async () => {
  const mesa = await mesaComConvite();
  const perfil = perfilDoNavegador();
  const a = perfil.aba();
  const antes = await abreConvite(mesa, perfil, a);
  antes.syncPeer.close();
  const aRecarregada = perfil.recarrega(a); // a aba nova abre o link antes do boot da aba A pegar a trava
  const b = await abreConvite(mesa, perfil, perfil.aba());
  assert.equal(b.vttKeypair.routeId, antes.vttKeypair.routeId, "a aba nova retomou o assento livre");
  assert.equal(await holdMesaTabLock({ storage: aRecarregada.storage, locks: aRecarregada.locks }), false);
  const aDeVolta = await abreConvite(mesa, perfil, aRecarregada);
  assert.notEqual(aDeVolta.vttKeypair.routeId, b.vttKeypair.routeId, "as duas abas abertas são dois jogadores");
  assert.notEqual(aRecarregada.storage.getItem("vox-vtt-tab"), b.storage?.getItem?.("vox-vtt-tab"));
  b.syncPeer.close();
  aDeVolta.syncPeer.close();
});
