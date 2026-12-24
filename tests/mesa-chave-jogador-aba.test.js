/**
 * @file M1, identidade do jogador por aba: o par de chaves do jogador sobrevive ao recarregamento da aba (mesmo
 * `routeId`: o admitido não volta à fila e o expulso segue expulso) e muda em aba nova (cai na fila do Mestre). A chave
 * privada fica como `CryptoKey` não extraível no armazém; o `sessionStorage` guarda só um id. "Sair rápido" e a troca
 * de conta esquecem a identidade da aba, e o apagar-conta leva o id e o banco.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import * as guardian from "../client/js/app/screens-guardian-link.js";
import * as durability from "../client/js/app/storage-durability-flow.js";
import { resetSessionForAccountChange } from "../client/js/dungeon/dungeon-restore.js";
import * as safetyActions from "../client/js/dungeon/dungeon-safety-actions.js";
import { generateTableInvite } from "../client/js/dungeon/dungeon-scene-actions.js";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { dispatchCampaignOp } from "../client/js/dungeon/dungeon-sync-bridge.js";
import { attachVttPlayerJoin } from "../client/js/dungeon/dungeon-vtt-join.js";
import { createMemoryVttBackend, createVttStore, setVttAccountResolver } from "../client/js/dungeon/vtt-store.js";
import * as codec from "../client/js/dungeon/vtt-sync-codec.js";
import { createInMemorySyncHub } from "../client/js/dungeon/vtt-sync.js";
import { DEVICE_DATABASES, isPersonalStorageKey } from "../client/js/identity/local-wipe.js";
import { waitUntil } from "./helpers/wait-until.js";

const TAB_KEY = "vox-vtt-tab";
const FORGET_KEY = "vox-vtt-tab-forget";

/** `sessionStorage` de uma aba (mesma classe do `localStorage` de teste). */
const novaAba = () => new globalThis.localStorage.constructor();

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

/** Mesa com convite gerado, sobre um hub em memória; o armazém de pares é o do perfil (comum a todas as abas). */
async function mesaComConvite() {
  const hub = createInMemorySyncHub();
  const network = { createBroadcast: (_room, peerId) => hub.connect(peerId) };
  const store = createVttStore(createMemoryVttBackend());
  const gm = createDungeonSessionState({ viewerRole: "gm", campaignId: "", syncPeer: null });
  const href = await generateTableInvite(gm, { store, network });
  return { store, network, gm, href, id: gm.campaignId, keyStore: novoArmazem() };
}

/** Abre o convite numa aba: sessão nova (como depois de um F5), com o `sessionStorage` da aba dada. */
async function abreConvite(mesa, aba) {
  const state = createDungeonSessionState({ campaignId: "", syncPeer: null });
  const res = await attachVttPlayerJoin(state, mesa.href, { network: mesa.network, playerKey: { storage: aba, keyStore: mesa.keyStore } });
  assert.equal(res.ok, true);
  return state;
}

const naMesa = (jogador, mesa) => waitUntil(() => jogador.campaignDoc?.id === mesa.id, 1500);
const expulsa = (mesa, routeId) => dispatchCampaignOp(mesa.gm, "SAFETY_EXPEL", { routeId }, { store: mesa.store });
const naFila = (mesa) => (mesa.gm.tablePendingPeers || []).map((p) => p.routeId);

test("jogador admitido recarrega a aba: mesmo routeId, recebe a mesa sem passar pela fila", async () => {
  const mesa = await mesaComConvite();
  const aba = novaAba();
  const antes = await abreConvite(mesa, aba);
  assert.ok(await naMesa(antes, mesa), "entrada inicial");
  await expulsa(mesa, "vx_outra_pessoa");
  antes.syncPeer.close();
  const depois = await abreConvite(mesa, aba);
  assert.equal(depois.vttKeypair.routeId, antes.vttKeypair.routeId, "recarregar a aba não troca a identidade");
  assert.ok(await naMesa(depois, mesa), "o admitido volta a receber a mesa");
  assert.deepEqual(naFila(mesa), []);
});

