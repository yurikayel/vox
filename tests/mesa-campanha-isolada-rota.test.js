/**
 * @file O Mestre que abriu o próprio convite na mesma aba e volta pelo botão principal "Jogar na Mesa →"
 * (`#/dungeon/mesa/A`, rota da campanha que já está aberta): a aba sai da sala de convidado, retoma a de anfitrião, os
 * jogadores voltam ao vivo e a rolagem do Mestre cai no disco de A, em vez de ir para um anfitrião que não existe.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { wireDungeonView } from "../client/js/dungeon/dungeon-controller.js";
import { recordFormulaRoll } from "../client/js/dungeon/dungeon-persistence.js";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { attachVttPlayerJoin } from "../client/js/dungeon/dungeon-vtt-join.js";
import { createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";
import { duasCampanhasComAHospedada } from "./helpers/mesa-duas-campanhas.js";
import { waitUntil } from "./helpers/wait-until.js";

/** Contêiner mínimo da tela: a fiação só precisa de `dataset` e dos seletores. */
const conteiner = () => ({ dataset: {}, innerHTML: "", addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] });

test("Mestre convidado da própria mesa volta pela rota da Mesa de A: retoma a sala e a rolagem cai em A", async () => {
  const mesa = await duasCampanhasComAHospedada();
  const { state, store, a } = mesa;
  const parDoMestre = state.vttKeypair.routeId;
  const q = createDungeonSessionState({ campaignId: "", syncPeer: null });
  await attachVttPlayerJoin(q, state.inviteHref, { network: mesa.opts.network, store: createVttStore(createMemoryVttBackend()) });
  assert.ok(await waitUntil(() => q.syncStatus === "ao_vivo"), "Q ao vivo em A");
  assert.equal((await attachVttPlayerJoin(state, state.inviteHref, { network: mesa.opts.network })).ok, true);
  assert.equal(state.joinMode, "p2p_player", "a aba virou convidada da própria mesa");
  assert.notEqual(state.vttKeypair.routeId, parDoMestre, "a chave do Mestre não vira chave de jogador");
  assert.ok(await waitUntil(() => q.syncStatus === "mestre_inacessivel"), "Q soube que o anfitrião saiu");
  wireDungeonView(conteiner(), { screen: "mesa", tableId: a, state, ...mesa.opts });
  assert.ok(await waitUntil(() => state.joinMode !== "p2p_player" && state.syncPeer), "a rota da Mesa de A sai da sala de convidado e retoma a de anfitrião");
  assert.equal(state.viewerRole, "gm");
  assert.ok(await waitUntil(() => q.syncStatus === "ao_vivo"), `Q volta ao vivo (status: ${q.syncStatus})`);
  await recordFormulaRoll(state, "1d20", { store });
  assert.equal((await store.loadCampaign(a)).rolls.length, mesa.aAntes.rolls.length + 1, "a rolagem do Mestre caiu no disco de A");
  q.syncPeer.close();
  state.syncPeer.close();
});
