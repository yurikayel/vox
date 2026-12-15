/**
 * @file Projeção do jogador, fail-closed: a ficha alheia sem token na camada do jogador (só na Camada do Mestre, ou sem
 * token) não chega ao aparelho do jogador, e o painel "Grupo" do Acampamento não mostra o nome dela.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { projectStateForPlayer } from "../client/js/dungeon/vtt-reducer.js";
import { buildPartyView } from "../client/js/dungeon/party-view-model.js";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { hydrateStateFromCampaign } from "../client/js/dungeon/dungeon-sync-bridge.js";
import { renderCampScreen } from "../client/js/dungeon/screen-camp.js";

const sheet = (id, name) => ({
  character_id: id,
  campaign_id: "camp",
  name,
  attributes_lww: { name, level: 2, armor_class: 15 },
  pools_base: { hp_max: 20 },
  delta_ledger: [],
});
const token = (tokenId, sheetId, ownerRouteId, layer) => ({
  tokenId, sheetId, ownerRouteId, layer, hpVisible: "exact", floorZ: 0, x: 1, y: 1, hpCurrent: 20, hpMax: 20,
});

function gmCampaign() {
  return {
    id: "camp",
    name: "Mesa",
    activeSceneId: "s1",
    sheetsById: { ana: sheet("ana", "Ana"), lorde: sheet("lorde", "Lorde Traidor"), solto: sheet("solto", "Espião Sem Token") },
    scenesById: {
      s1: { sceneId: "s1", floors: [{ z: 0 }], tokens: [token("t-ana", "ana", "vx_ana", "player"), token("t-lorde", "lorde", "vx_gm", "gm")] },
    },
  };
}

test("ficha ligada só a token da Camada do Mestre não chega ao jogador", () => {
  const view = projectStateForPlayer(gmCampaign(), "player", "vx_ana");
  assert.equal(view.sheetsById.lorde, undefined);
  assert.equal(JSON.stringify(view).includes("Lorde Traidor"), false);
  assert.ok(view.sheetsById.ana);
});

test("ficha alheia sem nenhum token também não chega ao jogador", () => {
  const view = projectStateForPlayer(gmCampaign(), "player", "vx_ana");
  assert.equal(view.sheetsById.solto, undefined);
  assert.equal(JSON.stringify(view).includes("Espião Sem Token"), false);
});

test("token revelado à camada do jogador volta a trazer a ficha, reduzida", () => {
  const camp = gmCampaign();
  camp.scenesById.s1.tokens[1] = token("t-lorde", "lorde", "vx_gm", "player");
  const lorde = projectStateForPlayer(camp, "player", "vx_ana").sheetsById.lorde;
  assert.deepEqual(lorde.attributes_lww, { name: "Lorde Traidor", armor_class: 15 });
  assert.equal(lorde.pools_base, undefined);
});

test("o Mestre continua vendo todas as fichas", () => {
  const view = projectStateForPlayer(gmCampaign(), "gm", "vx_gm");
  assert.deepEqual(Object.keys(view.sheetsById).sort(), ["ana", "lorde", "solto"]);
});

test("Grupo do Acampamento no jogador mostra só quem ele vê no mapa", () => {
  const state = createDungeonSessionState({});
  state.viewerRole = "player";
  hydrateStateFromCampaign(state, projectStateForPlayer(gmCampaign(), "player", "vx_ana"));
  assert.deepEqual(buildPartyView(state).map((m) => m.name), ["Ana"]);
  const html = renderCampScreen(state, { lab: false });
  assert.ok(html.includes("Ana"));
  assert.equal(html.includes("Lorde Traidor"), false);
  assert.equal(html.includes("Espião Sem Token"), false);
});

test("ficha recém-criada pelo jogador, ainda sem token, continua chegando a ele", () => {
  const camp = gmCampaign();
  camp.sheetsById.nova = { ...sheet("nova", "Bia Nova"), owner_pubkey_p256: "vx_bia" };
  assert.ok(projectStateForPlayer(camp, "player", "vx_bia").sheetsById.nova);
  assert.equal(projectStateForPlayer(camp, "player", "vx_ana").sheetsById.nova, undefined);
});

/** Mesa com névoa ligada: só a faixa de cima (linhas 0 a 2) está revelada; a casa (9,7) segue sob a névoa. */
function foggedCampaign() {
  const camp = gmCampaign();
  camp.sheetsById.emboscador = sheet("emboscador", "Emboscador Secreto");
  const scene = camp.scenesById.s1;
  scene.floors = [{ z: 0, grid: { cellPx: 64 }, fog: { enabled: true, revealedRects: [{ x: 0, y: 0, w: 640, h: 192 }] } }];
  scene.tokens.push({ ...token("t-emb", "emboscador", "vx_gm", "player"), x: 9, y: 7 });
  return camp;
}

test("token da camada do jogador sob a névoa não traz a ficha dele ao jogador", () => {
  const view = projectStateForPlayer(foggedCampaign(), "player", "vx_ana");
  assert.equal(view.sheetsById.emboscador, undefined);
  assert.equal(JSON.stringify(view).includes("Emboscador Secreto"), false);
  assert.ok(view.sheetsById.ana);
});

test("Grupo do Acampamento no jogador não lista a ficha do token sob a névoa", () => {
  const state = createDungeonSessionState({});
  state.viewerRole = "player";
  hydrateStateFromCampaign(state, projectStateForPlayer(foggedCampaign(), "player", "vx_ana"));
  assert.equal(renderCampScreen(state, { lab: false }).includes("Emboscador Secreto"), false);
});

test("o token sai da névoa e a ficha volta a chegar, reduzida", () => {
  const camp = foggedCampaign();
  camp.scenesById.s1.tokens.at(-1).y = 1;
  const emb = projectStateForPlayer(camp, "player", "vx_ana").sheetsById.emboscador;
  assert.deepEqual(emb.attributes_lww, { name: "Emboscador Secreto", armor_class: 15 });
});

test("token da camada do jogador numa cena que não está ativa não traz a ficha", () => {
  const camp = gmCampaign();
  camp.sheetsById.reserva = sheet("reserva", "Vilão Da Outra Cena");
  camp.scenesById.s2 = { sceneId: "s2", floors: [{ z: 0 }], tokens: [token("t-res", "reserva", "vx_gm", "player")] };
  const view = projectStateForPlayer(camp, "player", "vx_ana");
  assert.equal(view.sheetsById.reserva, undefined);
  assert.equal(JSON.stringify(view.sheetsById).includes("Vilão Da Outra Cena"), false);
});