test("expulso recarrega na mesma aba: mesmo routeId, segue recusado e sem a mesa", async () => {
  const mesa = await mesaComConvite();
  const aba = novaAba();
  const antes = await abreConvite(mesa, aba);
  assert.ok(await naMesa(antes, mesa));
  await expulsa(mesa, antes.vttKeypair.routeId);
  antes.syncPeer.close();
  const depois = await abreConvite(mesa, aba);
  assert.equal(depois.vttKeypair.routeId, antes.vttKeypair.routeId, "o F5 não dá identidade nova ao expulso");
  assert.ok(await waitUntil(() => depois.tableAccess === "refused", 1500), "recebe a recusa final");
  assert.equal(depois.campaignDoc, null, "sem o estado da mesa");
  assert.deepEqual(naFila(mesa), [], "o expulso não entra na fila");
});

test("expulso abre o convite em aba nova: routeId novo, fica esperando sem a mesa até o Mestre deixar entrar", async () => {
  const mesa = await mesaComConvite();
  const expulso = await abreConvite(mesa, novaAba());
  assert.ok(await naMesa(expulso, mesa));
  await expulsa(mesa, expulso.vttKeypair.routeId);
  const volta = await abreConvite(mesa, novaAba());
  assert.notEqual(volta.vttKeypair.routeId, expulso.vttKeypair.routeId);
  assert.ok(await waitUntil(() => volta.tableAccess === "waiting", 1500), "o jogador vê que está esperando o Mestre");
  assert.equal(volta.campaignDoc, null, "quem espera não recebe o estado da mesa");
  assert.deepEqual(naFila(mesa), [volta.vttKeypair.routeId], "o pedido aparece para o Mestre");
  assert.equal(await safetyActions.safetyDoor?.(mesa.gm, volta.vttKeypair.routeId, "admit"), true);
  assert.ok(await naMesa(volta, mesa), "admitido pelo Mestre, recebe a mesa");
  assert.equal(volta.tableAccess, "ok");
});

test("a chave privada do jogador fica não extraível no armazém e o sessionStorage guarda só um id e o convite, nunca JWK", async () => {
  const mesa = await mesaComConvite();
  const aba = novaAba();
  const jogador = await abreConvite(mesa, aba);
  const [guardado] = [...mesa.keyStore.rows.values()];
  assert.ok(guardado, "o par da aba foi guardado");
  assert.equal(guardado.privateKey.extractable, false);
  assert.equal(jogador.vttKeypair.privateKey.extractable, false, "o par em uso também não é extraível");
  await assert.rejects(crypto.subtle.exportKey("jwk", guardado.privateKey));
  const chaves = [...aba.store.keys()].sort();
  assert.deepEqual(chaves, [codec.PLAYER_TAB_KEY, codec.GUEST_INVITE_KEY].sort(), "no sessionStorage, só o id da aba e o convite pelo qual ela entrou");
  assert.deepEqual(JSON.parse(aba.getItem(codec.GUEST_INVITE_KEY)), { href: mesa.href, panel: "", account: "" }, "o convite guardado é o próprio link e a conta que entrou, sem chave privada");
  assert.equal(guardado.id, `${aba.getItem(TAB_KEY)}|${mesa.id}`, "o id da aba aponta para o par");
  assert.match(aba.getItem(TAB_KEY), /^[A-Za-z0-9_-]{22}$/, "o valor é só um identificador aleatório");
});

test("troca de conta na mesma aba: a conta nova não herda o routeId de jogador e o par antigo é apagado", async () => {
  const mesa = await mesaComConvite();
  const aba = novaAba();
  setVttAccountResolver(() => "vx_conta_a");
  try {
    const comA = await abreConvite(mesa, aba);
    setVttAccountResolver(() => "vx_conta_b");
    const comB = await abreConvite(mesa, aba);
    assert.notEqual(comB.vttKeypair.routeId, comA.vttKeypair.routeId);
    assert.deepEqual([...mesa.keyStore.rows.values()].map((r) => r.account), ["vx_conta_b"], "só o par da conta ativa fica guardado");
  } finally {
    setVttAccountResolver(() => "");
  }
});

