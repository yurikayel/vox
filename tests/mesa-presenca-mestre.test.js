/**
 * @file Presença do Mestre na mesa pela rede (o caminho de dois celulares): quando o Mestre sai do subVersus, a sincronia
 * dele fecha com o aviso de saída (`HOST_AWAY`); o jogador vê que o Mestre saiu e continua rolando, movendo o próprio
 * token e escrevendo. Essas ações ficam guardadas na sessão da aba e chegam ao Mestre, na ordem e uma vez só, quando ele
 * volta (`HOST_BACK` e o elo que reabre). Cobre também o F5 do jogador com a fila cheia, o envio que falha e o Mestre que
 * sai de novo no meio da entrega. Cliente de sinalização e transporte reais sobre o nó falso e o RTC falso: nenhum
 * tráfego externo e nenhuma espera fixa (o relógio do HELLO é falso e as condições são conferidas com `waitUntil`).
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { leaveDungeonArea } from "../client/js/labs/ai-social-dungeon-lab.js";
import { generateTableInvite } from "../client/js/dungeon/dungeon-scene-actions.js";
import { createDungeonSessionState, getDungeonSession } from "../client/js/dungeon/dungeon-state.js";
import { dispatchCampaignOp, leaveCampaignRoom } from "../client/js/dungeon/dungeon-sync-bridge.js";
import { HELD_OPS_KEY, HOST_AWAY_NOTICE, attachVttPlayerJoin, renderPlayerConnection } from "../client/js/dungeon/dungeon-vtt-join.js";
import { leaveGuestSeatFor, pauseHostSync, resumeHostAfter } from "../client/js/dungeon/vtt-host-wire.js";
import { createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";
import { forgetTabPlayerKey } from "../client/js/dungeon/vtt-sync-codec.js";
import { createInMemorySyncHub } from "../client/js/dungeon/vtt-sync.js";
import { createFakeRtcNetwork } from "./helpers/fake-rtc.js";
import { createFakeSignalingNode } from "./helpers/fake-signaling-node.js";
import { cofreEmMemoria } from "./helpers/host-key-vault.js";
import { waitUntil } from "./helpers/wait-until.js";

const EMPTY = { getItem: () => null };
const config = async () => ({ loadSignalingConfig: async () => ({ signalingUrls: ["wss://no.exemplo"] }), getSignalingCandidates: (c) => c.signalingUrls });
/** Relógio que nunca dispara: o reenvio do HELLO e os prazos da sinalização não correm sozinhos no teste. */
const parado = { schedule: () => ({}), cancel: () => {} };

/**
 * Relógio falso: guarda cada espera agendada (`schedule`/`cancel`, o mesmo contrato de `setTimeout`) e só dispara quando
 * o teste manda (`avanca`). `esperas()` lista o prazo de cada espera pendente.
 */
function relogioFalso() {
  const jobs = new Map();
  let n = 0;
  return {
    schedule: (fn, ms) => { n += 1; jobs.set(n, { fn, ms }); return n; },
    cancel: (id) => { jobs.delete(id); },
    esperas: () => [...jobs.values()].map((j) => j.ms),
    avanca: () => { const due = [...jobs.values()]; jobs.clear(); due.forEach((j) => j.fn()); },
  };
}

/** Opções de rede de um aparelho no nó falso, com `signaling.json` injetado e o relógio parado. */
const deviceNet = (node, rtc) => ({ storage: EMPTY, loadSignalingConfig: config, WebSocketImpl: node.WebSocket, fetchImpl: async () => ({}), ...parado, createPeerConnection: rtc.createPeerConnection });

/** `sessionStorage` de uma aba e armazém de pares do perfil: o F5 do jogador volta com o mesmo `routeId` e a mesma fila. */
function abaDoJogador() {
  const rows = new Map();
  const keyStore = { get: async (id) => rows.get(id), put: async (r) => { rows.set(r.id, r); }, deleteWhere: async () => {} };
  return { storage: new globalThis.localStorage.constructor(), keyStore };
}

