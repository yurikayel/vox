/**
 * @file Trocar de ficha: o endereço `#/dungeon/ficha/<id>` decide a ficha aberta (também depois de recarregar), o Grupo e o
 * Grimório levam a cada ficha, e a mudança grava na ficha mostrada. Na mesa de outra pessoa, a ficha alheia abre só como
 * resumo, sem botão que grave. O que ficou pela metade numa ficha não aparece em outra.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { projectCharacterPools } from "../client/js/rpg-sheet-and-lore.js";
import { ACTION_HANDLERS } from "../client/js/dungeon/dungeon-controller-actions.js";
import { renderDungeonView, wireDungeonView } from "../client/js/dungeon/dungeon-controller.js";
import { addCustomSheetAction, bootstrapDungeonPersistence, createAndSelectCampaign } from "../client/js/dungeon/dungeon-persistence.js";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { dispatchCampaignOp, hydrateStateFromCampaign } from "../client/js/dungeon/dungeon-sync-bridge.js";
import { renderPartyPanel } from "../client/js/dungeon/screen-party-panels.js";
import { finishQuick } from "../client/js/dungeon/sheet-wizard.js";
import { openWizard, runWizardOp } from "../client/js/dungeon/sheet-wizard-actions.js";
import { renderWizard } from "../client/js/dungeon/sheet-wizard-view.js";
import { ensureSheetMeta } from "../client/js/dungeon/vtt-schema.js";
import { sheetToMarkdown } from "../client/js/dungeon/obsidian-bridge.js";
import { tokenHp } from "../client/js/dungeon/token-ficha.js";
import { projectSheetsForPlayer } from "../client/js/dungeon/vtt-sheet-projection.js";
import { createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";
import { waitUntil } from "./helpers/wait-until.js";

const titulo = (html) => /<h1[^>]*>([^<]*)<\/h1>/.exec(html)?.[1];
const rota = (id) => `#/dungeon/ficha/${encodeURIComponent(id)}`;
const abre = (state, charId) => renderDungeonView({ screen: "ficha", charId, state });
const historico = (sheet) => (sheet.delta_ledger || []).length;
const vida = (sheet) => projectCharacterPools(sheet.pools_base, sheet.delta_ledger).pools.hp_current;

/** Campanha salva com Lyra, Nina e Bento, criadas nesta ordem; `ids` por nome. */
async function tresFichas() {
  const store = createVttStore(createMemoryVttBackend());
  const state = createDungeonSessionState({ campaignId: "", syncPeer: null });
  await createAndSelectCampaign(state, "Vila", { store });
  const ids = {};
  for (const nome of ["Lyra", "Nina", "Bento"]) {
    assert.equal((await finishQuick(state, nome, { store, systemId: "5e" })).ok, true);
    ids[nome] = Object.values(state.campaignDoc.sheetsById).find((s) => s.attributes_lww.name === nome).character_id;
  }
  return { store, state, ids };
}

/** Página recarregada: sessão nova que nasce no endereço da ficha e lê o disco. */
async function recarrega(store, charId) {
  const state = createDungeonSessionState({ campaignId: "", syncPeer: null });
  abre(state, charId);
  await bootstrapDungeonPersistence(state, store);
  return state;
}

test("o endereço decide a ficha aberta, não a última criada", async () => {
  const { state, ids } = await tresFichas();
  for (const nome of ["Nina", "Lyra", "Bento"]) {
    assert.equal(titulo(abre(state, ids[nome])), nome);
    assert.equal(state.sheet.character_id, ids[nome], "a ficha de onde a tela grava é a mostrada");
  }
});

