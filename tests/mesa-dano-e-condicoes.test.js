/**
 * @file Combate, parte 2: "Aplicar dano" e "Curar" por valor no token (sem passar do máximo nem descer de 0) e uma
 * lista só de condições para a ficha e o token ligado a ela, na sessão sem campanha e numa campanha salva.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { projectCharacterPools } from "../client/js/rpg-sheet-and-lore.js";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { addTokenToScene, getActiveScene } from "../client/js/dungeon/dungeon-scene-actions.js";
import { toggleConditionOnToken } from "../client/js/dungeon/dungeon-tactics-actions.js";
import { toggleSheetCondition } from "../client/js/dungeon/dungeon-persistence-sheet-rest.js";
import { createAndSelectCampaign, updateSheetBasicInfo } from "../client/js/dungeon/dungeon-persistence.js";
import { dispatchCampaignOp } from "../client/js/dungeon/dungeon-sync-bridge.js";
import { renderSelectedTokenEditor } from "../client/js/dungeon/screen-table-panels.js";
import { renderInitiativePanel } from "../client/js/dungeon/screen-table-tactics.js";
import { renderSceneToCanvas } from "../client/js/dungeon/canvas-renderer.js";
import { tokenFichaRenderOpts } from "../client/js/dungeon/canvas-token-layers.js";
import { tokenConditions } from "../client/js/dungeon/token-ficha.js";
import { projectStateForPlayer } from "../client/js/dungeon/vtt-reducer.js";
import { ACTION_HANDLERS, FOCUS_AFTER_ACTION } from "../client/js/dungeon/dungeon-controller-actions.js";
import { createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";

const gmState = () => createDungeonSessionState({ viewerRole: "gm", campaignId: "", syncPeer: null });
const tok = (state, id) => getActiveScene(state).tokens.find((t) => t.tokenId === id);
const byName = (state, name) => getActiveScene(state).tokens.find((t) => t.name === name);
const sheetHp = (sheet) => projectCharacterPools(sheet.pools_base, sheet.delta_ledger).pools.hp_current;
const sheetOf = (state) => (t) => (t.sheetId && t.sheetId === state.sheet?.character_id ? state.sheet : null);

/** Aperta "Aplicar dano" ou "Curar" pelo controlador, com o valor digitado no campo do grupo do token. */
async function hpButton(state, tokenId, kind, amount, opts = {}) {
  const handler = ACTION_HANDLERS["token-hp"];
  assert.equal(typeof handler, "function", "a Mesa tem a ação de dano e cura no token");
  const group = { querySelector: (sel) => (sel === "[name=hpAmount]" ? { value: String(amount) } : null) };
  const el = { dataset: { tokenId, hpKind: kind }, closest: (sel) => (sel === "[data-token-hp]" ? group : null) };
  return handler(state, el, null, opts);
}

function spyCanvas() {
  const calls = [];
  const ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : (...a) => { calls.push([k, ...a]); }), set: (t, k, v) => { t[k] = v; return true; } });
  return { calls, canvas: { getContext: () => ctx, width: 768, height: 576, clientWidth: 768, clientHeight: 576 } };
}

function badgesOf(state) {
  const { calls, canvas } = spyCanvas();
  const scene = getActiveScene(state);
  renderSceneToCanvas(canvas, scene, { viewerRole: "gm", ...tokenFichaRenderOpts(state, scene, {}) });
  return calls.filter((c) => c[0] === "fillText").map((c) => c[1]);
}

test("dano e cura em token sem ficha: muda pelo valor, para em 0 e no máximo", async () => {
  const state = gmState();
  await addTokenToScene(state, { name: "Goblin", hpMax: 20 });
  const id = byName(state, "Goblin").tokenId;
  await hpButton(state, id, "damage", "7");
  assert.equal(tok(state, id).hpCurrent, 13);
  assert.match(state.mapNotice, /Goblin perdeu 7 PV \(13\/20\)/);
  await hpButton(state, id, "damage", 99);
  assert.equal(tok(state, id).hpCurrent, 0);
  await hpButton(state, id, "heal", 5);
  assert.equal(tok(state, id).hpCurrent, 5);
  await hpButton(state, id, "heal", 500);
  assert.equal(tok(state, id).hpCurrent, 20);
  assert.equal(tok(state, id).hpMax, 20);
});

test("dano e cura: valor vazio, zero ou negativo não mexe e pede um número; PV cheio avisa", async () => {
  const state = gmState();
  await addTokenToScene(state, { name: "Orc", hpMax: 10 });
  const id = byName(state, "Orc").tokenId;
  for (const amount of ["", "0", "-4", "abc"]) {
    await hpButton(state, id, "damage", amount);
    assert.equal(tok(state, id).hpCurrent, 10, `valor ${JSON.stringify(amount)}`);
    assert.match(state.mapNotice, /Digite quantos PV/);
  }
  await hpButton(state, id, "heal", 3);
  assert.match(state.mapNotice, /Orc já está com os PV cheios/);
  const scene = getActiveScene(state);
  assert.equal(await hpButton(state, "nao-existe", "damage", 3), scene);
});

