/**
 * @file P0: o que a Mesa manda ao jogador é lista branca. A nota só do Mestre (`gm_only`) não vai na op `NOTE_UPSERT`, a
 * privada de outro jogador vai sem o desenho, e um tipo de op sem filtro nem permissão (inclusive um que ainda não existe)
 * pede um novo snapshot em vez de ir cru. A op filtrada, aplicada sobre a visão do jogador, dá a mesma nota que a
 * projeção do snapshot (`projectStateForPlayer`).
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createCampaign, createVttOp } from "../client/js/dungeon/vtt-schema.js";
import { projectStateForPlayer, reduceCampaign } from "../client/js/dungeon/vtt-reducer.js";
import { TACTICS_OP_HANDLERS } from "../client/js/dungeon/vtt-tactics-reducer.js";
import { CAMPAIGN_OP_HANDLERS } from "../client/js/dungeon/vtt-campaign-reducer.js";
import { FAIRPLAY_OP_HANDLERS } from "../client/js/dungeon/vtt-fairplay-log.js";
import { SAFETY_OP_HANDLERS } from "../client/js/dungeon/vtt-safety-reducer.js";
import * as sync from "../client/js/dungeon/vtt-sync.js";

const { filterOpForPlayer } = sync;
const PASS = sync.PLAYER_PASS_OPS;
const REFRESH = { refreshSnapshot: true };
const MESTRE = "vx_mestre";
const JOGADOR_A = "vx_a";
const JOGADOR_B = "vx_b";
const MARCA = "SEGREDO_DO_MESTRE_NAO_PODE_VAZAR";

const nota = (extra) => ({ id: "n1", title: "Plano do vilão", publicMarkdown: "texto", gmSecretMarkdown: MARCA, canvasJson: '{"x":1}', tags: ["trama"], ...extra });
const upsert = (note) => createVttOp({ opId: `op-${note.id}`, type: "NOTE_UPSERT", lamport: 1, actor: MESTRE, payload: { note } });

test("NOTE_UPSERT de nota gm_only não vai ao jogador, nem pelo título, nem pelo texto público, nem pelo desenho", () => {
  const out = filterOpForPlayer({}, upsert(nota({ visibility: "gm_only" })), JOGADOR_A);
  assert.equal(out, null);
});

test("NOTE_UPSERT de nota privada de outro jogador não vai; a do próprio jogador vai com o desenho e sem o segredo", () => {
  const privada = nota({ visibility: "player_private", ownerRouteId: JOGADOR_A });
  assert.equal(filterOpForPlayer({}, upsert(privada), JOGADOR_B), null);
  const paraA = filterOpForPlayer({}, upsert(privada), JOGADOR_A).payload.note;
  assert.equal(paraA.canvasJson, '{"x":1}');
  assert.equal(paraA.gmSecretMarkdown, "");
});

test("NOTE_UPSERT de nota compartilhada vai com o segredo do Mestre a zero e o original fica intacto", () => {
  const op = upsert(nota({ visibility: "shared" }));
  const out = filterOpForPlayer({}, op, JOGADOR_A);
  assert.equal(out.payload.note.gmSecretMarkdown, "");
  assert.equal(out.payload.note.canvasJson, '{"x":1}');
  assert.equal(op.payload.note.gmSecretMarkdown, MARCA, "a op do Mestre não é alterada");
  const semNota = { type: "NOTE_UPSERT", payload: {} };
  assert.equal(filterOpForPlayer({}, semNota, JOGADOR_A), semNota, "sem nota não há o que vazar");
});

test("a op filtrada, aplicada à visão do jogador, dá a mesma nota que a projeção do snapshot (todas as visibilidades)", () => {
  const visibilidades = [
    { visibility: "shared" },
    { visibility: "gm_only" },
    { visibility: "player_private", ownerRouteId: JOGADOR_A },
    { visibility: "player_private", ownerRouteId: JOGADOR_B },
  ];
  for (const extra of visibilidades) {
    const op = upsert(nota(extra));
    const cheio = reduceCampaign(createCampaign({ id: "c", name: "Mesa" }), op);
    for (const viewer of [JOGADOR_A, JOGADOR_B]) {
      const esperado = projectStateForPlayer(cheio, "player", viewer).notesById;
      let visao = projectStateForPlayer(createCampaign({ id: "c", name: "Mesa" }), "player", viewer);
      const filtrada = filterOpForPlayer(cheio, op, viewer);
      if (filtrada && !filtrada.refreshSnapshot) visao = reduceCampaign(visao, filtrada);
      assert.deepEqual(visao.notesById, esperado, `${JSON.stringify(extra)} para ${viewer}`);
      assert.ok(!JSON.stringify(visao).includes(MARCA), "o segredo do Mestre não chega ao jogador");
    }
  }
});

test("tipo de op sem filtro nem permissão pede novo snapshot e não leva o payload (lista branca)", () => {
  const cena = { type: "SCENE_UPSERT", payload: { scene: { sceneId: "s1", tokens: [{ tokenId: "chefe", layer: "gm", nota: MARCA }] } } };
  assert.deepEqual(filterOpForPlayer({}, cena, JOGADOR_A), REFRESH, "SCENE_UPSERT leva tokens da camada do Mestre");
  for (const type of ["TIPO_QUE_AINDA_NAO_EXISTE", "NOTE_VISIBILITY", "NOTE_PIN", "SCENE_SELECT", "SCENE_MAP_SET", "CAMPAIGN_META_UPDATE"]) {
    assert.deepEqual(filterOpForPlayer({}, { type, payload: { segredo: MARCA } }, JOGADOR_A), REFRESH, type);
  }
});

test("os tipos permitidos seguem como estão, e só existem tipos que o redutor conhece (sem erro de digitação)", () => {
  const redutor = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "client", "js", "dungeon", "vtt-reducer.js"), "utf8");
  const principais = [...redutor.match(/const OP_HANDLERS = \{([\s\S]*?)\n\};/)[1].matchAll(/^\s{2}([A-Z_]+):/gm)].map((m) => m[1]);
  const conhecidos = new Set([...principais, ...Object.keys(TACTICS_OP_HANDLERS), ...Object.keys(CAMPAIGN_OP_HANDLERS), ...Object.keys(FAIRPLAY_OP_HANDLERS), ...Object.keys(SAFETY_OP_HANDLERS)]);
  assert.ok(conhecidos.size > 40, "a lista de tipos do redutor foi lida");
  for (const type of PASS) {
    assert.ok(conhecidos.has(type), `${type} existe no redutor`);
    const op = { type, payload: { a: 1 } };
    assert.equal(filterOpForPlayer({}, op, JOGADOR_A), op, `${type} segue como está`);
  }
});

test("nenhum tipo do redutor vai cru ao jogador sem estar na lista de permitidos ou ter filtro próprio", () => {
  const redutor = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "client", "js", "dungeon", "vtt-reducer.js"), "utf8");
  const principais = [...redutor.match(/const OP_HANDLERS = \{([\s\S]*?)\n\};/)[1].matchAll(/^\s{2}([A-Z_]+):/gm)].map((m) => m[1]);
  const todos = new Set([...principais, ...Object.keys(TACTICS_OP_HANDLERS), ...Object.keys(CAMPAIGN_OP_HANDLERS), ...Object.keys(FAIRPLAY_OP_HANDLERS), ...Object.keys(SAFETY_OP_HANDLERS)]);
  for (const type of todos) {
    if (PASS.has(type) || sync.PLAYER_FILTERED_OPS.includes(type)) continue;
    const op = { type, payload: { segredo: MARCA } };
    const out = filterOpForPlayer({ activeSceneId: "s", scenesById: { s: { sceneId: "s", floors: [], tokens: [] } } }, op, JOGADOR_A);
    assert.notEqual(out, op, `${type} não pode ir cru: ou tem filtro, ou entra em PLAYER_PASS_OPS depois de revisado`);
  }
});

const PV_ATUAL = 7391;
const PV_MAX = 8642;
const tokenComPv = (extra) => ({ tokenId: "t1", layer: "player", floorZ: 0, x: 1, y: 1, ownerRouteId: JOGADOR_A, hpVisible: "status", hpCurrent: PV_ATUAL, hpMax: PV_MAX, ...extra });
const cenaCom = (token) => ({ activeSceneId: "s", scenesById: { s: { sceneId: "s", floors: [{ z: 0 }], tokens: [token] } } });
const upsertToken = (token) => createVttOp({ opId: "op-tok", type: "TOKEN_UPSERT", lamport: 1, ts: 1700000000000, actor: MESTRE, payload: { sceneId: "s", token } });

test("TOKEN_UPSERT de token visível com PV em status: outro jogador não recebe o PV numérico; o dono recebe", () => {
  const token = tokenComPv({ hpCurrent: PV_ATUAL, hpMax: PV_MAX });
  const op = upsertToken(token);
  const paraB = filterOpForPlayer(cenaCom(token), op, JOGADOR_B);
  const texto = JSON.stringify(paraB);
  assert.ok(!texto.includes(String(PV_ATUAL)) && !texto.includes(String(PV_MAX)), "o PV exato não vai ao outro jogador");
  assert.equal(paraB.payload.token.hpCurrent, null);
  assert.equal(paraB.payload.token.hpMax, null);
  assert.equal(typeof paraB.payload.token.hpStatus, "string");
  const paraA = filterOpForPlayer(cenaCom(token), op, JOGADOR_A);
  assert.equal(paraA.payload.token.hpCurrent, PV_ATUAL);
  assert.equal(paraA.payload.token.hpMax, PV_MAX);
  assert.equal(op.payload.token.hpCurrent, PV_ATUAL, "a op do Mestre não é alterada");
});

test("TOKEN_UPSERT com hpVisible diferente de status segue como está para qualquer jogador", () => {
  const token = tokenComPv({ hpVisible: "full" });
  const paraB = filterOpForPlayer(cenaCom(token), upsertToken(token), JOGADOR_B);
  assert.equal(paraB.payload.token.hpCurrent, PV_ATUAL);
});

/** Payloads de teste de cada op com sentinelas (PV, segredo do Mestre) só nos campos que o tipo de op define. */
function payloadsSentinela(type) {
  const token = tokenComPv();
  const ficha = { character_id: "f1", name: "Alheia", sheet_meta: { notes_gm: MARCA }, hp_current: PV_ATUAL, hp_max: PV_MAX };
  if (type === "TOKEN_UPSERT") return [{ sceneId: "s", token }];
  if (type.startsWith("TOKEN_")) return [{ sceneId: "s", tokenId: "t1", x: 2, y: 2, condition: "prone" }];
  if (type === "NOTE_UPSERT") return [{ note: nota({ visibility: "shared" }) }];
  if (!/^(SHEET_|INVENTORY_|CURRENCY_|LEVEL_UP)/.test(type)) return [{ sceneId: "s", door: { id: "d1", state: "open" }, drawing: { layer: "player" }, aoe: { layer: "player" } }];
  const base = { sheetId: "f1", sheet: ficha };
  if (type === "SHEET_DELTA") return [{ ...base, target_pool: "hp_current", delta: -PV_ATUAL }];
  if (type === "ROLL_RECORDED" || type === "CHRONICLE_APPEND") return [{ rollResult: { visibility: "gm", total: PV_ATUAL }, text: MARCA }];
  return [base];
}