/** Jogador que abre o convite na aba dada (sessão nova, como depois de um F5), com o relógio dado (parado por padrão). */
async function abreConvite(mesa, aba, relogio = parado) {
  const pl = createDungeonSessionState({ campaignId: "", syncPeer: null });
  const res = await attachVttPlayerJoin(pl, mesa.gm.inviteHref, { network: deviceNet(mesa.node, mesa.rtc), playerKey: aba, schedule: relogio.schedule, cancel: relogio.cancel });
  assert.equal(res.ok, true);
  return pl;
}

/** Mesa pela rede com o jogador ao vivo e um token dele na cena. `gm` é a sessão do Mestre (a global, se pedida). */
async function mesaAoVivo(gm = createDungeonSessionState({ campaignId: "", syncPeer: null }), relogio = parado) {
  const node = createFakeSignalingNode();
  const rtc = createFakeRtcNetwork();
  const store = createVttStore(createMemoryVttBackend(), { hostKeyVaultFn: () => cofreEmMemoria() });
  Object.assign(gm, { viewerRole: "gm", mesaRede: true, syncPeer: null, vttKeypair: null, campaignId: "", campaignDoc: null });
  const opts = { store, network: deviceNet(node, rtc) };
  await generateTableInvite(gm, opts);
  const mesa = { node, rtc, store, gm, opts, aba: abaDoJogador() };
  mesa.pl = await abreConvite(mesa, mesa.aba, relogio);
  assert.ok(await waitUntil(() => mesa.pl.syncStatus === "ao_vivo", 8000), `o jogador entrou ao vivo (${mesa.pl.syncStatus})`);
  mesa.sceneId = (await store.loadCampaign(gm.campaignId)).activeSceneId;
  const token = { tokenId: "tok-lia", ownerRouteId: mesa.pl.vttKeypair.routeId, layer: "player", x: 1, y: 1 };
  await gm.syncPeer.dispatchOp({ type: "TOKEN_UPSERT", payload: { sceneId: mesa.sceneId, token } });
  assert.ok(await waitUntil(() => mesa.pl.scene?.tokens?.some((t) => t.tokenId === "tok-lia"), 8000), "o token do jogador chegou a ele");
  return mesa;
}

/** Rolagem pública do jogador com o total dado. */
const rola = (pl, total) => dispatchCampaignOp(pl, "ROLL_RECORDED", { speaker: "Lia", rollResult: { formula: "1d20", total, visibility: "public", rolls: [{ sides: 20, value: total, kept: true }] } });
const move = (mesa, pl, x, y) => dispatchCampaignOp(pl, "TOKEN_MOVE", { sceneId: mesa.sceneId, tokenId: "tok-lia", x, y });

/** O que ficou gravado no disco do Mestre: os totais das rolagens e a posição do token do jogador. */
async function discoDoMestre(mesa) {
  const doc = await mesa.store.loadCampaign(mesa.gm.campaignId);
  const tok = doc.scenesById[mesa.sceneId].tokens.find((t) => t.tokenId === "tok-lia");
  return { totais: doc.rolls.map((r) => r.rollResult?.total ?? r.total), pos: [tok.x, tok.y], ops: doc.appliedOpIds };
}

/** O Mestre vai à Praça: a sincronia dele fecha e o jogador fica sabendo. */
async function mestreSai(mesa, sair = () => pauseHostSync(mesa.gm)) {
  assert.equal(sair() ?? true, true, "a aba anfitriã fecha a sincronia");
  assert.equal(mesa.gm.syncPeer, null);
  assert.ok(await waitUntil(() => mesa.pl.syncStatus === "mestre_ausente", 8000), `o jogador sabe que o Mestre saiu (${mesa.pl.syncStatus})`);
}

/** O Mestre volta ao subVersus: a tela religa a mesma sala, e o jogador volta ao vivo com a fila entregue. */
async function mestreVolta(mesa, pl = mesa.pl) {
  await resumeHostAfter(null, mesa.gm, mesa.opts);
  assert.ok(mesa.gm.syncPeer, "o par do Mestre voltou");
  assert.ok(await waitUntil(() => pl.syncStatus === "ao_vivo" && pl.heldOpsCount === 0, 8000), `o jogador volta ao vivo sem nada esperando (${pl.syncStatus}, ${pl.heldOpsCount})`);
}

