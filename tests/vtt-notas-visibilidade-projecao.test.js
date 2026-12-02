/**
 * @file Visibilidade de notas por papel: cada jogador recebe só notas públicas e as próprias privadas, no snapshot
 * (`projectStateForPlayer`) e na op (`filterOpForPlayer`). Inclui a guarda de classe: toda visibilidade tem caso testado.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { createCampaign, createNoteDoc, createVttOp, NOTE_VISIBILITIES } from "../client/js/dungeon/vtt-schema.js";
import { projectStateForPlayer, reduceCampaign } from "../client/js/dungeon/vtt-reducer.js";
import { filterOpForPlayer } from "../client/js/dungeon/vtt-sync.js";

const A = "vx_a";
const B = "vx_b";
const GM = "vx_gm";

/** Estado com uma nota de cada visibilidade; a privada pertence ao jogador B. */
function state() {
  const mk = (id, visibility, ownerRouteId = "") =>
    createNoteDoc({ id, title: `T-${id}`, visibility, ownerRouteId, publicMarkdown: `corpo-${id}`, gmSecretMarkdown: "SEG" });
  return { notesById: { pub: mk("pub", "shared"), gm: mk("gm", "gm_only"), priv: mk("priv", "player_private", B) }, scenesById: {} };
}

/** Por visibilidade: quem enxerga a nota `id` (A = outro jogador, B = dono, GM = mestre). */
const EXPECT = {
  shared: { id: "pub", A: true, B: true, GM: true },
  gm_only: { id: "gm", A: false, B: false, GM: true },
  player_private: { id: "priv", A: false, B: true, GM: true },
};

test("guarda de classe: toda visibilidade de nota tem caso de projeção testado", () => {
  assert.deepEqual(Object.keys(EXPECT).sort(), [...NOTE_VISIBILITIES].sort());
});

test("snapshot: cada visibilidade aparece só para quem pode, sem segredo do Mestre para jogadores", () => {
  const s = state();
  for (const vis of NOTE_VISIBILITIES) {
    const e = EXPECT[vis];
    for (const [who, viewer, role] of [["A", A, "player"], ["B", B, "player"], ["GM", GM, "gm"]]) {
      const seen = Boolean(projectStateForPlayer(s, role, viewer).notesById[e.id]);
      assert.equal(seen, e[who], `${vis} para ${who}`);
    }
  }
  assert.ok(!JSON.stringify(projectStateForPlayer(s, "player", A)).includes("corpo-priv"));
  assert.equal(projectStateForPlayer(s, "player", B).notesById.priv.gmSecretMarkdown, "");
});

test("op NOTE_UPSERT: cada visibilidade segue só para quem pode", () => {
  const s = state();
  for (const vis of NOTE_VISIBILITIES) {
    const e = EXPECT[vis];
    const op = { type: "NOTE_UPSERT", actor: B, payload: { note: { ...s.notesById[e.id] } } };
    assert.equal(Boolean(filterOpForPlayer(s, op, A)), e.A, `${vis} para A`);
    assert.equal(Boolean(filterOpForPlayer(s, op, B)), e.B, `${vis} para B`);
  }
});

test("op NOTE_UPSERT: o dono vem do estado aplicado, não do payload forjado", () => {
  const s = state();
  const op = { type: "NOTE_UPSERT", actor: B, payload: { note: { id: "priv", visibility: "shared", ownerRouteId: A, publicMarkdown: "x" } } };
  assert.equal(filterOpForPlayer(s, op, A), null);
  assert.equal(filterOpForPlayer(s, { type: "NOTE_VISIBILITY", payload: { noteId: "priv" } }, A).refreshSnapshot, true);
});

test("redutor: nota privada criada por B tem B como dono e não vaza para A", () => {
  const op = createVttOp({ opId: "n1", type: "NOTE_UPSERT", lamport: 1, actor: B, payload: { note: { id: "plano-b", title: "Meu plano", visibility: "player_private", ownerRouteId: B, publicMarkdown: "segredo-b" } } });
  const next = reduceCampaign(createCampaign({ id: "c", name: "C", gmRouteId: GM }), op);
  assert.equal(next.notesById["plano-b"].ownerRouteId, B, "o dono gravado é o autor");
  const forjada = createVttOp({ opId: "n2", type: "NOTE_UPSERT", lamport: 2, actor: B, payload: { note: { id: "forjada", visibility: "player_private", ownerRouteId: A } } });
  assert.equal(reduceCampaign(next, forjada).notesById.forjada, undefined, "jogador não grava nota privada em nome de outro");
  assert.equal(projectStateForPlayer(next, "player", A).notesById["plano-b"], undefined);
  assert.equal(projectStateForPlayer(next, "player", B).notesById["plano-b"].publicMarkdown, "segredo-b");
  assert.equal(projectStateForPlayer(next, "gm", GM).notesById["plano-b"].publicMarkdown, "segredo-b");
});
