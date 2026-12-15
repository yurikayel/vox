/**
 * @file Sair do subVersus e voltar com duas campanhas na sessão. A sincronia pausada é a do par que fechou (mesa, chave
 * e sala dele), não a da campanha que estava na tela: o Mestre que hospeda A e abre B não ganha, na volta, um par de B
 * com a chave de A, e a op feita em A cai no log de A. Abrir a mesa pausada depois da volta (pelo Acampamento ou pela
 * rota) religa o par dela.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { ACTION_HANDLERS } from "../client/js/dungeon/dungeon-controller-actions.js";
import { wireDungeonView } from "../client/js/dungeon/dungeon-controller.js";
import { leaveDungeonArea, resumeDungeonSync } from "../client/js/dungeon/dungeon-lifecycle.js";
import { createAndSelectCampaign, openSavedCampaign } from "../client/js/dungeon/dungeon-persistence.js";
import { dispatchCampaignOp } from "../client/js/dungeon/dungeon-sync-bridge.js";
import { mesaDoMestre, travaLivre } from "./helpers/mesa-do-mestre.js";
import { waitUntil } from "./helpers/wait-until.js";

function makeHost() {
  return { dataset: {}, innerHTML: "", ownerDocument: { querySelector: () => null }, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] };
}

/** A crônica salva da campanha tem a entrada com este texto? */
async function cronicaTem(store, campaignId, text) {
  const doc = await store.loadCampaign(campaignId);
  return (doc?.chronicle || []).some((entry) => entry.text === text);
}

test("Mestre que hospeda A, abre B, vai à Praça e volta: a op feita em A cai no log de A", async () => {
  const { opts, gm, id: idA } = await mesaDoMestre();
  const b = await createAndSelectCampaign(gm, "Mesa B", { store: opts.store }); // o par de A segue vivo
  assert.equal(gm.campaignId, b.id);
  leaveDungeonArea(gm);
  await resumeDungeonSync(gm, opts); // volta por #/dungeon, com B na tela
  assert.equal(gm.syncPeer, null, "a volta com B na tela não abre par de B com a chave de A");
  assert.equal(gm.syncPausedTable, idA, "a pausa é a da mesa A, a do par que fechou");
  await ACTION_HANDLERS["open-campaign"](gm, { dataset: { campaignId: idA } }, null, opts); // Acampamento: abre A
  assert.equal(gm.campaignId, idA);
  assert.ok(gm.syncPeer, "abrir A religa o par de A");
  await dispatchCampaignOp(gm, "CHRONICLE_APPEND", { speaker: "Mestre", badge: "Teste", text: "marca-em-A", rollNote: "" }, { store: opts.store });
  const caiu = { emA: await cronicaTem(opts.store, idA, "marca-em-A"), emB: await cronicaTem(opts.store, b.id, "marca-em-A"), tela: gm.campaignId };
  assert.deepEqual(caiu, { emA: true, emB: false, tela: idA });
  gm.syncPeer.close();
  assert.ok(await travaLivre(opts.locks, idA), "fechar o par solta a trava");
});

test("Mestre que hospeda A, sai, volta direto na rota de B e depois abre a rota de A: o par de A religa", async () => {
  const { opts, gm, id: idA } = await mesaDoMestre();
  const b = await createAndSelectCampaign(gm, "Mesa B", { store: opts.store });
  await openSavedCampaign(gm, idA, opts.store); // de volta a A, com o par de A vivo
  leaveDungeonArea(gm);
  const sairB = wireDungeonView(makeHost(), { screen: "mesa", state: gm, ...opts, tableId: b.id });
  assert.ok(await waitUntil(() => gm.campaignId === b.id), "a rota abriu B");
  assert.equal(gm.syncPeer, null, "B não tem par a religar");
  sairB();
  const sairA = wireDungeonView(makeHost(), { screen: "mesa", state: gm, ...opts, tableId: idA });
  assert.ok(await waitUntil(() => gm.campaignId === idA && gm.syncPeer), "a rota de A religou o par de A");
  assert.equal(gm.syncPausedTable, "", "a mesa A deixou de estar pausada");
  sairA();
  gm.syncPeer.close();
});

test("chave da mesa pausada que não confere com o gmRouteId da campanha aberta não religa", async () => {
  const { opts, gm, id: idA } = await mesaDoMestre();
  leaveDungeonArea(gm);
  gm.campaignDoc = { ...gm.campaignDoc, gmRouteId: "vx_outro_mestre" };
  assert.equal(resumeDungeonSync(gm, opts), null);
  assert.equal(gm.syncPeer, null);
  assert.equal(gm.syncPausedTable, idA, "a pausa fica para quando a chave conferir");
});