/** O Mestre recebeu 11, depois 12, e o movimento, cada um uma vez só. */
async function mestreRecebeuNaOrdem(mesa) {
  assert.ok(await waitUntil(async () => (await discoDoMestre(mesa)).totais.length === 2 && (await discoDoMestre(mesa)).pos[0] === 3, 8000), "a fila chegou ao Mestre");
  const disco = await discoDoMestre(mesa);
  assert.deepEqual(disco.totais, [11, 12], "11 antes, 12 guardado: na ordem e uma vez só");
  assert.deepEqual(disco.pos, [3, 2], "o movimento guardado chegou");
  assert.equal(new Set(disco.ops).size, disco.ops.length, "nenhuma op aplicada duas vezes");
}

const fecha = (...states) => states.forEach((s) => { try { leaveCampaignRoom(s); } catch { /* já fechado */ } });

test("o Mestre vai à Praça e volta: o jogador guarda 12 e o movimento, e o Mestre recebe os dois uma vez só, na ordem", async () => {
  const gm = getDungeonSession();
  const mesa = await mesaAoVivo(gm);
  await rola(mesa.pl, 11);
  assert.ok(await waitUntil(async () => (await discoDoMestre(mesa)).totais.length === 1, 8000), "o 11 chegou com o Mestre presente");
  await mestreSai(mesa, () => leaveDungeonArea());
  assert.equal(mesa.pl.campaignNotice, HOST_AWAY_NOTICE);
  await rola(mesa.pl, 12);
  await move(mesa, mesa.pl, 3, 2);
  assert.equal(mesa.pl.heldOpsCount, 2, "as duas ações esperam o Mestre");
  const html = renderPlayerConnection(mesa.pl);
  assert.ok(html.includes(HOST_AWAY_NOTICE) && html.includes("2 ações esperando o Mestre."), html);
  assert.deepEqual((await discoDoMestre(mesa)).totais, [11], "nada chegou ao disco do Mestre fora da mesa");
  await mestreVolta(mesa);
  await mestreRecebeuNaOrdem(mesa);
  assert.ok(!renderPlayerConnection(mesa.pl).includes(HOST_AWAY_NOTICE), "a tela do jogador volta ao vivo");
  fecha(gm, mesa.pl);
});

test("F5 do jogador com a fila cheia: a fila volta da sessão da aba e chega ao Mestre quando ele volta", async () => {
  const mesa = await mesaAoVivo();
  await rola(mesa.pl, 11);
  assert.ok(await waitUntil(async () => (await discoDoMestre(mesa)).totais.length === 1, 8000));
  await mestreSai(mesa);
  await rola(mesa.pl, 12);
  await move(mesa, mesa.pl, 3, 2);
  mesa.pl.syncPeer.close(); // a aba recarrega: a página antiga some sem mais nada
  assert.ok(mesa.aba.storage.getItem(HELD_OPS_KEY), "a fila está na sessão da aba");
  const depois = await abreConvite(mesa, mesa.aba);
  assert.equal(depois.vttKeypair.routeId, mesa.pl.vttKeypair.routeId, "o F5 mantém o jogador");
  assert.equal(depois.heldOpsCount, 2, "as duas ações voltaram com a aba");
  assert.match(renderPlayerConnection(depois), /2 ações esperando o Mestre\./);
  await mestreVolta(mesa, depois);
  await mestreRecebeuNaOrdem(mesa);
  assert.equal(mesa.aba.storage.getItem(HELD_OPS_KEY), null, "entregue, a fila sai da sessão da aba");
  fecha(mesa.gm, depois);
});

/** Troca o envio de uma op da fila: `antes(entry)` roda antes do envio real e pode lançar (envio que falhou). */
function interceptaEnvio(pl, antes) {
  const hold = pl._heldOps;
  const send = hold.send;
  hold.send = async (entry) => { await antes(entry); return send(entry); };
  return hold;
}

