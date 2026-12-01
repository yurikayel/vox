/**
 * @file P0 (F109): as ops de ficha (`SHEET_DELTA`, `SHEET_ACTION_*`, `INVENTORY_MUTATE`, `CURRENCY_DELTA`, `LEVEL_UP_APPLY`,
 * `SHEET_UPSERT`) vão inteiras só ao dono da ficha; os outros jogadores veem da ficha alheia só o nome, a CA e o PV pelo token,
 * como no snapshot (`projectStateForPlayer`). A condição de um token do Mestre (`TOKEN_CONDITION_*`) não vai. Para cada tipo e cada
 * jogador, a op filtrada aplicada à visão dele dá o mesmo estado que a projeção do snapshot depois da op.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { createCampaign, createVttOp } from "../client/js/dungeon/vtt-schema.js";
import { projectStateForPlayer, reduceCampaign } from "../client/js/dungeon/vtt-reducer.js";
import { filterOpForPlayer } from "../client/js/dungeon/vtt-sync.js";

const MESTRE = "vx_mestre";
const A = "vx_a";
const B = "vx_b";
const REFRESH = { refreshSnapshot: true };
const SEGREDOS = ["VENENO_NPC", "CARTA_DO_TRAIDOR"];

const ficha = (id, nome, extra = {}) => ({
  schema_version: "1.0.0", character_id: id, campaign_id: "c", owner_pubkey_p256: "",
  attributes_lww: { name: nome, armor_class: 12, level: 1 },
  pools_base: { hp_max: 20 }, delta_ledger: [], inventory_orset: {}, spatial_state: {},
  sheet_meta: { clickable_actions: [], notes_gm: "", notes_public: "" }, ...extra,
});

/** Campanha com a ficha de A, a de B e a de um NPC do Mestre (com ação e item secretos), cada uma ligada a um token. */
function campanha() {
  const npc = ficha("npc", "Capanga", {
    inventory_orset: { carta: { itemId: "carta", name: "CARTA_DO_TRAIDOR", qty: 1 } },
    sheet_meta: { clickable_actions: [{ id: "act-veneno", label: "VENENO_NPC", roll: "1d20", damage: "1d6", tag: "ataque" }], notes_gm: "", notes_public: "" },
  });
  const c = createCampaign({ id: "c", name: "Mesa", gmRouteId: MESTRE, sheetsById: { a: ficha("a", "Ana"), b: ficha("b", "Beto"), npc }, activeSheetId: "a" });
  c.gmRouteId = MESTRE;
  const tk = (tokenId, layer, owner, sheetId) => ({ tokenId, name: tokenId, layer, floorZ: 0, x: 1, y: 1, ownerRouteId: owner, sheetId, hpVisible: "status", conditions: [] });
  c.scenesById = { s1: { sceneId: "s1", activeFloorZ: 0, floors: [{ z: 0, grid: { cellPx: 64 }, fog: { enabled: false, revealedRects: [] }, doors: [] }],
    tokens: [tk("ta", "player", A, "a"), tk("tb", "player", B, "b"), tk("tnpc", "gm", "", "npc")] } };
  c.activeSceneId = "s1";
  return c;
}

const op = (type, payload, n = 1) => createVttOp({ opId: `op-${type}-${n}`, type, lamport: n, actor: MESTRE, payload });

/** Ops de ficha, uma para cada ficha-alvo. */
const OPS = (sheetId) => [
  op("SHEET_DELTA", { sheetId, target_pool: "hp_current", delta: -5 }, 1),
  op("SHEET_DELTA", { sheetId, target_pool: "gold", delta: 3 }, 2),
  op("SHEET_ACTION_UPSERT", { sheetId, action: { id: "nova", label: "Golpe novo", roll: "1d20", damage: "1d6" } }, 3),
  op("SHEET_ACTION_REMOVE", { sheetId, actionId: "act-veneno" }, 4),
  op("INVENTORY_MUTATE", { sheetId, kind: "add", itemId: "item-novo", name: "Item novo", qty: 1 }, 5),
  op("CURRENCY_DELTA", { sheetId, coins: { gp: 2 } }, 6),
  op("LEVEL_UP_APPLY", { sheetId, plan: { level: 2, hp_gain: 6 } }, 7),
];

/** O que cada jogador veria: a visão dele antes da op, mais a op filtrada (ou o snapshot que ele pediria). */
function visaoDoJogador(antes, depois, filtrada, viewer) {
  let visao = projectStateForPlayer(antes, "player", viewer);
  if (filtrada?.refreshSnapshot) return projectStateForPlayer(depois, "player", viewer);
  if (filtrada) visao = reduceCampaign(visao, filtrada);
  return visao;
}

test("cada op de ficha, aplicada à visão do jogador, dá o mesmo estado que o snapshot (3 fichas × 2 jogadores)", () => {
  for (const sheetId of ["a", "b", "npc"]) {
    for (const o of OPS(sheetId)) {
      const antes = campanha();
      const depois = reduceCampaign(antes, o);
      assert.notEqual(depois, antes, `${o.type} sobre ${sheetId} foi aplicada pelo redutor`);
      for (const viewer of [A, B]) {
        const filtrada = filterOpForPlayer(depois, o, viewer);
        const esperado = projectStateForPlayer(depois, "player", viewer);
        const real = visaoDoJogador(antes, depois, filtrada, viewer);
        assert.deepEqual(real.sheetsById, esperado.sheetsById, `${o.type} ${JSON.stringify(o.payload.target_pool || "")} em ${sheetId} para ${viewer}: fichas`);
        assert.deepEqual(real.scenesById, esperado.scenesById, `${o.type} em ${sheetId} para ${viewer}: tokens (PV)`);
      }
    }
  }
});

