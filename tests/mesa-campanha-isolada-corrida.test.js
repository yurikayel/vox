/**
 * @file Corridas entre a troca de campanha e o que ainda está em andamento na anterior: a retomada do anfitrião (com a
 * trava ainda pendente, ou o transporte já escolhido) e a op que ainda não terminou. Nada disso pode gravar na sessão
 * de B a chave, a sala, a trava ou o documento de A.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { generateTableInvite } from "../client/js/dungeon/dungeon-scene-actions.js";
import { hydrateStateFromCampaign, openSavedCampaign, recordFormulaRoll } from "../client/js/dungeon/dungeon-persistence.js";
import { resumeHostSession } from "../client/js/dungeon/vtt-host-wire.js";
import { leaveRoomUnlessSame } from "../client/js/dungeon/dungeon-sync-bridge.js";
import { assertAIntacta, duasCampanhasComAHospedada, espiarClose, travaLivre, travasDoPerfil } from "./helpers/mesa-duas-campanhas.js";

/**
 * Mesa com A aberta, sem par e com a sessão do anfitrião gravada: o estado de quem acabou de voltar para A.
 * @param {object} [extra] Opções da mesa (`locks`, `network`).
 * @returns {Promise<object>} Peças da mesa.
 */
async function aProntaParaRetomar(extra) {
  const mesa = await duasCampanhasComAHospedada(extra);
  await openSavedCampaign(mesa.state, mesa.b, mesa.store);
  await openSavedCampaign(mesa.state, mesa.a, mesa.store);
  mesa.aAntes = await mesa.store.loadCampaign(mesa.a);
  return mesa;
}

/** Depois da corrida, a sessão é só de B: sem chave, sala, par nem trava de A, e a rolagem cai em B. */
async function assertSessaoSoDeB(mesa) {
  const { state, store, b } = mesa;
  assert.equal(state.campaignId, b);
  assert.equal(state.syncPeer, null, "nenhum par de A ligado na sessão de B");
  assert.equal(state.vttKeypair, null, "a chave do Mestre de A não foi gravada na sessão de B");
  assert.equal(state.roomKey, "", "a sala de A não foi gravada na sessão de B");
  assert.equal(state._hostLockRelease ?? null, null, "a trava de A não ficou presa na sessão de B");
  assert.ok(await travaLivre(mesa.opts.locks, mesa.a), "a trava de A está livre");
  await recordFormulaRoll(state, "1d20", { store });
  assert.equal(state.campaignId, b, "a rolagem não leva a tela de volta para A");
  assert.equal((await store.loadCampaign(b)).rolls.length, 1, "a rolagem ficou em B");
  await assertAIntacta(mesa);
}

test("retomada de A em andamento × troca para B: a retomada desiste sem gravar nada de A", async () => {
  const mesa = await aProntaParaRetomar();
  const retomada = resumeHostSession(mesa.state, mesa.opts);
  await openSavedCampaign(mesa.state, mesa.b, mesa.store);
  assert.equal(await retomada, "none");
  await assertSessaoSoDeB(mesa);
});

test("trava de A concedida depois da troca é solta na hora e B pega a própria trava", async () => {
  let mesa;
  let trocar = false;
  const locks = travasDoPerfil(async (name) => {
    if (!trocar || !name.endsWith(mesa.a)) return;
    trocar = false;
    await openSavedCampaign(mesa.state, mesa.b, mesa.store); // a troca acontece com o pedido da trava de A pendente
  });
  mesa = await aProntaParaRetomar({ locks, hostLockWaitMs: 2000 });
  trocar = true;
  assert.equal(await resumeHostSession(mesa.state, mesa.opts), "none");
  assert.equal(mesa.state.hostElsewhere, false, "a desistência não vira aviso de outra aba anfitriã");
  await assertSessaoSoDeB(mesa);
  await generateTableInvite(mesa.state, mesa.opts);
  assert.equal(await travaLivre(locks, mesa.b), false, "B hospeda segurando a trava vox-vtt-host-B");
  mesa.state.syncPeer.close();
});

test("transporte de A escolhido depois da troca é fechado e não vira par na sessão de B", async () => {
  const mesa = await aProntaParaRetomar();
  const { state, b } = mesa;
  const bDoc = await mesa.store.loadCampaign(b);
  const fechou = { vezes: 0 };
  mesa.opts.network = {
    createBroadcast: (_r, id) => {
      hydrateStateFromCampaign(leaveRoomUnlessSame(state, b), bDoc); // a troca termina enquanto o transporte de A nasce
      return Object.assign(mesa.hub.connect(id), { close: () => { fechou.vezes += 1; } });
    },
  };
  assert.equal(await resumeHostSession(state, mesa.opts), "none");
  assert.equal(fechou.vezes, 1, "o transporte escolhido para A foi fechado");
  await assertSessaoSoDeB(mesa);
});

test("rolagem em A ainda gravando durante a troca não traz a tela de volta para A", async () => {
  const mesa = await aProntaParaRetomar();
  const { state, store, a, b } = mesa;
  const appendOp = store.appendOp.bind(store);
  store.appendOp = async (id, op) => {
    store.appendOp = appendOp;
    await openSavedCampaign(state, b, store); // a troca acontece com a op de A em andamento
    return appendOp(id, op);
  };
  await recordFormulaRoll(state, "1d20", { store });
  assert.equal(state.campaignId, b, "a op de A, ao terminar, não re-hidrata A na sessão");
  assert.equal((await store.loadCampaign(a)).rolls.length, mesa.aAntes.rolls.length + 1, "a rolagem pedida em A ficou em A");
  await recordFormulaRoll(state, "1d20", { store });
  assert.equal((await store.loadCampaign(b)).rolls.length, 1, "a rolagem seguinte, com B na tela, ficou em B");
});