test("o envio do movimento falha no meio da entrega: ele fica na fila e a nova tentativa do relógio o entrega, uma vez só", async () => {
  const relogio = relogioFalso();
  const mesa = await mesaAoVivo(undefined, relogio);
  await rola(mesa.pl, 11);
  assert.ok(await waitUntil(async () => (await discoDoMestre(mesa)).totais.length === 1, 8000));
  await mestreSai(mesa);
  await rola(mesa.pl, 12);
  await move(mesa, mesa.pl, 3, 2);
  let liberado = false;
  let falhas = 0;
  interceptaEnvio(mesa.pl, (entry) => { if (entry.type === "TOKEN_MOVE" && !liberado) { falhas += 1; throw new Error("o canal caiu"); } });
  await resumeHostAfter(null, mesa.gm, mesa.opts);
  const preso = async () => mesa.pl.syncStatus === "ao_vivo" && falhas >= 1 && relogio.esperas().length === 1 && (await discoDoMestre(mesa)).totais.length === 2;
  assert.ok(await waitUntil(preso, 8000), `o 12 chegou e o movimento espera a nova tentativa (${mesa.pl.syncStatus}, ${falhas})`);
  await mesa.gm.syncPeer.flush();
  assert.deepEqual((await discoDoMestre(mesa)).pos, [1, 1], "os estados da volta do Mestre não entregaram o movimento: só o relógio entrega");
  assert.equal(mesa.pl.heldOpsCount, 1, "o movimento segue esperando, e a tela conta");
  liberado = true;
  relogio.avanca();
  await mestreRecebeuNaOrdem(mesa);
  assert.ok(await waitUntil(() => mesa.pl.heldOpsCount === 0 && relogio.esperas().length === 0, 8000), "entregue, nada mais agendado");
  fecha(mesa.gm, mesa.pl);
});

test("o Mestre sai de novo no meio da entrega: a op fica na fila e chega na volta; a repetida não vale duas vezes", async () => {
  const mesa = await mesaAoVivo();
  await rola(mesa.pl, 11);
  assert.ok(await waitUntil(async () => (await discoDoMestre(mesa)).totais.length === 1, 8000));
  await mestreSai(mesa);
  await rola(mesa.pl, 12);
  await move(mesa, mesa.pl, 3, 2);
  let saidas = 0;
  interceptaEnvio(mesa.pl, (entry) => { if (entry.type === "TOKEN_MOVE" && saidas === 0) { saidas += 1; pauseHostSync(mesa.gm); } });
  await resumeHostAfter(null, mesa.gm, mesa.opts);
  assert.ok(await waitUntil(() => saidas === 1 && mesa.pl.syncStatus === "mestre_ausente", 8000), `o Mestre saiu no meio da entrega (${mesa.pl.syncStatus})`);
  assert.ok(mesa.pl._heldOps.ops.some((e) => e.type === "TOKEN_MOVE"), "o movimento ficou na fila");
  await mestreVolta(mesa);
  await mestreRecebeuNaOrdem(mesa);
  const [doze] = (await mesa.store.loadCampaign(mesa.gm.campaignId)).rolls.filter((r) => (r.rollResult?.total ?? r.total) === 12);
  await mesa.pl._heldOps.send({ opId: doze.id.replace(/^roll-/, ""), type: "ROLL_RECORDED", payload: { speaker: "Lia", rollResult: { formula: "1d20", total: 12, visibility: "public", rolls: [] } } });
  await mesa.gm.syncPeer.flush();
  assert.deepEqual((await discoDoMestre(mesa)).totais, [11, 12], "a op repetida pelo id não vale de novo");
  fecha(mesa.gm, mesa.pl);
});

test("aba de jogador no mesmo perfil: sair do subVersus e a rota da Mesa não a tiram da sala; a aba anfitriã do próprio convite volta a ser Mestre", async () => {
  const mesa = await mesaAoVivo();
  const { pl, gm } = mesa;
  const par = pl.syncPeer;
  assert.equal(pauseHostSync(pl), false, "a aba de jogador não fecha a sincronia ao sair do subVersus");
  assert.equal(leaveGuestSeatFor(pl, gm.campaignId), false, "a rota da Mesa não ejeta a aba de jogador");
  assert.equal(resumeHostAfter(null, pl, mesa.opts), null, "nem a torna anfitriã");
  assert.equal(pl.syncPeer, par);
  assert.equal(pl.joinMode, "p2p_player");
  await rola(pl, 7);
  assert.ok(await waitUntil(async () => (await discoDoMestre(mesa)).totais.includes(7), 8000), "a rolagem vai pelo par do Mestre");
  const propria = createDungeonSessionState({ campaignId: "", syncPeer: null, vttKeypair: gm.vttKeypair });
  assert.equal((await attachVttPlayerJoin(propria, gm.inviteHref, { network: deviceNet(mesa.node, mesa.rtc), playerKey: abaDoJogador(), ...parado })).ok, true);
  assert.notEqual(propria.vttKeypair.routeId, gm.vttKeypair.routeId, "a chave do Mestre não vira chave de jogador");
  assert.equal(leaveGuestSeatFor(propria, gm.campaignId), true, "a aba anfitriã sai da sala de convidado pela rota da Mesa");
  assert.equal(propria.joinMode, undefined);
  assert.equal(propria.syncPeer, null);
  fecha(gm, pl, propria);
});

