/**
 * @file Trocar de ficha: o endereço `#/dungeon/ficha/<id>` decide a ficha aberta (também depois de recarregar), o Grupo e o
 * Grimório levam a cada ficha, e a mudança grava na ficha mostrada. O que ficou pela metade numa ficha não aparece em outra. O endereço sem id mantém a ficha em
 * uso, e a campanha com a sala aberta nesta aba não cai por causa do endereço de uma ficha de outra.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { projectCharacterPools } from "../client/js/rpg-sheet-and-lore.js";
import { parseRoute } from "../client/js/app/route-parse.js";
import { ACTION_HANDLERS, dispatchDungeonFormSubmit } from "../client/js/dungeon/dungeon-controller-actions.js";
import { renderDungeonView, wireDungeonView } from "../client/js/dungeon/dungeon-controller.js";
import { addCustomSheetAction, bootstrapDungeonPersistence, createAndSelectCampaign, recordSheetActionRoll } from "../client/js/dungeon/dungeon-persistence.js";
import { createDungeonSessionState, getDungeonSession } from "../client/js/dungeon/dungeon-state.js";
import { hydrateStateFromCampaign } from "../client/js/dungeon/dungeon-sync-bridge.js";
import { renderPartyPanel } from "../client/js/dungeon/screen-party-panels.js";
import { finishQuick } from "../client/js/dungeon/sheet-wizard.js";
import { openWizard, runWizardOp } from "../client/js/dungeon/sheet-wizard-actions.js";
import { renderWizard } from "../client/js/dungeon/sheet-wizard-view.js";
import { ensureSheetMeta } from "../client/js/dungeon/vtt-schema.js";
import { createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";
import { duasCampanhasComAHospedada } from "./helpers/mesa-duas-campanhas.js";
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

test("ação, descanso longo e nível gravam na ficha do endereço", async () => {
  const { store, state, ids } = await tresFichas();
  const antes = await store.loadCampaign(state.campaignId);
  abre(state, ids.Nina);
  await addCustomSheetAction(state, { label: "Adaga", roll: "1d20" }, { store });
  await ACTION_HANDLERS["hp-minus"](state, null, null, { store });
  await ACTION_HANDLERS["rest-long"](state, null, null, { store });
  await ACTION_HANDLERS["level-up"](state, null, null, { store });
  const { sheetsById } = await store.loadCampaign(state.campaignId);
  const nina = sheetsById[ids.Nina];
  assert.ok(nina.sheet_meta.clickable_actions.some((x) => x.label === "Adaga"), "ação");
  assert.equal(vida(nina), nina.pools_base.hp_max, "descanso: Vida cheia");
  assert.equal(historico(nina), 2, "descanso: a perda e a volta");
  assert.equal(nina.attributes_lww.level, 2, "nível");
  for (const nome of ["Lyra", "Bento"]) assert.deepEqual(sheetsById[ids[nome]], antes.sheetsById[ids[nome]], `${nome} não muda`);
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

/** Memória da aba (`sessionStorage`): dura entre recargas. */
globalThis.sessionStorage = (() => {
  const dados = new Map();
  return { getItem: (k) => dados.get(k) ?? null, setItem: (k, v) => { dados.set(k, String(v)); }, removeItem: (k) => { dados.delete(k); } };
})();

/** Barra de endereço de mentira durante `fn`; `replaceState` troca o hash. */
async function comEndereco(hash, fn) {
  const guarda = { location: globalThis.location, history: globalThis.history };
  globalThis.location = { hash, pathname: "/", search: "" };
  globalThis.history = { state: null, replaceState: (_s, _t, url) => { globalThis.location.hash = url.slice(url.indexOf("#")); } };
  try { return await fn(globalThis.location); } finally { Object.assign(globalThis, guarda); }
}

/** Monta a tela que o endereço da barra pede, como a troca de rota faz; devolve o contêiner e o desmonte. */
function monta(state, opts) {
  const { screen, charId } = parseRoute();
  const host = { dataset: {}, isConnected: true, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], ownerDocument: { querySelector: () => null } };
  host.innerHTML = renderDungeonView({ screen, charId, state });
  return { host, sai: wireDungeonView(host, { screen, charId, state, ...opts }) };
}

