/**
 * @file Guarda de classe do `CampaignDoc`: toda chave de topo que o redutor grava tem normalizador em `createCampaign`.
 * Caso de origem: `checkRequestsById` era gravado pelo redutor e descartado a cada save, reload, import e snapshot.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createCampaign, createVttOp } from "../client/js/dungeon/vtt-schema.js";
import { projectStateForPlayer, reduceCampaign } from "../client/js/dungeon/vtt-reducer.js";
import { createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";
import { packVoxRpg, unpackVoxRpg } from "../client/js/dungeon/vtt-portable.js";

const GM = "vx_gm";
const DOC_KEYS = Object.keys(createCampaign({ id: "camp-chaves", gmRouteId: GM }));
let lamport = 0;
const op = (type, payload, actor = GM) => createVttOp({ type, payload, actor, lamport: ++lamport, ts: 1000 + lamport });
const checkReq = (extra = {}) => ({ requestId: "req-1", skillId: "percepcao", label: "Percepção", targets: ["vx_a"], dcHidden: true, rollVisibility: "public", ...extra });
const store = () => createVttStore(createMemoryVttBackend(), { requestPersistenceFn: async () => null });

test("createCampaign: preserva checkRequestsById e ignora lixo", () => {
  const doc = createCampaign({ id: "c1", checkRequestsById: { r1: { requestId: "r1", status: "open" }, r2: 7, r3: null, r4: [1] } });
  assert.equal(doc.checkRequestsById.r1.status, "open");
  assert.deepEqual(Object.keys(doc.checkRequestsById), ["r1"]);
  for (const bad of [null, [], "x", 3]) assert.deepEqual(createCampaign({ checkRequestsById: bad }).checkRequestsById, {});
});

test("pedido de teste sobrevive a saveCampaign → loadCampaign", async () => {
  const s = store();
  const open = reduceCampaign(createCampaign({ id: "c2", gmRouteId: GM }), op("CHECK_REQUEST", checkReq()));
  await s.saveCampaign(open);
  const back = await s.loadCampaign("c2");
  assert.equal(back.checkRequestsById["req-1"].status, "open");
  assert.equal("dc" in back.checkRequestsById["req-1"], false);
  const revealed = reduceCampaign(back, op("CHECK_REVEAL", { requestId: "req-1", dc: 15 }));
  assert.equal(revealed.checkRequestsById["req-1"].status, "revealed");
});

test("pedido de teste sobrevive ao export/import .voxrpg", async () => {
  const open = reduceCampaign(createCampaign({ id: "c3", gmRouteId: GM }), op("CHECK_REQUEST", checkReq()));
  const out = await unpackVoxRpg(await packVoxRpg(open));
  assert.equal(out.campaign.checkRequestsById["req-1"].status, "open");
});

test("projeção ao jogador não leva a CD oculta antes da revelação", () => {
  const open = reduceCampaign(createCampaign({ id: "c4", gmRouteId: GM }), op("CHECK_REQUEST", checkReq({ dc: 17 })));
  const seen = projectStateForPlayer(createCampaign(open), "player", "vx_a");
  assert.equal(seen.checkRequestsById["req-1"].status, "open");
  assert.doesNotMatch(JSON.stringify(seen), /"dc":17|CD 17/);
});

const FIXTURES = {
  CHRONICLE_APPEND: { id: "e1", speaker: "Mesa", text: "x", visibility: "public" },
  ROLL_RECORDED: { speaker: "Lia", rollResult: { formula: "1d20", total: 10, visibility: "public" } },
  NOTE_UPSERT: { id: "n1", title: "Nota", publicMarkdown: "x" },
  CAMPAIGN_META_UPDATE: { name: "Outro nome" },
  SCENE_UPSERT: { id: "sc2", name: "Cena 2" },
  CHECK_REQUEST: checkReq(),
  CHECK_REVEAL: { requestId: "req-1", dc: 12 },
  CALENDAR_ADVANCE: { days: 1 },
  NOTE_PIN: { id: "n1", pinned: true },
};

test("guarda: nenhuma op do redutor grava chave de topo fora de createCampaign", () => {
  let state = createCampaign({ id: "c5", gmRouteId: GM });
  const extras = new Set();
  for (const [type, payload] of Object.entries(FIXTURES)) {
    state = reduceCampaign(state, op(type, payload));
    for (const key of Object.keys(state)) if (!DOC_KEYS.includes(key)) extras.add(key);
  }
  assert.deepEqual([...extras], [], `chaves sem normalizador em createCampaign: ${[...extras].join(", ")}`);
  assert.ok(state.checkRequestsById["req-1"], "o fixture de CHECK_REQUEST precisa ter sido aplicado");
});

test("guarda: o que o redutor escreve (varredura de `...state, chave`) tem normalizador", () => {
  const dir = new URL("../client/js/dungeon/", import.meta.url);
  const files = ["vtt-reducer.js", "vtt-campaign-reducer.js", "vtt-tactics-reducer.js", "vtt-check-request.js", "vtt-fairplay-log.js", "vtt-fairplay-rebuild.js"];
  const written = new Set();
  for (const file of files) {
    for (const m of readFileSync(new URL(file, dir), "utf8").matchAll(/\.\.\.state,\s*([A-Za-z_]\w*)\s*[:,}]/g)) written.add(m[1]);
  }
  assert.ok(written.has("checkRequestsById"), "a varredura precisa enxergar checkRequestsById");
  assert.deepEqual([...written].filter((k) => !DOC_KEYS.includes(k)), []);
});