/** Instante fixo das ops da guarda: o `ts` vai ao jogador como está, então não pode vir do relógio (ver o teste do relógio). */
const TS_GUARDA = 1700000000000;

/**
 * Passa cada op filtrada pelo filtro do outro jogador e lista as sentinelas que aparecem no que ele recebe.
 * @param {typeof filterOpForPlayer} [filtro] Filtro sob teste (o de produção, salvo no teste de sensibilidade).
 * @returns {string[]} Vazamentos no formato `TIPO vaza SENTINELA`; vazio quando nada vaza.
 */
function vazamentosDaGuarda(filtro = filterOpForPlayer) {
  const sentinelas = [String(PV_ATUAL), String(PV_MAX), MARCA];
  const campanha = cenaCom(tokenComPv());
  campanha.scenesById.s.tokens[0].ownerRouteId = JOGADOR_A;
  const vazamentos = [];
  for (const type of sync.PLAYER_FILTERED_OPS) {
    for (const payload of payloadsSentinela(type)) {
      const out = filtro(campanha, createVttOp({ opId: "op-g", type, lamport: 1, ts: TS_GUARDA, actor: MESTRE, payload }), JOGADOR_B);
      const texto = JSON.stringify(out);
      for (const s of sentinelas) if (texto.includes(s)) vazamentos.push(`${type} vaza ${s}`);
    }
  }
  return vazamentos;
}

test("guarda de classe: nenhuma op filtrada leva ao outro jogador o PV exato nem o segredo do Mestre", () => {
  assert.deepEqual(vazamentosDaGuarda(), [], "nada vaza ao outro jogador");
});

test("a guarda de classe não depende do relógio: um instante cujo número contém o PV sentinela não vira vazamento", (t) => {
  for (const agora of [1796548477391, 1796548478642, 7391, 8642]) {
    t.mock.method(Date, "now", () => agora);
    assert.deepEqual(vazamentosDaGuarda(), [], `relógio em ${agora}`);
    t.mock.restoreAll();
  }
});

test("a guarda de classe enxerga vazamento de verdade: um filtro que devolve a op crua é acusado", () => {
  const vazamentos = vazamentosDaGuarda((_campanha, op) => op);
  assert.ok(vazamentos.includes(`TOKEN_UPSERT vaza ${PV_ATUAL}`), "PV exato na op crua");
  assert.ok(vazamentos.includes(`NOTE_UPSERT vaza ${MARCA}`), "segredo do Mestre na op crua");
});