test("na mesma origem, o HOST_AWAY chega ao jogador e o HOST_BACK o traz de volta com a fila; o \"Sair rápido\" apaga a fila", async () => {
  const hub = createInMemorySyncHub();
  const network = { createBroadcast: (_room, peerId) => hub.connect(peerId) };
  const store = createVttStore(createMemoryVttBackend());
  const gm = createDungeonSessionState({ viewerRole: "gm", campaignId: "", syncPeer: null });
  await generateTableInvite(gm, { store, network });
  const aba = abaDoJogador();
  const pl = createDungeonSessionState({ campaignId: "", syncPeer: null });
  assert.equal((await attachVttPlayerJoin(pl, gm.inviteHref, { network, playerKey: aba, ...parado })).ok, true);
  assert.ok(await waitUntil(() => pl.syncStatus === "ao_vivo"), `ao vivo (${pl.syncStatus})`);
  assert.equal(pauseHostSync(gm), true);
  assert.equal(pl.syncStatus, "mestre_ausente", "o aviso de saída chega na hora");
  await rola(pl, 5);
  assert.equal(pl.heldOpsCount, 1);
  await resumeHostAfter(null, gm, { store, network });
  assert.ok(await waitUntil(async () => pl.heldOpsCount === 0 && (await store.loadCampaign(gm.campaignId)).rolls.length === 1), "a rolagem guardada chegou");
  await rola(pl, 6);
  pauseHostSync(gm);
  await rola(pl, 7);
  assert.ok(aba.storage.getItem(HELD_OPS_KEY));
  await forgetTabPlayerKey({ storage: aba.storage, keyStore: aba.keyStore });
  assert.equal(aba.storage.getItem(HELD_OPS_KEY), null, "o Sair rápido leva a fila junto com o id da aba");
  fecha(gm, pl);
});

/**
 * Mesa na mesma origem com o Mestre na primeira ligação do hub. `mesa.mudo = true` simula a aba do Mestre que morreu sem
 * `pagehide`: nada sai dela nem chega a ela, e nenhum `HOST_AWAY` avisa o jogador.
 */
async function mesaMesmaOrigem(relogio = parado) {
  const hub = createInMemorySyncHub();
  const mesa = { mudo: false, gmId: null, store: createVttStore(createMemoryVttBackend()), aba: abaDoJogador() };
  const calado = (isGm) => isGm && mesa.mudo;
  const network = { createBroadcast: (_room, peerId) => {
    const t = hub.connect(peerId);
    const isGm = (mesa.gmId ??= peerId) === peerId;
    return { ...t, send: (to, msg) => (calado(isGm) ? undefined : t.send(to, msg)), onMessage: (fn) => t.onMessage((m) => { if (!calado(isGm)) fn(m); }) };
  } };
  mesa.opts = { store: mesa.store, network };
  mesa.gm = createDungeonSessionState({ viewerRole: "gm", campaignId: "", syncPeer: null });
  await generateTableInvite(mesa.gm, mesa.opts);
  mesa.pl = createDungeonSessionState({ campaignId: "", syncPeer: null });
  assert.equal((await attachVttPlayerJoin(mesa.pl, mesa.gm.inviteHref, { network, playerKey: mesa.aba, schedule: relogio.schedule, cancel: relogio.cancel })).ok, true);
  assert.ok(await waitUntil(() => mesa.pl.syncStatus === "ao_vivo"), `ao vivo (${mesa.pl.syncStatus})`);
  return mesa;
}