test("o endereço sem id mantém a ficha em uso, não a Lyra de exemplo", async () => {
  const { store, state, ids } = await tresFichas();
  const { sheetsById } = state.campaignDoc;
  hydrateStateFromCampaign(state, { ...state.campaignDoc, sheetsById: { ...sheetsById, lyra: ensureSheetMeta({ character_id: "lyra", name: "Lyra de exemplo" }) } });
  abre(state, ids.Nina);
  await comEndereco("#/dungeon/ficha", (barra) => {
    const { host, sai } = monta(state, { store });
    assert.equal(titulo(host.innerHTML), "Nina");
    assert.equal(state.sheet.character_id, ids.Nina, "as mudanças gravam em Nina");
    assert.equal(barra.hash, rota(ids.Nina), "recarregar abre a mesma");
    sai();
  });
  assert.equal(titulo(abre(state, "lyra")), "Lyra de exemplo", "o endereço com id continua valendo");
});

test("'Usar como modelo' abre a ficha criada, e a mudança seguinte grava nela", async () => {
  const { exportVoxchar } = await import("../client/js/dungeon/voxchar.js");
  const { useAsTemplate } = await import("../client/js/app/screens-ficha-ver.js");
  const { bytes } = exportVoxchar(ensureSheetMeta({ character_id: "modelo", name: "Modelo", system: { id: "5e", version: 1 } }));
  const store = createVttStore(createMemoryVttBackend());
  const state = getDungeonSession(true);
  Object.assign(state, { campaignId: "", syncPeer: null });
  await createAndSelectCampaign(state, "Vila", { store });
  assert.ok(state.campaignDoc.sheetsById.lyra, "a campanha nasce com a ficha de exemplo");
  await comEndereco("#/ficha/ver", async (barra) => {
    await useAsTemplate(bytes, { textContent: "" }, { store });
    const { host, sai } = monta(state, { store });
    assert.equal(titulo(host.innerHTML), "Modelo");
    assert.equal(barra.hash, rota(state.sheet.character_id), "o endereço leva o id da ficha criada");
    await ACTION_HANDLERS["hp-minus"](state, null, null, { store });
    sai();
  });
  const { sheetsById } = await store.loadCampaign(state.campaignId);
  assert.equal(historico(sheetsById.lyra), 0, "nada caiu na de exemplo");
  assert.equal(historico(sheetsById[state.sheet.character_id]), 1);
});

test("antes de a campanha chegar, a navegação não pede a ficha de exemplo pelo id", () => {
  const html = renderDungeonView({ screen: "acampamento", state: createDungeonSessionState({ campaignId: "", syncPeer: null }) });
  assert.doesNotMatch(html, /dungeon\/ficha\/lyra/);
  assert.match(html, /href="#\/dungeon\/ficha"/);
});

test("com a sala aberta, o endereço de ficha de outra campanha não a derruba, nem ao recarregar", async () => {
  const mesa = await duasCampanhasComAHospedada();
  const { store, opts, a, b } = mesa;
  const outra = createDungeonSessionState({ campaignId: "", syncPeer: null });
  hydrateStateFromCampaign(outra, await store.loadCampaign(b));
  await finishQuick(outra, "Nina", { store, systemId: "5e" }); // B passa a ser a mais recente e a única com Nina
  const nina = outra.sheet.character_id;
  await comEndereco(rota(nina), async (barra) => {
    const { host, sai } = monta(mesa.state, opts);
    assert.match(host.innerHTML, /Essa ficha não está nesta campanha/);
    assert.equal(barra.hash, rota(mesa.state.sheet.character_id), "o endereço acompanha já ao montar");
    sai();
    barra.hash = rota(nina); // recarregar direto no endereço de Nina
    mesa.state.syncPeer?.close?.();
    const depois = createDungeonSessionState({ campaignId: "", syncPeer: null });
    const tela = monta(depois, opts);
    assert.ok(await waitUntil(() => depois.syncPeer, 1500), "a sala volta sozinha");
    assert.equal(depois.campaignId, a);
    assert.equal(barra.hash, rota(depois.sheet.character_id));
    tela.sai();
    depois.syncPeer?.close?.();
  });
});