test("dano no token ligado à ficha mexe nos PV da ficha, que é o que o mapa mostra", async () => {
  const state = gmState();
  assert.equal(sheetHp(state.sheet), 24);
  await hpButton(state, "tok-lyra", "damage", 30);
  assert.equal(sheetHp(state.sheet), 0);
  await hpButton(state, "tok-lyra", "heal", 9);
  assert.equal(sheetHp(state.sheet), 9);
  await hpButton(state, "tok-lyra", "heal", 99);
  assert.equal(sheetHp(state.sheet), 24);
  assert.match(state.mapNotice, /recuperou 15 PV \(24\/24\)/);
  assert.deepEqual(tokenFichaRenderOpts(state, getActiveScene(state), {}).sheetsById.lyra.character_id, "lyra");
});

test("condição marcada no token ligado vai para a ficha, e a da ficha aparece no token", async () => {
  const state = gmState();
  await toggleConditionOnToken(state, "tok-lyra", "poisoned");
  assert.deepEqual(state.sheet.system_choices?.conditions, ["poisoned"]);
  assert.deepEqual(tok(state, "tok-lyra").conditions.map((c) => c.id), ["envenenado"], "o token leva uma cópia pública para a mesa");
  await toggleSheetCondition(state, "prone");
  const shown = badgesOf(state);
  assert.ok(shown.includes("☠") && shown.includes("↓"), "o mapa desenha Envenenado e Caído no token da ficha");
  await toggleConditionOnToken(state, "tok-lyra", "prone");
  assert.deepEqual(state.sheet.system_choices.conditions, ["poisoned"]);
});

test("condição antiga guardada no token ligado continua visível e sai pelo mesmo botão", async () => {
  const state = gmState();
  await toggleConditionOnToken(state, "tok-lyra", "queimando");
  const lyra = () => tok(state, "tok-lyra");
  assert.deepEqual(lyra().conditions.map((c) => c.id), ["queimando"], "fora da lista do sistema, fica no token");
  await dispatchCampaignOp(state, "TOKEN_CONDITION_SET", { sceneId: getActiveScene(state).sceneId, tokenId: "tok-lyra", condition: { id: "envenenado" } });
  const panel = renderInitiativePanel({ ...state, selectedTokenId: "tok-lyra" }, getActiveScene(state), true);
  assert.match(panel, /data-condition-id="poisoned" aria-pressed="true">☠ Envenenado</);
  assert.match(panel, /data-condition-id="queimando" aria-pressed="true">/);
  assert.equal(panel.match(/Envenenado</g).length, 1, "a mesma condição não aparece duas vezes");
  await toggleConditionOnToken(state, "tok-lyra", "poisoned");
  assert.deepEqual(lyra().conditions.map((c) => c.id), ["queimando"]);
  assert.deepEqual(state.sheet.system_choices?.conditions || [], []);
});

test("condição marcada no token fica até alguém tirar: avançar turno não apaga", async () => {
  const state = gmState();
  await addTokenToScene(state, { name: "Lobo" });
  const id = byName(state, "Lobo").tokenId;
  await toggleConditionOnToken(state, id, "caido");
  for (const type of ["INITIATIVE_SET_ENTRY", "INITIATIVE_NEXT", "INITIATIVE_NEXT", "INITIATIVE_NEXT"]) {
    await dispatchCampaignOp(state, type, type === "INITIATIVE_NEXT" ? {} : { entry: { tokenId: id, name: "Lobo", roll: 10 } });
  }
  assert.deepEqual(tok(state, id).conditions.map((c) => [c.id, c.durationRounds]), [["caido", null]]);
});

test("campanha salva: dano e condição pelo token chegam à ficha gravada", async () => {
  const store = createVttStore(createMemoryVttBackend());
  const state = gmState();
  await createAndSelectCampaign(state, "Teste", { system: "5e", store });
  await updateSheetBasicInfo(state, { name: "Kael" }, { store });
  const sheetId = state.sheet.character_id;
  const sceneId = getActiveScene(state).sceneId;
  await dispatchCampaignOp(state, "TOKEN_UPSERT", { sceneId, token: { tokenId: "tok-kael", name: "Kael", sheetId, layer: "player", x: 2, y: 2 } }, { store });
  const maxHp = state.campaignDoc.sheetsById[sheetId].pools_base.hp_max;
  await hpButton(state, "tok-kael", "damage", 4, { store });
  assert.equal(sheetHp(state.campaignDoc.sheetsById[sheetId]), maxHp - 4);
  await toggleConditionOnToken(state, "tok-kael", "stunned", { store });
  assert.deepEqual(state.campaignDoc.sheetsById[sheetId].system_choices.conditions, ["stunned"]);
  const saved = await store.loadCampaign(state.campaignId);
  assert.deepEqual(saved.sheetsById[sheetId].system_choices.conditions, ["stunned"]);
});