const totaisNoDisco = async (mesa) => (await mesa.store.loadCampaign(mesa.gm.campaignId)).rolls.map((r) => r.rollResult?.total ?? r.total);

test("a aba do Mestre morre sem avisar a saída: o 12 que o jogador \"entregou\" volta à fila e chega quando o Mestre volta", async () => {
  const mesa = await mesaMesmaOrigem();
  await rola(mesa.pl, 11);
  assert.ok(await waitUntil(async () => (await totaisNoDisco(mesa)).length === 1));
  mesa.mudo = true;
  pauseHostSync(mesa.gm);
  await rola(mesa.pl, 12);
  assert.equal(mesa.pl.syncStatus, "ao_vivo", "sem HOST_AWAY o jogador não sabe que o Mestre saiu");
  mesa.mudo = false;
  await resumeHostAfter(null, mesa.gm, mesa.opts);
  assert.ok(await waitUntil(async () => (await totaisNoDisco(mesa)).length === 2), "o 12 chegou na volta");
  assert.deepEqual(await totaisNoDisco(mesa), [11, 12], "na ordem e uma vez só");
  assert.ok(await waitUntil(() => mesa.pl.syncStatus === "ao_vivo" && mesa.pl.heldOpsCount === 0 && !mesa.aba.storage.getItem(HELD_OPS_KEY)), "a fila esvaziou");
  fecha(mesa.gm, mesa.pl);
});

/** Liga `addEventListener` ao `globalThis` (a janela no navegador) enquanto `fn` roda; devolve o alvo dos eventos. */
async function comJanela(fn) {
  const alvo = new EventTarget();
  const antes = { add: globalThis.addEventListener, remove: globalThis.removeEventListener };
  Object.assign(globalThis, { addEventListener: alvo.addEventListener.bind(alvo), removeEventListener: alvo.removeEventListener.bind(alvo) });
  try {
    await fn(alvo);
  } finally {
    Object.assign(globalThis, { addEventListener: antes.add, removeEventListener: antes.remove });
  }
}

const evento = (tipo, persisted) => Object.assign(new Event(tipo), { persisted });

test("a aba do Mestre vai ao cache de voltar e volta: o HOST_BACK do pageshow traz o jogador ao vivo com a fila entregue", async () => {
  await comJanela(async (janela) => {
    const mesa = await mesaMesmaOrigem();
    janela.dispatchEvent(evento("pagehide", true));
    assert.equal(mesa.pl.syncStatus, "mestre_ausente", "o jogador lê a saída");
    await rola(mesa.pl, 9);
    assert.equal(mesa.pl.heldOpsCount, 1);
    janela.dispatchEvent(evento("pageshow", false));
    assert.equal(mesa.pl.syncStatus, "mestre_ausente", "pageshow comum não é volta do cache");
    janela.dispatchEvent(evento("pageshow", true));
    assert.ok(await waitUntil(async () => mesa.pl.syncStatus === "ao_vivo" && mesa.pl.heldOpsCount === 0 && (await totaisNoDisco(mesa)).length === 1), `de volta ao vivo (${mesa.pl.syncStatus})`);
    assert.deepEqual(await totaisNoDisco(mesa), [9]);
    fecha(mesa.gm, mesa.pl);
  });
});

test("a aba do Mestre morre calada e o jogador rola 60 vezes: nenhuma se perde, a tela conta as 60 e todas chegam na volta", async () => {
  const mesa = await mesaMesmaOrigem();
  mesa.mudo = true;
  pauseHostSync(mesa.gm);
  const totais = Array.from({ length: 60 }, (_, i) => i + 1);
  for (const t of totais) await rola(mesa.pl, t);
  assert.equal(mesa.pl.syncStatus, "ao_vivo", "sem HOST_AWAY o jogador não sabe que o Mestre saiu");
  assert.equal(mesa.pl.heldOpsCount, 60, "as 60 entregues sem confirmação contam como esperando");
  assert.equal(JSON.parse(mesa.aba.storage.getItem(HELD_OPS_KEY))[mesa.gm.campaignId].ops.length, 60, "as 60 estão na sessão da aba");
  assert.match(renderPlayerConnection(mesa.pl), /60 ações esperando o Mestre\./);
  mesa.mudo = false;
  await resumeHostAfter(null, mesa.gm, mesa.opts);
  assert.ok(await waitUntil(async () => (await totaisNoDisco(mesa)).length === 60, 8000), "as 60 chegaram na volta");
  assert.deepEqual(await totaisNoDisco(mesa), totais, "na ordem e uma vez só, de 1 a 60");
  assert.ok(await waitUntil(() => mesa.pl.heldOpsCount === 0 && !mesa.aba.storage.getItem(HELD_OPS_KEY)), "a fila esvaziou");
  fecha(mesa.gm, mesa.pl);
});

