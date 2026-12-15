/**
 * @file Corridas entre a troca de campanha e o convite ou a exclusão ainda em andamento: gerar o convite de B com a
 * troca para A (já hospedada) no meio não regrava a chave nem a sessão do anfitrião de A, e excluir a campanha aberta
 * com outra aberta e retomada no meio não puxa a tela para uma terceira com o par da outra ligado.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { generateTableInvite } from "../client/js/dungeon/dungeon-scene-actions.js";
import { createAndSelectCampaign, deleteSavedCampaign, openSavedCampaign, recordFormulaRoll } from "../client/js/dungeon/dungeon-persistence.js";
import { resumeHostSession } from "../client/js/dungeon/vtt-host-wire.js";
import { duasCampanhasComAHospedada } from "./helpers/mesa-duas-campanhas.js";

/**
 * B aberta (sem convite) e A já hospedada antes, com a sessão do anfitrião gravada no aparelho.
 * @returns {Promise<object>} Peças da mesa, com `sessaoA` e `bAntes` lidos antes da corrida.
 */
async function bAbertaComAHospedada() {
  const mesa = await duasCampanhasComAHospedada();
  await openSavedCampaign(mesa.state, mesa.b, mesa.store);
  return { ...mesa, sessaoA: await mesa.store.loadHostSession(mesa.a), bAntes: await mesa.store.loadCampaign(mesa.b) };
}

/**
 * Troca para A uma vez, quando `metodo` do store for chamado, e segue com a chamada original.
 * @param {object} mesa Peças da mesa.
 * @param {string} metodo Método do store em que a troca acontece.
 * @param {(res: unknown) => unknown} [resposta] Resposta do método depois da troca (padrão: a original).
 */
function trocarParaADurante(mesa, metodo, resposta = (res) => res) {
  const original = mesa.store[metodo];
  mesa.store[metodo] = async (...args) => {
    mesa.store[metodo] = original;
    await openSavedCampaign(mesa.state, mesa.a, mesa.store); // a troca acontece com o convite de B esperando o disco
    return resposta(await original(...args));
  };
}

/** A chave, o documento e a sessão do anfitrião de A seguem como antes; B segue sem convite; a tela está em A. */
async function assertAIntactaESemConviteEmB(mesa) {
  const { state, store, a, b } = mesa;
  assert.equal(state.campaignId, a, "a tela segue em A");
  assert.equal(state.vttKeypair, null, "nenhuma chave nova na sessão de A");
  assert.equal((await store.loadCampaign(a)).gmRouteId, mesa.aAntes.gmRouteId, "o gmRouteId de A não mudou");
  const sessaoA = await store.loadHostSession(a);
  assert.equal(sessaoA.routeId, mesa.sessaoA.routeId, "a sessão do anfitrião de A não mudou");
  assert.equal(sessaoA.roomKey, mesa.sessaoA.roomKey, "a sala de A não mudou");
  assert.equal((await store.loadCampaign(b)).gmRouteId, mesa.bAntes.gmRouteId, "B não ganhou chave no meio da troca");
}

test("convite de B × troca para A durante a leitura da sessão gravada: a chave e a sessão de A ficam intactas", async () => {
  const mesa = await bAbertaComAHospedada();
  trocarParaADurante(mesa, "loadHostSession");
  assert.equal(await generateTableInvite(mesa.state, mesa.opts), "", "o convite de B desiste");
  await assertAIntactaESemConviteEmB(mesa);
});

test("convite de B × troca para A durante a leitura do documento: B não é regravado nem volta para a tela", async () => {
  const mesa = await bAbertaComAHospedada();
  trocarParaADurante(mesa, "loadCampaign");
  assert.equal(await generateTableInvite(mesa.state, mesa.opts), "", "o convite de B desiste");
  await assertAIntactaESemConviteEmB(mesa);
});

test("convite de B × troca para A enquanto a sessão de B é gravada: o aviso de B não vai para a tela de A", async () => {
  const mesa = await bAbertaComAHospedada();
  trocarParaADurante(mesa, "saveHostSession", () => false); // a sessão de B não pôde ser guardada
  assert.equal(await generateTableInvite(mesa.state, mesa.opts), "", "o convite de B desiste");
  assert.equal(mesa.state.campaignId, mesa.a);
  assert.equal(mesa.state.hostSessionUnsaved, false, "a chave não guardada de B não marca a sessão de A");
  assert.match(mesa.state.campaignNotice, /Campanha A/, "o aviso na tela é o da abertura de A");
  assert.equal(mesa.state.syncPeer, null, "nenhum par de B ligado na sessão de A");
});

test("excluir C aberta × abrir e retomar A no meio: a sessão termina em A e a rolagem cai em A", async () => {
  const mesa = await duasCampanhasComAHospedada();
  const { state, store, a, b } = mesa;
  const c = (await createAndSelectCampaign(state, "Campanha C", { store })).id;
  const listar = store.listCampaigns;
  store.listCampaigns = async () => (await listar()).sort((x, y) => (y.id === b) - (x.id === b)); // B é a primeira da lista
  const apagar = store.deleteCampaign;
  store.deleteCampaign = async (id) => {
    await openSavedCampaign(state, a, store); // o Mestre abre A enquanto C é apagada...
    assert.equal(await resumeHostSession(state, mesa.opts), "resumed"); // ...e o par do Mestre de A volta
    return apagar(id);
  };
  await deleteSavedCampaign(state, c, store);
  assert.equal(state.campaignId, a, "a exclusão de C não puxa a tela para B");
  assert.equal(state.campaignDoc?.name, "Campanha A");
  const rolagensB = (await store.loadCampaign(b)).rolls.length;
  await recordFormulaRoll(state, "1d20", { store });
  assert.equal((await store.loadCampaign(a)).rolls.length, mesa.aAntes.rolls.length + 1, "a rolagem ficou em A");
  assert.equal((await store.loadCampaign(b)).rolls.length, rolagensB, "nada caiu em B");
  assert.equal(state.campaignId, a);
  state.syncPeer.close();
});
