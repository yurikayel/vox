/**
 * P0 — autorização de `NOTE_UPSERT` por jogador e guarda de classe: toda op do redutor
 * precisa estar classificada (Mestre, autorizador explícito ou livre para jogador).
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { createCampaign, createVttOp } from "../client/js/dungeon/vtt-schema.js";
import { classifyVttOpType, isAuthorizedVttOp, listVttOpTypes, PLAYER_FREE_OPS, reduceCampaign } from "../client/js/dungeon/vtt-reducer.js";

function baseCampaign() {
  const camp = createCampaign({ id: "camp-n", name: "Notas", gmRouteId: "vx_gm" });
  camp.notesById.segredo = { id: "segredo", title: "Cofre", visibility: "gm_only", ownerRouteId: "", publicMarkdown: "", gmSecretMarkdown: "SENHA", tags: [], links: [], updatedAt: 1 };
  return camp;
}

function noteOp(opId, actor, note) {
  return createVttOp({ opId, type: "NOTE_UPSERT", lamport: 2, actor, payload: { note } });
}

test("note-upsert: jogador não sobrescreve, rebaixa nem apaga nota gm_only", () => {
  const camp = baseCampaign();
  for (const note of [
    { id: "segredo", title: "x", visibility: "shared", publicMarkdown: "revelado" },
    { id: "segredo", title: "x", visibility: "player_private", ownerRouteId: "vx_p1" },
    { id: "segredo", title: "x", visibility: "gm_only" },
  ]) {
    const op = noteOp(`op-${note.visibility}`, "vx_p1", note);
    assert.equal(isAuthorizedVttOp(camp, op), false);
    assert.equal(reduceCampaign(camp, op), camp);
  }
});

test("note-upsert: jogador não cria nota com dono alheio nem com segredo do Mestre", () => {
  const camp = baseCampaign();
  assert.equal(isAuthorizedVttOp(camp, noteOp("o1", "vx_p1", { id: "n2", visibility: "player_private", ownerRouteId: "vx_p2" })), false);
  assert.equal(isAuthorizedVttOp(camp, noteOp("o2", "vx_p1", { id: "n3", visibility: "player_private", gmSecretMarkdown: "x" })), false);
  assert.equal(isAuthorizedVttOp(camp, noteOp("o3", "vx_p1", { id: "n4", visibility: "shared" })), false);
});

test("note-upsert: jogador edita a própria nota player_private; o Mestre segue livre", () => {
  let camp = baseCampaign();
  camp = reduceCampaign(camp, noteOp("c1", "vx_p1", { id: "minha", title: "Diário", visibility: "player_private", publicMarkdown: "v1" }));
  assert.equal(camp.notesById.minha.ownerRouteId, "vx_p1");
  const edit = noteOp("c2", "vx_p1", { id: "minha", title: "Diário", visibility: "player_private", publicMarkdown: "v2" });
  assert.equal(isAuthorizedVttOp(camp, edit), true);
  camp = reduceCampaign(camp, edit);
  assert.equal(camp.notesById.minha.publicMarkdown, "v2");
  assert.equal(camp.notesById.minha.gmSecretMarkdown, "");
  assert.equal(isAuthorizedVttOp(camp, noteOp("c3", "vx_p2", { id: "minha", visibility: "player_private" })), false);
  assert.equal(isAuthorizedVttOp(camp, noteOp("c4", "vx_gm", { id: "segredo", visibility: "shared", gmSecretMarkdown: "ok" })), true);
});

test("guarda de classe: toda op do redutor está classificada e a lista livre é a conhecida", () => {
  const types = listVttOpTypes();
  assert.ok(types.length > 20);
  const unclassified = types.filter((t) => classifyVttOpType(t) === null);
  assert.deepEqual(unclassified, [], `op sem classificação de autorização: ${unclassified.join(", ")}`);
  assert.equal(classifyVttOpType("NOTE_UPSERT"), "guarded");
  assert.deepEqual([...PLAYER_FREE_OPS].sort(), ["CHRONICLE_APPEND", "FAIRPLAY_CLOSE", "FAIRPLAY_COMMIT", "FAIRPLAY_KEY", "FAIRPLAY_OPEN", "FAIRPLAY_REVEAL", "FAIRPLAY_SHARE", "FAIRPLAY_SHARES", "ROLL_RECORDED", "SAFETY_XCARD"]);
  const camp = baseCampaign();
  assert.equal(isAuthorizedVttOp(camp, createVttOp({ opId: "x", type: "OP_NOVA_SEM_CLASSE", actor: "vx_p1" })), false);
});
