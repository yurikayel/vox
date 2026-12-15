/**
 * @file Mesa: o jogador recebe só a cena ativa; as cenas preparadas pelo Mestre ficam com ele.
 *
 * A projeção para o jogador mandava todas as cenas da campanha, com nome, tokens (PV exato) e o mapa de cada andar,
 * e o Mestre liberava o download de todo mapa referenciado. O jogador via a emboscada antes de o Mestre abri-la.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { createCampaign, createVttOp } from "../client/js/dungeon/vtt-schema.js";
import { projectStateForPlayer, reduceCampaign } from "../client/js/dungeon/vtt-reducer.js";
import { createFloorDoc, createSceneDoc, createTokenDoc } from "../client/js/dungeon/vtt-scene-schema.js";
import { collectReferencedBlobHashes } from "../client/js/dungeon/vtt-sync-filter.js";

const GM = "vx_mestre";
const MAPA_ATIVO = "a".repeat(64);
const MAPA_PREPARADO = "b".repeat(64);

/** Campanha com uma cena ativa e outra preparada (emboscada). */
function campanha() {
  const ativa = createSceneDoc({ sceneId: "sc-a", floors: [createFloorDoc({ z: 0, mapBlobHash: MAPA_ATIVO })] });
  const preparada = createSceneDoc({
    sceneId: "sc-boss", name: "Covil (emboscada)", floors: [createFloorDoc({ z: 0, mapBlobHash: MAPA_PREPARADO })],
    tokens: [createTokenDoc({ tokenId: "tok-lich", name: "Lich", hpMax: 200, hpCurrent: 200 })],
  });
  return createCampaign({ id: "camp-c", gmRouteId: GM, scenesById: { "sc-a": ativa, "sc-boss": preparada }, activeSceneId: "sc-a" });
}

test("cena preparada não vai ao jogador", () => {
  const visto = projectStateForPlayer(campanha(), "player", "vx_jogador");
  assert.deepEqual(Object.keys(visto.scenesById), ["sc-a"]);
});

test("o mapa da cena preparada não fica liberado para download do jogador", () => {
  const hashes = collectReferencedBlobHashes(projectStateForPlayer(campanha(), "player", "vx_jogador"));
  assert.equal(hashes.has(MAPA_PREPARADO), false);
  assert.equal(hashes.has(MAPA_ATIVO), true);
});

test("quando o Mestre abre a cena, ela passa a ir ao jogador", () => {
  const aberta = reduceCampaign(campanha(), createVttOp({ type: "SCENE_SELECT", actor: GM, payload: { sceneId: "sc-boss" } }));
  assert.deepEqual(Object.keys(projectStateForPlayer(aberta, "player", "vx_jogador").scenesById), ["sc-boss"]);
});

test("o Mestre segue vendo todas as cenas", () => {
  assert.equal(Object.keys(projectStateForPlayer(campanha(), "gm", GM).scenesById).length, 2);
});