test("campanha salva: condição marcada pelo Mestre no token ligado aparece para o dono e para o resto da mesa", async () => {
  const store = createVttStore(createMemoryVttBackend());
  const state = gmState();
  await createAndSelectCampaign(state, "Mesa", { system: "5e", store });
  await updateSheetBasicInfo(state, { name: "Kael" }, { store });
  const sheetId = state.sheet.character_id;
  const sceneId = getActiveScene(state).sceneId;
  await dispatchCampaignOp(state, "TOKEN_UPSERT", { sceneId, token: { tokenId: "tok-kael", name: "Kael", sheetId, layer: "player", ownerRouteId: "peerA", x: 2, y: 2 } }, { store });
  const seenBy = (peer) => {
    const doc = projectStateForPlayer(state.campaignDoc, "player", peer);
    const t = doc.scenesById[sceneId].tokens.find((x) => x.tokenId === "tok-kael");
    return tokenConditions(t, doc.sheetsById[sheetId]).map((c) => c.label).sort();
  };
  await toggleConditionOnToken(state, "tok-kael", "poisoned", { store });
  await toggleConditionOnToken(state, "tok-kael", "deafened", { store });
  assert.deepEqual(seenBy("peerA"), ["Envenenado", "Surdo"], "o dono vê cada condição uma vez só");
  assert.deepEqual(seenBy("peerB"), ["Envenenado", "Surdo"], "o resto da mesa também vê no mapa");
  await toggleConditionOnToken(state, "tok-kael", "poisoned", { store });
  assert.deepEqual(state.campaignDoc.sheetsById[sheetId].system_choices.conditions, ["deafened"]);
  assert.deepEqual(seenBy("peerB"), ["Surdo"], "desmarcar tira para todos");
  assert.deepEqual(seenBy("peerA"), ["Surdo"]);
});

test("painel do token: Mestre tem valor, Aplicar dano e Curar; jogador não; PV vêm da ficha ligada", () => {
  const state = gmState();
  const scene = getActiveScene(state);
  const gm = renderSelectedTokenEditor(scene, "tok-lyra", true, sheetOf(state));
  assert.match(gm, /data-token-hp/);
  assert.match(gm, /name="hpAmount"[^>]*inputmode="numeric"/);
  assert.match(gm, /data-dungeon="token-hp" data-hp-kind="damage"[^>]*>Aplicar dano</);
  assert.match(gm, /data-dungeon="token-hp" data-hp-kind="heal"[^>]*>Curar</);
  assert.match(gm, /PV agora: 24 de 24/);
  assert.match(gm, /type="hidden" name="hpCurrent"/, "PV de token ligado não se reescreve à mão: vem da ficha");
  const player = renderSelectedTokenEditor(scene, "tok-lyra", false, sheetOf(state));
  assert.doesNotMatch(player, /token-hp|Aplicar dano|Curar/);
  const free = renderSelectedTokenEditor(scene, "tok-sentinela", true, sheetOf(state));
  assert.match(free, /PV agora: 30 de 30/);
  assert.match(free, /name="hpCurrent" type="number"/);
});

test("painel de condições: token ligado mostra a lista do sistema da ficha, marcada pela ficha", async () => {
  const state = gmState();
  await toggleSheetCondition(state, "blinded");
  const scene = getActiveScene(state);
  const html = renderInitiativePanel({ ...state, selectedTokenId: "tok-lyra" }, scene, true);
  assert.match(html, /data-condition-id="blinded" aria-pressed="true">✕ Cego</);
  assert.match(html, /data-condition-id="deafened" aria-pressed="false">• Surdo</);
  assert.doesNotMatch(html, /2 rodadas|queimando/);
  const free = renderInitiativePanel({ ...state, selectedTokenId: "tok-sentinela" }, scene, true);
  assert.match(free, /data-condition-id="envenenado" aria-pressed="false"/);
});

test("mapa: o token ligado desenha a condição marcada na ficha", async () => {
  const state = gmState();
  assert.ok(!badgesOf(state).includes("☠"));
  await toggleSheetCondition(state, "poisoned");
  assert.ok(badgesOf(state).includes("☠"));
});

test("controlador: o valor digitado com espaços vale e o foco volta ao campo para o próximo golpe", async () => {
  const state = gmState();
  await addTokenToScene(state, { name: "Rato", hpMax: 8 });
  const id = byName(state, "Rato").tokenId;
  await hpButton(state, id, "damage", " 3 ");
  assert.equal(tok(state, id).hpCurrent, 5);
  assert.equal(FOCUS_AFTER_ACTION["token-hp"], "[name=hpAmount]");
});

test("alvos de 44 px: grupo de dano e cura quebra linha em 375 px", () => {
  const css = readFileSync(new URL("../client/css/sv-mesa-token.css", import.meta.url), "utf8");
  const block = css.slice(css.indexOf(".sv-token-hp {"));
  assert.match(block, /\.sv-token-hp \{[^}]*flex-wrap: wrap/);
  assert.match(block, /\.sv-token-hp \.dungeon-btn,\s*\.sv-token-hp \.dungeon-field-mini \.dungeon-input \{[^}]*min-height: 2\.75rem/, "vence o 38 px do campo mini");
  assert.doesNotMatch(block, /!important/);
});
