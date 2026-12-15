/**
 * @file `TOKEN_UPSERT` de token ligado a ficha alheia, numa mesa de verdade (Mestre `gm`, dono `peerA`, outro jogador
 * `peerB`): o delta leva o PV e as condições da ficha, a mesma visão do snapshot. Mudar só a cor do token, ou pôr no
 * mapa um token de ficha que já tem condição, não apaga a condição nem volta o PV no celular de quem não é dono.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { updateTokenPropsInScene } from "../client/js/dungeon/dungeon-scene-actions.js";
import { applyTokenHpChange, toggleConditionOnToken } from "../client/js/dungeon/dungeon-tactics-actions.js";
import { tokenConditions } from "../client/js/dungeon/token-ficha.js";
import { projectStateForPlayer, reduceCampaign } from "../client/js/dungeon/vtt-reducer.js";
import { filterOpForPlayer } from "../client/js/dungeon/vtt-sync-filter.js";
import { createVttOp } from "../client/js/dungeon/vtt-schema.js";
import { TOKEN, hpOfSheet, mesaKael, sheetOf } from "./helpers/mesa-kael.js";

/** Guarda a última op que o aparelho do Mestre grava (a que sairia para a mesa). */
function spyOps(m) {
  const sent = [];
  const append = m.store.appendOp.bind(m.store);
  m.store.appendOp = (id, op) => { sent.push(op); return append(id, op); };
  return () => sent[sent.length - 1];
}

/** Kael envenenado e com 5 PV a menos, pelo Mestre. */
async function kaelFerido() {
  const m = await mesaKael();
  await toggleConditionOnToken(m.state, TOKEN, "poisoned", { store: m.store });
  await applyTokenHpChange(m.state, TOKEN, { kind: "damage", amount: 5 }, { store: m.store });
  return m;
}

/** Op filtrada para `peer`, com o estado do Mestre (a op já aplicada nele). */
const filtered = (m, op, peer) => filterOpForPlayer({ ...m.state.campaignDoc, tableAdmission: undefined }, op, peer);

/** Token como `peer` o vê depois de aplicar a op no snapshot que ele já tinha. */
function tokenAfter(snapshot, op, tokenId) {
  assert.ok(op && !op.refreshSnapshot, "a op segue como delta");
  const doc = reduceCampaign(snapshot, op);
  return { tok: doc.scenesById[snapshot.activeSceneId].tokens.find((t) => t.tokenId === tokenId), doc };
}

test("Mestre muda só a cor do token de Kael: o outro jogador segue vendo Envenenado e o PV da ficha", async () => {
  const m = await kaelFerido();
  const max = sheetOf(m).pools_base.hp_max;
  const hp = hpOfSheet(sheetOf(m));
  assert.equal(hp, max - 5);
  const before = projectStateForPlayer(m.state.campaignDoc, "player", "peerB");
  const lastOp = spyOps(m);
  await updateTokenPropsInScene(m.state, TOKEN, { color: "#c0392b" }, { store: m.store });
  const { tok, doc } = tokenAfter(before, filtered(m, lastOp(), "peerB"), TOKEN);
  assert.equal(tok.color, "#c0392b", "a cor nova chega");
  assert.deepEqual(tokenConditions(tok, doc.sheetsById[m.sheetId]).map((c) => c.label), ["Envenenado"]);
  assert.equal(tok.hpCurrent, hp, "o PV é o da ficha, não o velho do token");
  assert.equal(tok.hpMax, max);
});

test("token novo de ficha que já tem condição: o dono recebe o token sem cópia da ficha; o outro jogador, com PV e condição da ficha", async () => {
  const m = await kaelFerido();
  const before = projectStateForPlayer(m.state.campaignDoc, "player", "peerB");
  const token = { tokenId: "tok-kael-2", name: "Kael", sheetId: m.sheetId, layer: "player", ownerRouteId: "gm", x: 4, y: 4, hpCurrent: 20, hpMax: 20, hpVisible: "status", conditions: [] };
  const op = createVttOp({ type: "TOKEN_UPSERT", actor: "gm", lamport: m.state.campaignDoc.lamport + 1, payload: { sceneId: before.activeSceneId, token } });
  m.state.campaignDoc = reduceCampaign(m.state.campaignDoc, op);
  assert.deepEqual(filtered(m, op, "peerA").payload.token.conditions, [], "o dono lê a própria ficha: o token não ganha cópia");
  const { tok, doc } = tokenAfter(before, filtered(m, op, "peerB"), "tok-kael-2");
  assert.deepEqual(tokenConditions(tok, doc.sheetsById[m.sheetId]).map((c) => c.label), ["Envenenado"]);
  assert.equal(tok.hpCurrent, null, "PV em modo status não sai em número");
  const hp = hpOfSheet(sheetOf(m));
  const ref = projectStateForPlayer(m.state.campaignDoc, "player", "peerB").scenesById[before.activeSceneId].tokens.find((t) => t.tokenId === "tok-kael-2");
  assert.equal(tok.hpStatus, ref.hpStatus, `o estado do PV é o da ficha (${hp}), igual ao do snapshot`);
});
