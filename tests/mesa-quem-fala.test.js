/**
 * @file "Quem fala" no campo da Mesa, com a mesa na rede: a fala do Mestre gravada antes do convite segue como fala do
 * Mestre depois que ele convida os celulares; com a ficha de um jogador ativa, o seletor abre em "Mestre" e a escolha
 * fica guardada no aparelho (sobrevive ao F5).
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { createDungeonSessionState, submitTableAction } from "../client/js/dungeon/dungeon-state.js";
import { renderChronicleColumn, renderChronicleEntry } from "../client/js/dungeon/screen-table-layout.js";
import { wireDungeonView } from "../client/js/dungeon/dungeon-controller.js";
import { createAndSelectCampaign, persistTableTurnIfActive, saveDungeonPrefs } from "../client/js/dungeon/dungeon-persistence.js";
import { generateTableInvite } from "../client/js/dungeon/dungeon-scene-actions.js";
import { attachVttPlayerJoin } from "../client/js/dungeon/dungeon-vtt-join.js";
import { createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";
import { createInMemorySyncHub } from "../client/js/dungeon/vtt-sync.js";
import { waitUntil } from "./helpers/wait-until.js";

const RUGIDO = "Um rugido ecoa no corredor.";

/** Mestre cria a mesa no aparelho, fala como Mestre e só depois convida os celulares. */
async function mestreFalaAntesDoConvite() {
  globalThis.localStorage?.clear?.();
  const hub = createInMemorySyncHub();
  const network = { createBroadcast: (_room, peerId) => hub.connect(peerId) };
  const store = createVttStore(createMemoryVttBackend());
  const gm = createDungeonSessionState({ viewerRole: "gm", campaignId: "", syncPeer: null });
  await createAndSelectCampaign(gm, "Cripta", { store });
  const antes = gm.chronicle.length;
  submitTableAction(gm, RUGIDO, { as: "gm" });
  await persistTableTurnIfActive(gm, gm.chronicle.slice(antes), [], store);
  const href = await generateTableInvite(gm, { store, network });
  return { gm, href, network };
}

const falaDoRugido = (state) => (state.chronicle || []).find((e) => e.text === RUGIDO);

test("quem fala: a fala do Mestre gravada antes do convite segue como fala do Mestre no Mestre e no jogador que entra", async () => {
  const { gm, href, network } = await mestreFalaAntesDoConvite();
  assert.notEqual(gm.campaignDoc.gmRouteId, "local", "o convite troca a rota do Mestre");
  assert.equal(falaDoRugido(gm).author, "local", "a fala foi gravada antes do convite");
  const jogador = createDungeonSessionState({ campaignId: "", syncPeer: null });
  assert.equal((await attachVttPlayerJoin(jogador, href, { network })).ok, true);
  assert.ok(await waitUntil(() => falaDoRugido(jogador)), "a crônica chega ao celular");
  for (const [quem, state] of [["Mestre", gm], ["jogador", jogador]]) {
    const html = renderChronicleEntry(falaDoRugido(state), state);
    assert.match(html, /dungeon-turn-card is-dm/, quem);
    assert.match(html, /Fala do Mestre/, quem);
  }
  for (const s of [gm, jogador]) s.syncPeer.close();
});

/** Mestre hospedando com a ficha `sheetId` ativa; a Lyra é da Bia, o Kael é do Mestre. */
function mestreComFicha(sheetId = "ficha-lyra") {
  const state = createDungeonSessionState({ viewerRole: "gm" });
  const sheetsById = {
    "ficha-lyra": { character_id: "ficha-lyra", name: "Lyra", owner_pubkey_p256: "rota-bia" },
    "ficha-tor": { character_id: "ficha-tor", name: "Tor", owner_pubkey_p256: "rota-ana" },
    "ficha-kael": { character_id: "ficha-kael", name: "Kael", owner_pubkey_p256: "" },
  };
  state.campaignDoc = { gmRouteId: "rota-mestre", activeSheetId: sheetId, sheetsById, scenesById: {} };
  state.sheet = { ...state.sheet, ...sheetsById[sheetId] };
  return state;
}