test("com o Mestre ao vivo, o envio que falha tenta de novo sozinho com espera crescente; a saída do Mestre e da sala cancelam", async () => {
  const relogio = relogioFalso();
  const mesa = await mesaMesmaOrigem(relogio);
  assert.deepEqual(relogio.esperas(), [], "ao vivo, nada agendado");
  let falhas = 2;
  interceptaEnvio(mesa.pl, () => { if (falhas > 0) { falhas -= 1; throw new Error("envio recusado"); } });
  await rola(mesa.pl, 4);
  assert.equal(mesa.pl.syncStatus, "ao_vivo");
  assert.equal(mesa.pl.heldOpsCount, 1, "a op ficou na fila");
  assert.deepEqual(relogio.esperas(), [500], "primeira nova tentativa agendada");
  relogio.avanca();
  assert.ok(await waitUntil(() => relogio.esperas().length === 1), "a segunda falha agenda outra");
  assert.deepEqual(relogio.esperas(), [1000], "a espera dobra");
  assert.deepEqual(await totaisNoDisco(mesa), []);
  relogio.avanca();
  assert.ok(await waitUntil(async () => mesa.pl.heldOpsCount === 0 && (await totaisNoDisco(mesa)).length === 1), "a terceira tentativa entrega");
  assert.deepEqual(relogio.esperas(), []);
  falhas = 1;
  await rola(mesa.pl, 5);
  assert.deepEqual(relogio.esperas(), [500], "a espera volta ao começo depois de uma entrega");
  pauseHostSync(mesa.gm);
  assert.equal(mesa.pl.syncStatus, "mestre_ausente");
  assert.deepEqual(relogio.esperas(), [], "o Mestre saiu: a nova tentativa é cancelada");
  await resumeHostAfter(null, mesa.gm, mesa.opts);
  assert.ok(await waitUntil(async () => mesa.pl.heldOpsCount === 0 && (await totaisNoDisco(mesa)).length === 2), "a volta entrega o 5");
  falhas = 1;
  await rola(mesa.pl, 6);
  assert.deepEqual(relogio.esperas(), [500]);
  leaveCampaignRoom(mesa.pl);
  assert.deepEqual(relogio.esperas(), [], "fechar a sala cancela a nova tentativa");
  fecha(mesa.gm, mesa.pl);
});

test("com o Mestre ao vivo, a rolagem cega (que não volta ao autor) não fica esperando: depois de uma pública, a contagem é 0", async () => {
  const mesa = await mesaAoVivo();
  const cega = (total) => dispatchCampaignOp(mesa.pl, "ROLL_RECORDED", { speaker: "Lia", rollResult: { formula: "1d20", total, visibility: "blind", rolls: [{ sides: 20, value: total, kept: true }] } });
  await cega(7);
  await cega(8);
  assert.ok(await waitUntil(async () => (await discoDoMestre(mesa)).totais.length === 2, 8000), "as duas cegas chegaram ao Mestre");
  await rola(mesa.pl, 9);
  assert.ok(await waitUntil(async () => (await discoDoMestre(mesa)).totais.length === 3, 8000), "a pública chegou ao Mestre");
  assert.ok(await waitUntil(() => mesa.pl.heldOpsCount === 0, 8000), `nada esperando o Mestre (${mesa.pl.heldOpsCount})`);
  assert.doesNotMatch(renderPlayerConnection(mesa.pl), /esperando o Mestre/);
  assert.deepEqual((await discoDoMestre(mesa)).totais, [7, 8, 9], "cada uma uma vez só, na ordem");
  fecha(mesa.gm, mesa.pl);
});