test("quem deixou a sala recarrega na campanha da ficha do endereço", async () => {
  const { state, store, b } = await duasCampanhasComAHospedada();
  await createAndSelectCampaign(state, "Campanha C", { store });
  hydrateStateFromCampaign(state, await store.loadCampaign(b));
  await finishQuick(state, "Nina", { store, systemId: "5e" });
  const nina = state.sheet.character_id;
  await createAndSelectCampaign(state, "Campanha D", { store });
  assert.equal((await recarrega(store, nina)).campaignId, b);
});

test("trocar de ficha no meio da ação: o dano sai com o nome e os atributos de quem atacou", async () => {
  const { store, state, ids } = await tresFichas();
  abre(state, ids.Nina);
  state.sheet.attributes_lww.abilities.str = 18;
  state.sheet.sheet_meta.clickable_actions = [{ id: "adaga", label: "Adaga", roll: "1d20", damage: "1d4+@for" }];
  const troca = { ...store, appendOp: async (...args) => {
    const res = await store.appendOp(...args);
    if (args[1].type === "ROLL_RECORDED") abre(state, ids.Bento);
    return res;
  } };
  const { damage } = await recordSheetActionRoll(state, "adaga", { store: troca });
  const { chronicle } = await store.loadCampaign(state.campaignId);
  assert.deepEqual(chronicle.slice(-2).map((x) => x.speaker), ["Nina", "Nina"]);
  assert.equal(damage.total - damage.rolls.reduce((soma, r) => soma + (r.value ?? r), 0), 4, "Força 18 é +4");
});

/** Formulário Editar preenchido com nome e CA. */
function salvaEdicao(state, store, { nome, ca }) {
  const campos = { "[name=sheetName]": nome, "[name=armorClass]": ca };
  const form = { dataset: { dungeon: "edit-sheet-form" }, querySelector: (sel) => (campos[sel] === undefined ? null : { value: campos[sel] }), querySelectorAll: () => [] };
  let tarefa;
  dispatchDungeonFormSubmit("edit-sheet-form", state, form, { viewOpts: { store }, settle: (job) => { tarefa = job; } });
  return tarefa;
}

test("salvar Bento não apaga o que foi digitado em Nina", async () => {
  const { store, state, ids } = await tresFichas();
  abre(state, ids.Nina);
  await salvaEdicao(state, store, { nome: "Nina Nova", ca: "999" });
  assert.ok(abre(state, ids.Nina).includes("Nina Nova"), "recusada: o texto fica no formulário");
  abre(state, ids.Bento);
  await salvaEdicao(state, store, { nome: "Bento Bravo", ca: "14" });
  assert.equal(state.sheet.name, "Bento Bravo");
  assert.ok(abre(state, ids.Nina).includes("Nina Nova"), "de volta a Nina, o texto está lá");
  await salvaEdicao(state, store, { nome: "Nina Nova", ca: "13" });
  assert.equal(state.campaignDoc.sheetsById[ids.Nina].attributes_lww.name, "Nina Nova");
  abre(state, ids.Bento);
  abre(state, ids.Nina);
  assert.equal(state.sheetEditDraft, null, "salvou: o rascunho de Nina acabou");
});

test("a gravação de Nina que falha depois da troca não cobre o rascunho de Bento", async () => {
  const { store, state, ids } = await tresFichas();
  abre(state, ids.Nina);
  const cheio = { ...store, appendOp: async () => { abre(state, ids.Bento); throw new Error("disco cheio"); } };
  await assert.rejects(salvaEdicao(state, cheio, { nome: "Nina Nova", ca: "13" }));
  assert.ok(!renderDungeonView({ screen: "ficha", state }).includes("Nina Nova"));
  assert.ok(abre(state, ids.Nina).includes("Nina Nova"));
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
});