function montarMesa(state) {
  const listeners = {};
  const host = { dataset: {}, innerHTML: "", addEventListener: (t, fn) => { listeners[t] = fn; }, querySelector: () => null };
  wireDungeonView(host, { screen: "mesa", state });
  return listeners;
}

test("quem fala: com a ficha de um jogador ativa, o seletor do Mestre abre em Mestre e diz de quem é a ficha", () => {
  const html = renderChronicleColumn(mestreComFicha("ficha-lyra"));
  assert.match(html, /<option value="gm" selected>Mestre<\/option>/);
  assert.match(html, /<option value="sheet">Lyra \(ficha de jogador\)<\/option>/);
  const propria = renderChronicleColumn(mestreComFicha("ficha-kael"));
  assert.match(propria, /<option value="sheet" selected>Kael<\/option>/, "ficha do próprio Mestre continua o padrão");
});

/** Envia a frase pelo formulário com o "Quem fala" que a tela mostra escolhido, sem o Mestre mexer no seletor. */
function enviarSemMexerNoSeletor(state, texto) {
  state._dungeonPrefsApplied = true;
  const listeners = montarMesa(state);
  const escolhido = renderChronicleColumn(state).match(/<option value="(gm|sheet)" selected>/)?.[1] || "sheet";
  const campos = { "#dungeon-action-input": { value: texto }, "[name=actionAuthor]": { value: escolhido } };
  listeners.submit({ target: { dataset: { dungeon: "action-form" }, querySelector: (sel) => campos[sel] || null }, preventDefault: () => {} });
  return state.chronicle.at(-1);
}

test("quem fala: a narração do Mestre com a ficha da Bia ativa sai como Mestre, não como Lyra; com a ficha dele, como a ficha", () => {
  globalThis.localStorage?.clear?.();
  const narracao = enviarSemMexerNoSeletor(mestreComFicha("ficha-lyra"), RUGIDO);
  assert.equal(narracao.speaker, "Mestre");
  assert.equal(narracao.badge, "Fala do Mestre");
  globalThis.localStorage?.clear?.();
  assert.equal(enviarSemMexerNoSeletor(mestreComFicha("ficha-kael"), "Kael empurra a porta.").speaker, "Kael");
});

test("quem fala: escolher a Lyra vale para a Lyra; outra ficha de jogador volta a abrir em Mestre", () => {
  globalThis.localStorage?.clear?.();
  const lyra = mestreComFicha("ficha-lyra");
  lyra._dungeonPrefsApplied = true;
  montarMesa(lyra).change({ target: { name: "actionAuthor", value: "sheet", dataset: {} } });
  assert.match(renderChronicleColumn(lyra), /<option value="sheet" selected>Lyra \(ficha de jogador\)<\/option>/);
  const tor = mestreComFicha("ficha-tor");
  Object.assign(tor, { actionAuthor: lyra.actionAuthor, actionAuthorSheetId: lyra.actionAuthorSheetId });
  assert.match(renderChronicleColumn(tor), /<option value="gm" selected>Mestre<\/option>/);
});

test("quem fala: a escolha do Mestre fica guardada no aparelho e volta depois do F5", () => {
  globalThis.localStorage?.clear?.();
  saveDungeonPrefs({ viewerRole: "gm" });
  const antes = mestreComFicha("ficha-kael");
  montarMesa(antes).change({ target: { name: "actionAuthor", value: "gm", dataset: {} } });
  const depois = mestreComFicha("ficha-kael");
  montarMesa(depois);
  assert.equal(depois.viewerRole, "gm");
  assert.match(renderChronicleColumn(depois), /<option value="gm" selected>Mestre<\/option>/);
});