test("a limpeza da sessão por troca de conta tira o id de jogador da aba", () => {
  const aba = novaAba();
  aba.setItem(TAB_KEY, "id-da-aba");
  const anterior = globalThis.sessionStorage;
  globalThis.sessionStorage = aba;
  try {
    resetSessionForAccountChange(createDungeonSessionState({ campaignId: "", syncPeer: null }));
    assert.equal(aba.getItem(TAB_KEY), null);
  } finally {
    globalThis.sessionStorage = anterior;
  }
});

test("Sair rápido esquece a identidade de jogador da aba antes de trocar a página", () => {
  const aba = novaAba();
  aba.setItem(TAB_KEY, "id-da-aba");
  const idas = [];
  guardian.quickExit?.({ storage: aba, go: (url) => idas.push({ url, idNaHora: aba.getItem(TAB_KEY) }) });
  assert.deepEqual(idas, [{ url: guardian.QUICK_EXIT_URL, idNaHora: null }], "o id já tinha saído quando a página foi trocada");
});

test("par de aba sem uso há mais que o prazo é apagado na próxima entrada em mesa", async () => {
  const mesa = await mesaComConvite();
  mesa.keyStore.rows.set("aba-fechada|mesa-antiga", { id: "aba-fechada|mesa-antiga", usedAt: Date.now() - 31 * 24 * 3600 * 1000 });
  mesa.keyStore.rows.set("aba-viva|mesa-antiga", { id: "aba-viva|mesa-antiga", usedAt: Date.now() - 3600 * 1000 });
  await abreConvite(mesa, novaAba());
  assert.equal(mesa.keyStore.rows.has("aba-fechada|mesa-antiga"), false);
  assert.equal(mesa.keyStore.rows.has("aba-viva|mesa-antiga"), true);
});

test("apagar a conta leva o id da aba (prefixo vox) e o banco dos pares de jogador", () => {
  assert.equal(codec.PLAYER_TAB_KEY, TAB_KEY);
  assert.equal(guardian.MESA_TAB_KEY, TAB_KEY, "a tela de ajuda usa a mesma chave que a mesa");
  assert.equal(isPersonalStorageKey(TAB_KEY), true);
  assert.equal(codec.PLAYER_KEY_DB_NAME, "vox-vtt-player-keys");
  assert.ok(DEVICE_DATABASES.includes("vox-vtt-player-keys"));
});

test("Sair rápido anota a aba esquecida no aparelho, sem esperar o banco, antes de trocar a página", () => {
  const [aba, aparelho] = [novaAba(), novaAba()];
  aba.setItem(TAB_KEY, "aba-da-mesa");
  aparelho.setItem(FORGET_KEY, JSON.stringify(["aba-anterior"]));
  const naHora = [];
  guardian.quickExit?.({ storage: aba, local: aparelho, go: () => naHora.push(aparelho.getItem(FORGET_KEY)) });
  assert.deepEqual(naHora.map((v) => JSON.parse(v)), [["aba-anterior", "aba-da-mesa"]], "a lista já estava gravada quando a página foi trocada");
});

test("faxina: o par órfão da aba esquecida é apagado, o das outras abas fica, e a lista é limpa", async () => {
  const [armazem, aparelho] = [novoArmazem(), novaAba()];
  for (const id of ["aba-da-mesa|mesa-1", "aba-da-mesa|mesa-2", "aba-viva|mesa-1"]) armazem.rows.set(id, { id, usedAt: Date.now() });
  aparelho.setItem(FORGET_KEY, JSON.stringify(["aba-da-mesa"]));
  assert.equal(await codec.sweepForgottenTabKeys?.({ local: aparelho, keyStore: armazem }), 1);
  assert.deepEqual([...armazem.rows.keys()], ["aba-viva|mesa-1"]);
  assert.equal(aparelho.getItem(FORGET_KEY), null);
});

test("faxina: se o armazém falha, a lista de abas esquecidas fica para a próxima abertura", async () => {
  const aparelho = novaAba();
  aparelho.setItem(FORGET_KEY, JSON.stringify(["aba-da-mesa"]));
  const quebrado = { deleteWhere: async () => { throw new Error("banco bloqueado"); } };
  assert.equal(await codec.sweepForgottenTabKeys?.({ local: aparelho, keyStore: quebrado }), 0);
  assert.equal(aparelho.getItem(FORGET_KEY), JSON.stringify(["aba-da-mesa"]));
});