test("três fichas, −1 Vida em cada uma, recarregar: cada histórico tem só a sua", async () => {
  const { store, state, ids } = await tresFichas();
  const antes = Object.fromEntries(Object.entries(ids).map(([n, id]) => [n, vida(state.campaignDoc.sheetsById[id])]));
  for (const nome of ["Lyra", "Nina", "Bento"]) {
    abre(state, ids[nome]);
    await ACTION_HANDLERS["hp-minus"](state, null, null, { store });
  }
  for (const [nome, id] of Object.entries(ids)) {
    const depois = await recarrega(store, id);
    assert.equal(titulo(renderDungeonView({ screen: "ficha", state: depois })), nome);
    assert.equal(historico(depois.sheet), 1, `${nome}: uma mudança`);
    assert.equal(vida(depois.sheet), antes[nome] - 1, `${nome}: menos 1 de Vida`);
  }
});

test("item, ação e descanso gravam na ficha do endereço", async () => {
  const { store, state, ids } = await tresFichas();
  abre(state, ids.Nina);
  await addCustomSheetAction(state, { label: "Adaga", roll: "1d20" }, { store });
  await dispatchCampaignOp(state, "INVENTORY_MUTATE", { sheetId: state.sheet.character_id, kind: "add", label: "Corda" }, { store });
  const doc = await store.loadCampaign(state.campaignId);
  const com = Object.values(doc.sheetsById).filter((s) => JSON.stringify(s).includes("Adaga") || JSON.stringify(s).includes("Corda"));
  assert.deepEqual(com.map((s) => s.character_id), [ids.Nina]);
});

test("uma jogada que chega da mesa não troca a ficha aberta", async () => {
  const { state, ids } = await tresFichas();
  abre(state, ids.Nina);
  hydrateStateFromCampaign(state, { ...state.campaignDoc, activeSheetId: ids.Bento });
  assert.equal(state.sheet.character_id, ids.Nina);
});

test("criar uma ficha abre a nova, mesmo com outra no endereço", async () => {
  const { store, state, ids } = await tresFichas();
  abre(state, ids.Nina);
  await finishQuick(state, "Davi", { store, systemId: "5e" });
  assert.equal(state.sheet.name, "Davi");
});

test("ficha nova que não gravou não troca a aberta", async () => {
  const { state, ids } = await tresFichas();
  abre(state, ids.Nina);
  const cheio = { appendOp: async () => { throw new Error("disco cheio"); } };
  await assert.rejects(finishQuick(state, "Davi", { store: cheio, systemId: "5e" }));
  hydrateStateFromCampaign(state, state.campaignDoc);
  assert.equal(state.sheet.name, "Nina");
});

test("recarregar abre a campanha que tem a ficha do endereço, não a mais recente", async () => {
  const { store, state, ids } = await tresFichas();
  const vila = state.campaignId;
  await createAndSelectCampaign(state, "Outra", { store });
  const depois = await recarrega(store, ids.Nina);
  assert.equal(depois.campaignId, vila);
  assert.equal(depois.sheet.name, "Nina");
});

test("endereço de ficha que não existe: a tela diz e mostra uma da campanha", async () => {
  const { state } = await tresFichas();
  const html = abre(state, "ficha-apagada");
  assert.equal(titulo(html), "Bento");
  assert.match(html, /Essa ficha não está nesta campanha/);
  assert.equal(state.sheet.char_id, state.sheet.character_id, "o endereço errado não vira o id da ficha mostrada");
});

test("antes de ler o disco, o endereço de outra ficha não mostra a de exemplo", () => {
  const state = createDungeonSessionState({ campaignId: "", syncPeer: null });
  const html = abre(state, "nina-1");
  assert.match(html, /Abrindo a ficha/);
  assert.doesNotMatch(html, /data-dungeon="hp-minus"/);
});

