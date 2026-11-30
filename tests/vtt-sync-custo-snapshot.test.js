/**
 * @file Custo de rede da lista branca de ops (`filterOpForPlayer`): o tipo sem filtro nem permissão pede um novo snapshot.
 * Mede o tamanho do snapshot que o jogador recebe numa campanha típica (3 cenas de 25 tokens, 40 notas, 200 entradas de
 * crônica) e fixa um teto, para a troca do vazamento por snapshot não virar uma tempestade de rede. `SCENE_UPSERT`,
 * `NOTE_VISIBILITY` e `NOTE_PIN` só saem de um clique do Mestre (nunca de um fluxo contínuo como o movimento de token).
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { createCampaign, createChronicleEntry, createNoteDoc } from "../client/js/dungeon/vtt-schema.js";
import { projectStateForPlayer } from "../client/js/dungeon/vtt-reducer.js";
import { filterOpForPlayer } from "../client/js/dungeon/vtt-sync.js";

/** Teto do snapshot de uma campanha típica, em bytes (4 vezes o medido hoje). */
const TETO_SNAPSHOT_BYTES = 300 * 1024;

const token = (i, layer) => ({ tokenId: `t${i}`, name: `Criatura ${i}`, layer, x: i, y: i, floorZ: 0, ownerRouteId: "", hpVisible: "status", hpCurrent: 12, hpMax: 20, size: 1, color: "#aa3333", imageHash: "a".repeat(64), conditions: [] });

/** Campanha de porte generoso para uma mesa de RPG: 3 cenas com 25 tokens, portas e névoa; 40 notas; 200 entradas de crônica. */
function campanhaTipica() {
  const c = createCampaign({ id: "tipica", name: "Mesa" });
  c.scenesById = Object.fromEntries([1, 2, 3].map((n) => [`s${n}`, {
    sceneId: `s${n}`, name: `Cena ${n}`, activeFloorZ: 0, mapHash: "b".repeat(64),
    floors: [{ z: 0, grid: { cellPx: 64 }, fog: { enabled: true, revealedRects: Array.from({ length: 12 }, (_, k) => ({ id: `r${k}`, x: k * 64, y: 0, w: 256, h: 256 })) }, doors: Array.from({ length: 8 }, (_, k) => ({ doorId: `d${k}`, x: k, y: 1, state: "closed" })) }],
    tokens: Array.from({ length: 25 }, (_, i) => token(i, i % 3 ? "player" : "gm")),
  }]));
  for (let i = 0; i < 40; i += 1) {
    const nota = createNoteDoc({ id: `n${i}`, title: `Nota ${i}`, publicMarkdown: "x".repeat(800), gmSecretMarkdown: "y".repeat(400), visibility: i % 4 ? "shared" : "gm_only" });
    c.notesById[nota.id] = nota;
  }
  c.chronicle = Array.from({ length: 200 }, (_, i) => createChronicleEntry({ id: `e${i}`, text: `Entrada de crônica número ${i} com algum texto descritivo`, author: "vx_a" }));
  return c;
}

test("o snapshot de uma campanha típica cabe no teto, e o custo por clique do Mestre é um snapshot por jogador", (t) => {
  const campanha = campanhaTipica();
  const snapshot = JSON.stringify(projectStateForPlayer(campanha, "player", "vx_a")).length;
  t.diagnostic(`snapshot do jogador: ${snapshot} B (${(snapshot / 1024).toFixed(1)} KiB); teto ${TETO_SNAPSHOT_BYTES} B; mesa de 5 jogadores: ${(5 * snapshot / 1024).toFixed(0)} KiB por clique`);
  assert.ok(snapshot > 10 * 1024, "a campanha de teste tem porte de verdade");
  assert.ok(snapshot <= TETO_SNAPSHOT_BYTES, `o snapshot (${snapshot} B) passou do teto de ${TETO_SNAPSHOT_BYTES} B: projetar só a parte alterada`);
});

test("SCENE_UPSERT, NOTE_VISIBILITY e NOTE_PIN pedem snapshot (não levam o payload) e a nota só do Mestre não trafega", () => {
  const campanha = campanhaTipica();
  for (const type of ["SCENE_UPSERT", "NOTE_VISIBILITY", "NOTE_PIN"]) {
    const op = { type, actor: "vx_mestre", payload: { noteId: "n0", scene: { tokens: [{ layer: "gm" }] } } };
    assert.deepEqual(filterOpForPlayer(campanha, op, "vx_a"), { refreshSnapshot: true }, type);
  }
  const snapshot = JSON.stringify(projectStateForPlayer(campanha, "player", "vx_a"));
  assert.ok(!snapshot.includes("yyyy"), "o snapshot não leva o segredo do Mestre");
  assert.ok(!snapshot.includes('"n0"') && !snapshot.includes("Nota 0"), "nem a nota só do Mestre (n0 é gm_only)");
});