test("op pelo par de A ainda em andamento durante a troca não re-hidrata A", async () => {
  const mesa = await duasCampanhasComAHospedada();
  const { state, store, b } = mesa;
  const par = state.syncPeer;
  espiarClose(par);
  const dispatchOp = par.dispatchOp;
  par.dispatchOp = async (op) => {
    const res = await dispatchOp(op);
    await openSavedCampaign(state, b, store); // a troca acontece antes de a op de A voltar para a tela
    return res;
  };
  await recordFormulaRoll(state, "1d20", { store });
  assert.equal(state.campaignId, b, "a resposta do par de A não re-hidrata A");
  assert.equal(state.rolls.length, 0, "a tela de B não mostra a rolagem de A");
});

test("voltar para A durante a retomada antiga: a antiga desiste e só a nova liga o par", async () => {
  const mesa = await aProntaParaRetomar();
  const { state, store, a, b } = mesa;
  const antiga = resumeHostSession(state, mesa.opts);
  await openSavedCampaign(state, b, store);
  await openSavedCampaign(state, a, store); // mesma campanha, outra visita
  assert.equal(await antiga, "none", "a retomada da visita anterior não vale para a visita nova");
  assert.equal(state.syncPeer, null);
  assert.equal(await resumeHostSession(state, mesa.opts), "resumed");
  assert.ok(state.syncPeer, "a retomada da visita nova liga o par de A");
  state.syncPeer.close();
});

test("trava de outra mesa presa na sessão não serve de atalho: B pega a trava vox-vtt-host-B", async () => {
  const mesa = await duasCampanhasComAHospedada();
  const { state, store, b } = mesa;
  await openSavedCampaign(state, b, store);
  let soltou = 0;
  Object.assign(state, { _hostLockRelease: () => { soltou += 1; }, _hostLockTable: "outra-mesa" });
  await generateTableInvite(state, mesa.opts);
  assert.equal(await travaLivre(mesa.opts.locks, b), false, "B hospeda segurando a própria trava");
  assert.equal(state._hostLockTable, b);
  state.syncPeer.close();
  assert.equal(soltou, 0, "fechar o par de B solta a trava de B, não a de outra mesa");
});

test("troca durante a leitura da sessão gravada: o aviso de chave de A não aparece na tela de B", async () => {
  const mesa = await aProntaParaRetomar();
  const { state, store, b } = mesa;
  store.loadHostSession = async () => {
    await openSavedCampaign(state, b, store);
    return null; // a sessão de A sumiu do aparelho: A mostraria o aviso de chave ausente
  };
  assert.equal(await resumeHostSession(state, mesa.opts), "none");
  assert.equal(state.campaignId, b);
  assert.equal(state.noticeError, false, "nenhum aviso de chave de A na tela de B");
  assert.match(state.campaignNotice, /Campanha B/);
});

test("fechar de novo o par antigo de A não solta a trava que B segura", async () => {
  const mesa = await duasCampanhasComAHospedada();
  const { state, store, b } = mesa;
  const parA = state.syncPeer;
  await openSavedCampaign(state, b, store);
  await generateTableInvite(state, mesa.opts);
  parA.close();
  assert.equal(state._hostLockTable, b, "a sessão segue sabendo que segura a trava de B");
  assert.equal(await travaLivre(mesa.opts.locks, b), false, "a trava de B segue presa");
  state.syncPeer.close();
  assert.ok(await travaLivre(mesa.opts.locks, b), "fechar o par de B solta a trava de B");
});

test("op pelo par de A gravando no disco durante a troca não re-hidrata A pelo par", async () => {
  const mesa = await duasCampanhasComAHospedada();
  const { state, store, a, b } = mesa;
  const appendOp = store.appendOp.bind(store);
  store.appendOp = async (id, op) => {
    store.appendOp = appendOp;
    await openSavedCampaign(state, b, store); // a troca acontece com a op de A a caminho do disco
    return appendOp(id, op);
  };
  await recordFormulaRoll(state, "1d20", { store }).catch(() => {});
  assert.equal(state.campaignId, b, "o par de A, ao gravar, não leva a tela de volta para A");
  assert.equal(state.rolls.length, 0);
  assert.ok((await store.loadCampaign(a)).rolls.length <= mesa.aAntes.rolls.length + 1);
});

test("porta fechada para a faixa 13+ durante a troca: grava em A sem levar a tela de volta para A", async () => {
  const mesa = await aProntaParaRetomar();
  const { state, store, a, b } = mesa;
  const appendOp = store.appendOp.bind(store);
  store.appendOp = async (id, op) => {
    store.appendOp = appendOp;
    await openSavedCampaign(state, b, store); // a troca acontece com a porta de A sendo fechada
    return appendOp(id, op);
  };
  assert.equal(await resumeHostSession(state, { ...mesa.opts, minorsBand: true }), "none");
  assert.equal((await store.loadCampaign(a)).safety?.admission, "manual", "a porta de A ficou fechada");
  assert.equal(state.campaignId, b, "a tela segue em B");
  assert.equal(state.syncPeer, null, "nenhum par de A na sessão de B");
});