test("com a tela montada, a barra de endereço acompanha a ficha criada", async () => {
  const { store, state, ids } = await tresFichas();
  const guarda = { location: globalThis.location, history: globalThis.history };
  globalThis.location = { hash: rota(ids.Nina), pathname: "/", search: "" };
  globalThis.history = { state: null, replaceState: (_s, _t, url) => { globalThis.location.hash = url.slice(url.indexOf("#")); } };
  try {
    const host = { dataset: {}, innerHTML: "", isConnected: true, addEventListener() {}, querySelector: () => null, ownerDocument: { querySelector: () => null } };
    const desmonta = wireDungeonView(host, { screen: "ficha", charId: ids.Nina, state, store });
    state._onSyncUpdate();
    assert.equal(titulo(host.innerHTML), "Nina");
    await finishQuick(state, "Davi", { store, systemId: "5e" });
    state._onSyncUpdate();
    assert.equal(titulo(host.innerHTML), "Davi");
    assert.ok(await waitUntil(() => globalThis.location.hash === rota(state.sheet.character_id), 1000), globalThis.location.hash);
    desmonta();
  } finally {
    Object.assign(globalThis, guarda);
  }
});

test("o Grupo e o Grimório têm um link para cada ficha", async () => {
  const { state, ids } = await tresFichas();
  const grimorio = abre(state, ids.Nina);
  for (const id of Object.values(ids)) {
    assert.ok(renderPartyPanel(state).includes(`href="${rota(id)}"`), "Grupo");
    assert.ok(/<nav[^>]*aria-label="Fichas da campanha"[\s\S]*?<\/nav>/.exec(grimorio)[0].includes(`href="${rota(id)}"`), "Grimório");
  }
  assert.match(grimorio, new RegExp(`href="${rota(ids.Nina)}"[^>]*aria-current="page"[^>]*>Nina<`));
});

test("com uma ficha só, o Grimório não mostra a lista", () => {
  const state = createDungeonSessionState({});
  assert.doesNotMatch(renderDungeonView({ screen: "ficha", state }), /Fichas da campanha/);
});

test("o que ficou pela metade numa ficha não aparece em outra", async () => {
  const { state, ids } = await tresFichas();
  abre(state, ids.Nina);
  Object.assign(state, {
    levelUpOpen: true, voxcharLink: { reason: "Motivo de Nina" }, voxcharOver: { armed: true, pending: { name: "Arquivo de Nina" } },
    sheetEditIssues: [{ field: "name", message: "Aviso de Nina" }], sheetEditDraft: { name: "Rascunho de Nina", sheetId: ids.Nina },
    actionFormIssue: { message: "Erro de Nina", fields: ["label"] },
  });
  const bento = abre(state, ids.Bento);
  for (const resto of ["Motivo de Nina", "Arquivo de Nina", "Aviso de Nina", "Rascunho de Nina", "Erro de Nina", "Confirmar Nível"]) assert.ok(!bento.includes(resto), resto);
  assert.ok(abre(state, ids.Nina).includes("Rascunho de Nina"), "de volta a Nina, o que foi digitado continua lá");
});

test("a mochila vazia de uma ficha não herda os itens da anterior", async () => {
  const { state, ids } = await tresFichas();
  abre(state, ids.Nina);
  state.sheet.inventory = ["Espada de Nina"];
  abre(state, ids.Bento);
  assert.ok(!JSON.stringify(state.sheet).includes("Espada de Nina"));
});

/** Jogador na mesa de outra pessoa: "Lia" é dele; de Lyra ele só recebe nome e CA. */
function jogador(sheets = {}) {
  const state = createDungeonSessionState({ campaignId: "m1", syncPeer: null });
  Object.assign(state, { joinMode: "p2p_player", viewerRole: "player", vttKeypair: { routeId: "eu" }, persistenceReady: true });
  const ficha = (id, name, extra = {}) => ({ character_id: id, campaign_id: "m1", attributes_lww: { name, armor_class: 15 }, ...extra });
  const completa = { schema_version: 1, owner_pubkey_p256: "eu", pools_base: { hp_max: 10 }, delta_ledger: [] };
  return hydrateStateFromCampaign(state, {
    id: "m1", name: "Mesa", activeSheetId: "lyra", scenesById: {}, notesById: {}, rolls: [], chronicle: [],
    sheetsById: { lyra: ficha("lyra", "Lyra"), ...(sheets.semPropria ? {} : { lia: ficha("lia", "Lia", completa), leo: ficha("leo", "Leo", completa) }) },
  });
}