test("o item e a ação secretos de uma ficha de NPC do Mestre não chegam a jogador nenhum", () => {
  for (const o of OPS("npc")) {
    for (const viewer of [A, B]) {
      const filtrada = filterOpForPlayer(reduceCampaign(campanha(), o), o, viewer);
      for (const segredo of SEGREDOS) assert.ok(!JSON.stringify(filtrada).includes(segredo), `${o.type} para ${viewer} não leva ${segredo}`);
    }
  }
  const remove = op("SHEET_ACTION_REMOVE", { sheetId: "npc", actionId: "act-veneno" });
  assert.equal(filterOpForPlayer(campanha(), remove, A), null);
});

test("o dono recebe a própria op inteira; quem é de fora recebe nada, ou o snapshot só se muda o PV, a CA ou o nível visível", () => {
  const c = campanha();
  const hp = op("SHEET_DELTA", { sheetId: "a", target_pool: "hp_current", delta: -5 });
  assert.equal(filterOpForPlayer(c, hp, A), hp, "o dono recebe a op");
  assert.deepEqual(filterOpForPlayer(c, hp, B), REFRESH, "PV muda no token que os outros veem");
  const ouro = op("SHEET_DELTA", { sheetId: "a", target_pool: "gold", delta: 3 });
  assert.equal(filterOpForPlayer(c, ouro, B), null, "ouro de outra ficha: nada muda para quem é de fora");
  for (const o of OPS("a").filter((x) => ["SHEET_ACTION_UPSERT", "SHEET_ACTION_REMOVE", "INVENTORY_MUTATE", "CURRENCY_DELTA"].includes(x.type))) {
    assert.equal(filterOpForPlayer(c, o, B), null, `${o.type}: nada muda para quem é de fora, e a rede não gasta um snapshot`);
    assert.equal(filterOpForPlayer(c, o, A), o, `${o.type}: o dono recebe a op`);
  }
  const sobe = op("LEVEL_UP_APPLY", { sheetId: "a", plan: {} });
  assert.deepEqual(filterOpForPlayer(c, sobe, B), REFRESH);
  const semId = op("INVENTORY_MUTATE", { kind: "add", itemId: "x", name: "x" });
  assert.equal(filterOpForPlayer(c, semId, A), semId, "sem sheetId vale a ficha ativa (a de A)");
  assert.equal(filterOpForPlayer(c, semId, B), null);
});

test("SHEET_UPSERT: o dono recebe a ficha sem a nota do Mestre; os outros pedem o snapshot (só nome e CA)", () => {
  const c = campanha();
  const nova = ficha("a", "Ana", { sheet_meta: { clickable_actions: [], notes_gm: "SEGREDO_GM", notes_public: "" } });
  const upsert = op("SHEET_UPSERT", { sheet: nova });
  assert.equal(filterOpForPlayer(c, upsert, A).payload.sheet.sheet_meta.notes_gm, "");
  assert.deepEqual(filterOpForPlayer(c, upsert, B), REFRESH);
});

test("TOKEN_CONDITION_*: a condição de um token do Mestre não vai; a de um token do jogador vai; a de token fora da névoa pede snapshot", () => {
  const c = campanha();
  const cond = { id: "veneno", label: "Envenenado", turns: 3 };
  const noGm = op("TOKEN_CONDITION_SET", { sceneId: "s1", tokenId: "tnpc", condition: cond });
  assert.equal(filterOpForPlayer(c, noGm, A), null, "token da camada do Mestre");
  assert.equal(filterOpForPlayer(c, op("TOKEN_CONDITION_REMOVE", { sceneId: "s1", tokenId: "tnpc", conditionId: "veneno" }), A), null);
  const noJogador = op("TOKEN_CONDITION_SET", { sceneId: "s1", tokenId: "ta", condition: cond });
  assert.equal(filterOpForPlayer(c, noJogador, B), noJogador, "token do jogador, sem névoa");
  assert.equal(filterOpForPlayer(c, op("TOKEN_CONDITION_SET", { sceneId: "s1", tokenId: "inexistente", condition: cond }), A), null);
  const comNevoa = campanha();
  comNevoa.scenesById.s1.floors[0].fog = { enabled: true, revealedRects: [] };
  assert.deepEqual(filterOpForPlayer(comNevoa, noJogador, B), REFRESH, "com névoa ligada o jogador pede o snapshot");
});

test("equivalência da condição: a op filtrada aplicada à visão do jogador dá o mesmo estado que o snapshot", () => {
  for (const tokenId of ["ta", "tnpc"]) {
    const o = op("TOKEN_CONDITION_SET", { sceneId: "s1", tokenId, condition: { id: "veneno", label: "Envenenado", turns: 3 } });
    const antes = campanha();
    const depois = reduceCampaign(antes, o);
    for (const viewer of [A, B]) {
      const real = visaoDoJogador(antes, depois, filterOpForPlayer(depois, o, viewer), viewer);
      assert.deepEqual(real.scenesById, projectStateForPlayer(depois, "player", viewer).scenesById, `${tokenId} para ${viewer}`);
    }
  }
});