test("abertura do app: com aba esquecida, a faxina roda; sem nada a esquecer, o módulo da mesa nem é carregado", async () => {
  const aparelho = novaAba();
  const cargas = [];
  const load = async () => { cargas.push("codec"); return { sweepForgottenTabKeys: async ({ local }) => { local.removeItem(FORGET_KEY); return 1; } }; };
  assert.equal(await durability.sweepForgottenMesaTabs?.({ local: aparelho, load }), 0);
  assert.deepEqual(cargas, [], "sem lista, nada é carregado no boot");
  aparelho.setItem(FORGET_KEY, JSON.stringify(["aba-da-mesa"]));
  assert.equal(await durability.sweepForgottenMesaTabs?.({ local: aparelho, load }), 1);
  assert.equal(aparelho.getItem(FORGET_KEY), null);
});

test("entrar em mesa também faz a faxina das abas esquecidas", async () => {
  const mesa = await mesaComConvite();
  mesa.keyStore.rows.set("aba-da-mesa|mesa-antiga", { id: "aba-da-mesa|mesa-antiga", usedAt: Date.now() });
  localStorage.setItem(FORGET_KEY, JSON.stringify(["aba-da-mesa"]));
  try {
    await abreConvite(mesa, novaAba());
    assert.equal(mesa.keyStore.rows.has("aba-da-mesa|mesa-antiga"), false);
  } finally {
    localStorage.removeItem(FORGET_KEY);
  }
});

test("as chaves da lista de abas esquecidas batem entre a tela de ajuda, o boot e a mesa, e saem no apagar-conta", () => {
  assert.equal(codec.PLAYER_TAB_FORGET_KEY, FORGET_KEY);
  assert.equal(guardian.MESA_TAB_FORGET_KEY, FORGET_KEY);
  assert.equal(isPersonalStorageKey(FORGET_KEY), true);
});

const SEEN_KEY = "vox-vtt-keys-seen";
const DIA = 24 * 3600 * 1000;

test("prazo de 30 dias: abrir o app sem entrar em mesa apaga o par sem uso e carrega a faxina só quando há prazo vencido", async () => {
  const [armazem, aparelho] = [novoArmazem(), novaAba()];
  const agora = Date.now();
  armazem.rows.set("aba-velha|mesa-1", { id: "aba-velha|mesa-1", usedAt: agora - 31 * DIA });
  armazem.rows.set("aba-nova|mesa-1", { id: "aba-nova|mesa-1", usedAt: agora - DIA });
  const cargas = [];
  const load = async () => { cargas.push("codec"); return { sweepForgottenTabKeys: ({ local }) => codec.sweepForgottenTabKeys({ local, keyStore: armazem }) }; };
  aparelho.setItem(SEEN_KEY, String(agora - DIA));
  await durability.sweepForgottenMesaTabs({ local: aparelho, load });
  assert.deepEqual(cargas, [], "par usado ontem: nada é carregado no boot");
  aparelho.setItem(SEEN_KEY, String(agora - 31 * DIA));
  await durability.sweepForgottenMesaTabs({ local: aparelho, load });
  assert.deepEqual(cargas, ["codec"]);
  assert.deepEqual([...armazem.rows.keys()], ["aba-nova|mesa-1"], "só o par vencido saiu");
  assert.equal(aparelho.getItem(SEEN_KEY), null, "a anotação vencida é limpa");
});

test("usar o par anota a hora do último uso no aparelho", async () => {
  const [aba, aparelho, armazem] = [novaAba(), novaAba(), novoArmazem()];
  const agora = Date.now();
  await codec.tabPlayerKeypair({ tableId: "mesa-1", storage: aba, keyStore: armazem, local: aparelho, now: agora });
  assert.equal(aparelho.getItem(SEEN_KEY), String(agora));
  await codec.tabPlayerKeypair({ tableId: "mesa-1", storage: aba, keyStore: armazem, local: aparelho, now: agora + 5 });
  assert.equal(aparelho.getItem(SEEN_KEY), String(agora + 5), "recarregar a aba também renova");
});
