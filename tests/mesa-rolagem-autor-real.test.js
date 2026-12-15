/**
 * @file Mesa: jogador não registra rolagem em nome do Mestre nem de outra pessoa.
 *
 * Sem prova de justiça nem pedido, o autor da rolagem vinha do payload. Um jogador mandava `author` igual ao Mestre
 * e o texto livre da fórmula aparecia na Crônica como do Mestre, passando pelo filtro de desconhecidos da faixa 13–17.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { createCampaign, createVttOp } from "../client/js/dungeon/vtt-schema.js";
import { reduceCampaign } from "../client/js/dungeon/vtt-reducer.js";
import { filterChatForViewer } from "../client/js/dungeon/mesa-e1-menor.js";

const GM = "vx_mestre";

/**
 * Aplica uma rolagem simples à campanha.
 * @param {string} actor quem enviou a op.
 * @param {string} author autor declarado no payload.
 * @returns {object} campanha depois da op.
 */
function rolagem(actor, author) {
  const campanha = createCampaign({ id: "camp-r", name: "Mesa", gmRouteId: GM });
  const rollResult = { formula: "1d20 + recado", total: 20, visibility: "public" };
  return reduceCampaign(campanha, createVttOp({ type: "ROLL_RECORDED", actor, payload: { author, speaker: "Mestre", rollResult } }));
}

test("rolagem de jogador com author do Mestre fica com o jogador como autor", () => {
  const c = rolagem("vx_estranho", GM);
  assert.equal(c.chronicle.at(-1).author, "vx_estranho");
  assert.equal(c.rolls.at(-1).author, "vx_estranho");
});

test("a faixa 13–17 não vê a rolagem forjada de desconhecido como fala do Mestre", () => {
  const c = rolagem("vx_estranho", GM);
  const visto = filterChatForViewer(c.chronicle, { restrictions: { strangerDm: false }, gmRouteId: GM, selfRouteId: "vx_jovem" });
  assert.deepEqual(visto, []);
});

test("o Mestre segue podendo rolar com o rótulo de um NPC", () => {
  assert.equal(rolagem(GM, "npc-goblin").chronicle.at(-1).author, "npc-goblin");
});