test("jogador com duas fichas próprias abre cada uma pelo endereço", () => {
  const state = jogador();
  assert.equal(titulo(abre(state, "leo")), "Leo");
  assert.equal(state.sheet.character_id, "leo");
  assert.equal(titulo(abre(state, "lia")), "Lia");
});

test("jogador no endereço da ficha de outra pessoa vê só o resumo, sem botão que grave", () => {
  const state = jogador();
  const html = abre(state, "lyra");
  assert.equal(titulo(html), "Lyra");
  assert.match(html, /CA 15/);
  assert.match(html, /de outra pessoa da mesa/);
  assert.doesNotMatch(html, /data-dungeon="(hp-minus|hp-plus|level-up-open|edit-sheet-form|add-action-form|roll-ability)"/);
  assert.equal(state.sheet.character_id, "lia", "o que ele fizer no Mapa continua na ficha dele");
});

test("a ficha alheia chega ao jogador com o nome e a CA dela, sem Vida inventada", () => {
  const nina = ensureSheetMeta({ character_id: "nina", name: "Nina" });
  Object.assign(nina.attributes_lww, { armor_class: 17 });
  const cena = { floors: [], tokens: [{ tokenId: "t", sheetId: "nina", layer: "player", x: 1, y: 1 }] };
  const recebida = ensureSheetMeta(projectSheetsForPlayer({ sheetsById: { nina }, scenesById: { c: cena }, activeSceneId: "c" }, "eu").sheetsById.nina);
  assert.deepEqual([recebida.attributes_lww.name, recebida.attributes_lww.armor_class], ["Nina", 17]);
  assert.equal(recebida.pools_base, undefined, "a Vida dela vem do token, se o Mestre deixar");
  const md = sheetToMarkdown(recebida);
  assert.match(md, /# Nina/);
  assert.doesNotMatch(md, /hp_max/, "a exportação do jogador não inventa a Vida que ele não recebeu");
  assert.doesNotMatch(md, /undefined/);
  assert.deepEqual(tokenHp({ hpCurrent: 7, hpMax: 9 }, recebida), { hpCurrent: 7, hpMax: 9 }, "no mapa vale a Vida do token");
});

test("jogador sem ficha própria não recebe os botões da ficha do Mestre", () => {
  const html = renderDungeonView({ screen: "ficha", state: jogador({ semPropria: true }) });
  assert.equal(titulo(html), "Lyra");
  assert.doesNotMatch(html, /data-dungeon="hp-minus"/);
  assert.match(html, /data-dungeon="wizard-open"/, "criar a própria continua à mão");
});

test("jogador no endereço de ficha que ele não recebe: nada dela aparece", () => {
  const html = abre(jogador(), "vilao-secreto");
  assert.equal(titulo(html), "Lia");
  assert.ok(!html.includes("vilao-secreto"));
});

test("'Do aparelho' sem outra campanha não nega as fichas desta", async () => {
  const { store, state } = await tresFichas();
  await openWizard(state);
  await runWizardOp("wizard-mode", state, { dataset: { mode: "device" } }, {}, { store });
  const html = renderWizard(state.sheetWizard);
  assert.doesNotMatch(html, /Nenhuma ficha guardada neste aparelho/);
  assert.match(html, /Nenhuma ficha em outra campanha deste aparelho/);
});

test("o cabeçalho só diz 'guardada neste aparelho' quando está", async () => {
  const { state } = await tresFichas();
  assert.match(renderDungeonView({ screen: "ficha", state }), /Ficha guardada neste aparelho/);
  const solta = renderDungeonView({ screen: "ficha", state: createDungeonSessionState({}) });
  assert.doesNotMatch(solta, /Ficha guardada neste aparelho/);
  assert.match(solta, /Ficha só nesta tela/);
  assert.match(renderDungeonView({ screen: "ficha", state: jogador() }), /Ficha guardada na mesa do Mestre/);
});
