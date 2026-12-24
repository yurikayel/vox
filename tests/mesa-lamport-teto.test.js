/**
 * @file Mesa: op de jogador com relógio lógico enorme é recusada e não embaralha as ações do Mestre.
 *
 * Com `lamport: 1e300`, o `+1` das ops seguintes do Mestre se perdia na precisão do número; todas ficavam com o mesmo
 * relógio e a reaplicação passava a ordená-las pelo `opId` aleatório.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { createCampaign, createVttOp } from "../client/js/dungeon/vtt-schema.js";
import { isAuthorizedVttOp, replayCampaignOps } from "../client/js/dungeon/vtt-reducer.js";

const GM = "vx_mestre";
const base = () => createCampaign({ id: "camp-l", name: "Mesa", gmRouteId: GM });

/**
 * Cria uma op com o relógio e o id dados.
 * @param {object} campos tipo, ator, payload, lamport e opId.
 * @returns {object} op.
 */
function op({ type, actor, payload, lamport, opId }) {
  return { ...createVttOp({ type, actor, payload }), lamport, opId };
}

test("op de jogador com relógio enorme não é autorizada", () => {
  const veneno = op({ type: "CHRONICLE_APPEND", actor: "vx_jogador", payload: { text: "oi" }, lamport: 1e300, opId: "op-v" });
  assert.equal(isAuthorizedVttOp(base(), veneno), false);
});

test("depois da op envenenada, as ações do Mestre seguem na ordem em que ele as fez", () => {
  const veneno = op({ type: "CHRONICLE_APPEND", actor: "vx_jogador", payload: { text: "oi" }, lamport: 1e300, opId: "op-v" });
  const depois = replayCampaignOps(base(), [veneno]);
  const primeira = op({ type: "CAMPAIGN_META_UPDATE", actor: GM, payload: { name: "PRIMEIRO" }, lamport: depois.lamport + 1, opId: "op-zzzz" });
  const segunda = op({ type: "CAMPAIGN_META_UPDATE", actor: GM, payload: { name: "SEGUNDO" }, lamport: depois.lamport + 2, opId: "op-aaaa" });
  assert.equal(replayCampaignOps(base(), [veneno, primeira, segunda]).name, "SEGUNDO");
});

test("op de jogador com o relógio do Mestre mais um segue autorizada", () => {
  const normal = op({ type: "CHRONICLE_APPEND", actor: "vx_jogador", payload: { text: "oi" }, lamport: 1, opId: "op-n" });
  assert.equal(isAuthorizedVttOp(base(), normal), true);
});
