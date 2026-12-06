/**
 * @file Hotfix da Mesa do subVersus: (1) um valor de dado que não é número (vindo de sync ou de backup importado)
 * nunca vira marcação na bandeja de dados; (2) "Substituir pela cópia do arquivo" funciona em produção, onde o
 * controlador não injeta `store`; (3) o Escudo do Mestre não renderiza para o jogador remoto.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { ACTION_HANDLERS } from "../client/js/dungeon/dungeon-controller-actions.js";
import { importCampaignFile } from "../client/js/dungeon/dungeon-persistence.js";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { hydrateStateFromCampaign } from "../client/js/dungeon/dungeon-sync-bridge.js";
import { renderDiceAside } from "../client/js/dungeon/screen-table-layout.js";
import { renderDmScreen } from "../client/js/dungeon/screen-dm.js";
import { packVoxRpg } from "../client/js/dungeon/vtt-portable.js";
import { createCampaign, createDiceRollEntry, validateCampaignDoc } from "../client/js/dungeon/vtt-schema.js";
import { getDefaultVttStore, setVttAccountResolver } from "../client/js/dungeon/vtt-store.js";

const XSS = `<img src=x onerror="globalThis.__xss=1">`;

function rolagemCom(value) {
  return createDiceRollEntry({ author: "a", rollResult: { formula: "1d20", total: 1, rolls: [{ sides: 20, value, kept: true }] } });
}

test("createDiceRollEntry coage o valor do dado para número", () => {
  assert.equal(rolagemCom(XSS).rolls[0].value, 0);
  assert.equal(rolagemCom("17").rolls[0].value, 17);
});

test("backup com valor de dado em texto é recusado na validação", () => {
  const doc = createCampaign({ id: "camp_xss", name: "X" });
  doc.rolls = [{ ...rolagemCom(7), rolls: [{ sides: 20, value: XSS, kept: true }] }];
  assert.equal(validateCampaignDoc(doc).valid, false);
  doc.rolls = [rolagemCom(7)];
  assert.equal(validateCampaignDoc(doc).valid, true);
});

test("a bandeja de dados escapa o valor mesmo se o estado vier contaminado", () => {
  const state = createDungeonSessionState({ viewerRole: "gm", campaignId: "", syncPeer: null });
  state.lastRoll = { dieSides: 20, value: XSS, committed: false };
  const html = renderDiceAside(state);
  assert.ok(!html.includes("<img"), "sem tag injetada");
  assert.ok(html.includes("&lt;img"));
});

test("hidratar com rolagem contaminada não promove o valor para a bandeja", () => {
  const state = createDungeonSessionState({ viewerRole: "gm", campaignId: "", syncPeer: null });
  const doc = createCampaign({ id: "camp_xss2", name: "X" });
  doc.rolls = [{ ...rolagemCom(7), rolls: [{ sides: 20, value: XSS, kept: true }] }];
  hydrateStateFromCampaign(state, doc);
  assert.ok(typeof state.lastRoll.value === "number" || state.lastRoll.value === 16);
});

test("guarda de classe: telas do dungeon não interpolam valor de rolagem cru em template", () => {
  const dir = new URL("../client/js/dungeon/", import.meta.url);
  const cru = /\$\{\s*(?:state\.lastRoll\.value|last\.total|entry\.roll|r\.total)\s*\}/;
  const achados = readdirSync(dir)
    .filter((f) => /^screen-.*\.js$/.test(f))
    .flatMap((f) => readFileSync(new URL(f, dir), "utf8").split("\n").map((l, i) => ({ f, i, l })).filter(({ l }) => cru.test(l)))
    .map(({ f, i }) => `${f}:${i + 1}`);
  assert.deepEqual(achados, [], "use escapeHtml(String(...)) nestas linhas");
});

test("confirmar a restauração sem store injetado usa o armazenamento padrão e troca a cópia local", async () => {
  const ID = "camp_prod";
  const idb = globalThis.indexedDB;
  globalThis.indexedDB = undefined; // o armazenamento padrão cai no backend em memória
  setVttAccountResolver(() => "vx_teste"); // sem conta ativa a Mesa não grava campanha
  const store = getDefaultVttStore(true);
  globalThis.indexedDB = idb;
  await store.saveCampaign(createCampaign({ id: ID, name: "Local", lamport: 10 }));
  const zip = await packVoxRpg(createCampaign({ id: ID, name: "Backup", lamport: 4 }));
  const state = createDungeonSessionState({ viewerRole: "gm", campaignId: "", syncPeer: null });
  const recusa = await importCampaignFile(state, { name: `${ID}.voxrpg.zip`, bytes: zip }, { store });
  assert.equal(recusa.error, "local_mais_nova");
  const res = await ACTION_HANDLERS["confirm-restore"](state, null, null, {});
  assert.equal(res.ok, true);
  assert.equal((await store.loadCampaign(ID)).lamport, 4);
  assert.equal(state.pendingRestore, null);
  setVttAccountResolver(() => "");
  getDefaultVttStore(true);
});

test("o Escudo do Mestre não renderiza para o jogador remoto", () => {
  const state = createDungeonSessionState({ viewerRole: "player", campaignId: "", syncPeer: null });
  state.joinMode = "p2p_player";
  const html = renderDmScreen(state);
  assert.ok(!html.includes("Notas Secretas do Mestre"));
  assert.ok(html.includes("Reservado ao Mestre"));
});

test("no celular a bandeja de tokens fica acima da barra de baixo, que tem o mesmo z-index", () => {
  const css = readFileSync(new URL("../client/css/sv-token-tray.css", import.meta.url), "utf8");
  const base = css.match(/\.dungeon-token-tray \{[^}]*\}/)[0];
  assert.match(base, /bottom:\s*57px/);
});
