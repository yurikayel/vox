/**
 * @file D8, segunda volta: o formulário de nota do Mestre funciona sem rede (as ações moram em `screen-notes.js`, que já
 * está no precache da Mesa, com o corte do segredo `%%...%%`), não perde o que o Mestre digitou quando a tela é redesenhada por uma jogada que chega (nome, texto e a chave "Mostrar para a mesa"
 * ficam como estavam), avisa o aparelho do jogador quando uma nota da mesa toda passa a ser só do Mestre, e aparece no
 * Escudo do Mestre mesmo antes da primeira nota.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readSwList, requiredAssets } from "../scripts/shell-closure-lib.mjs";
import { renderDungeonView, wireDungeonView } from "../client/js/dungeon/dungeon-controller.js";
import { ACTION_HANDLERS, dispatchDungeonFormSubmit } from "../client/js/dungeon/dungeon-controller-actions.js";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { hydrateStateFromCampaign } from "../client/js/dungeon/dungeon-sync-bridge.js";
import { createCampaign, createNoteDoc } from "../client/js/dungeon/vtt-schema.js";
import { reduceCampaign } from "../client/js/dungeon/vtt-reducer.js";
import { filterOpForPlayer } from "../client/js/dungeon/vtt-sync.js";
import { createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";
import { drainMicrotasks } from "./helpers/wait-until.js";

const GM = "vx_gm";
const PLAYER = "vx_jogador";
const clientRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "client");

async function gmSession(notes = []) {
  const backend = createMemoryVttBackend();
  const store = createVttStore(backend);
  const camp = createCampaign({ id: "camp-d8b", name: "Mesa", gmRouteId: GM });
  const saved = await store.saveCampaign({ ...camp, notesById: Object.fromEntries(notes.map((n) => [n.id, n])) });
  const state = createDungeonSessionState({ viewerRole: "gm", campaignId: saved.id, syncPeer: null });
  state.vttKeypair = { routeId: GM };
  hydrateStateFromCampaign(state, saved);
  return { state, store, backend, saved };
}

/** Formulário de mentira: `[name=x]` devolve o campo; a chave ligada vale "shared". */
const noteForm = ({ title = "", text = "", who = "gm_only" } = {}, dataset = {}) => ({
  dataset,
  querySelector: (sel) => ({
    "[name=noteTitle]": { value: title },
    "[name=noteText]": { value: text },
    "[name=noteVisibility]:checked": { value: who },
  })[sel] ?? null,
});
const ctx = (store) => ({ viewOpts: { store }, redraw() {}, settle: (p) => p });
const formHtml = (html) => /<form class="sv-nota-form"[\s\S]*?<\/form>/.exec(html)?.[0] ?? "";

/** Liga a tela do Mestre num contêiner de mentira e devolve os ouvintes e o contêiner. */
async function wiredDm(state, store) {
  const listeners = {};
  const container = { dataset: {}, innerHTML: "", addEventListener: (t, fn) => { listeners[t] = fn; }, querySelector: () => null, querySelectorAll: () => [] };
  wireDungeonView(container, { screen: "mestre", state, store });
  await drainMicrotasks(300);
  return { listeners, container };
}

/** Digitar num campo do formulário de nota: o alvo do evento fica dentro do formulário. */
function typeInto(listeners, name, form) {
  const target = { name, value: "", closest: (sel) => (sel.includes("note-form") ? form : null) };
  listeners.input({ target });
}

test("sem rede: as ações de nota moram num módulo do precache da Mesa, e o corte do segredo também está no precache", () => {
  const { modules } = requiredAssets(clientRoot);
  const shell = new Set(readSwList(fs.readFileSync(path.join(clientRoot, "sw.js"), "utf8"), "SHELL_ASSETS"));
  assert.ok(modules.includes("./js/dungeon/screen-notes.js"), "o módulo das ações está no fechamento estático da Mesa");
  assert.ok(shell.has("./js/dungeon/screen-notes.js"), "salvar, editar, apagar e cancelar não podem depender da rede");
  assert.ok(modules.includes("./js/dungeon/dungeon-form-values.js"), "o corte de %%...%% está no fechamento estático");
  assert.ok(shell.has("./js/dungeon/dungeon-form-values.js"), "e também no precache");
  assert.ok(shell.has("./js/dungeon/obsidian-bridge.js"), "importar e exportar também funcionam sem rede");
});

test("nota nova: uma jogada que redesenha a tela no meio da escrita não apaga nome nem muda quem vê", async () => {
  const { state, store } = await gmSession();
  const { listeners, container } = await wiredDm(state, store);
  typeInto(listeners, "noteText", noteForm({ title: "Traidor", text: "O ferreiro trabalha", who: "shared" }));
  state._onSyncUpdate();
  const form = formHtml(container.innerHTML);
  assert.match(form, /name="noteTitle"[^>]*value="Traidor"/, "o nome digitado continua");
  assert.match(form, />O ferreiro trabalha<\/textarea>/, "o texto digitado continua");
  assert.match(form, /value="shared" checked/, "quem vê continua como o Mestre marcou");
});

test("editar: o redesenho mantém o texto novo e a chave desligada; cancelar descarta o rascunho", async () => {
  const cartaz = createNoteDoc({ id: "cartaz", title: "Cartaz", publicMarkdown: "Procura-se o lobo.", visibility: "shared" });
  const { state, store } = await gmSession([cartaz]);
  const { listeners, container } = await wiredDm(state, store);
  await ACTION_HANDLERS["note-edit"]?.(state, { dataset: { noteId: "cartaz" } }, null, { store });
  typeInto(listeners, "noteVisibility", noteForm({ title: "Cartaz", text: "O lobo é o prefeito.", who: "gm_only" }, { noteId: "cartaz" }));
  state._onSyncUpdate();
  const form = formHtml(container.innerHTML);
  assert.match(form, /data-note-id="cartaz"/, "segue em edição");
  assert.match(form, />O lobo é o prefeito\.<\/textarea>/, "o texto em edição não volta ao guardado");
  assert.match(form, /name="noteVisibility" value="shared" \/>/, "a chave não volta a ligar sozinha");
  assert.doesNotMatch(form, /value="shared" checked/);
  await ACTION_HANDLERS["note-cancel"]?.(state, { dataset: {} }, null, { store });
  assert.equal(state.noteDraft, null, "cancelar descarta o rascunho");
  const fresh = formHtml(renderDungeonView({ screen: "mestre", state }));
  assert.doesNotMatch(fresh, /data-note-id=|prefeito/, "volta o formulário de nota nova, vazio");
  assert.match(fresh, /name="noteVisibility" value="shared" \/>/);
});

test("digitar fora do formulário de nota não cria rascunho de nota", async () => {
  const { state, store } = await gmSession();
  const { listeners } = await wiredDm(state, store);
  listeners.input({ target: { name: "itemQty", value: "2", closest: () => null } });
  assert.ok(!state.noteDraft, "sem rascunho");
});

test("nota da mesa toda que passa a ser só do Mestre: o aparelho do jogador é avisado e o texto novo não vai", async () => {
  const cartaz = createNoteDoc({ id: "cartaz", title: "Cartaz", publicMarkdown: "Procura-se o lobo.", visibility: "shared" });
  const { state, store, backend, saved } = await gmSession([cartaz]);
  const before = (await backend.getOpsByCampaign(saved.id)).length;
  await dispatchDungeonFormSubmit("note-form", state, noteForm({ title: "Cartaz", text: "O lobo é o prefeito.", who: "gm_only" }, { noteId: "cartaz" }), ctx(store));
  const ops = (await backend.getOpsByCampaign(saved.id)).slice(before).map((row) => row.op).sort((a, b) => a.lamport - b.lamport);
  let campaign = saved;
  const sent = ops.map((op) => {
    campaign = reduceCampaign(campaign, op);
    return filterOpForPlayer(campaign, op, PLAYER);
  });
  assert.ok(sent.some((out) => out?.refreshSnapshot), "o jogador recebe a cópia nova, sem a nota");
  assert.doesNotMatch(JSON.stringify(sent), /prefeito/, "o texto novo não sai para o jogador");
  assert.equal(state.campaignDoc.notesById.cartaz.visibility, "gm_only");
  assert.equal(state.campaignDoc.notesById.cartaz.publicMarkdown, "O lobo é o prefeito.");
});

test("Escudo do Mestre sem nenhuma nota: o formulário de nota nova já aparece", async () => {
  const { state } = await gmSession();
  assert.match(renderDungeonView({ screen: "mestre", state }), /data-dungeon="note-form"/);
  assert.doesNotMatch(renderDungeonView({ screen: "mestre", state: { ...state, campaignId: "" } }), /data-dungeon="note-form"/);
});

/** Aviso de versão nova de mentira: guarda quem se registrou e responde o que se perde, visto de uma página. */
function fakeUpdate(t, hash) {
  const keepers = new Map();
  const before = { location: Object.getOwnPropertyDescriptor(globalThis, "location"), voxUpdate: globalThis.voxUpdate };
  Object.defineProperty(globalThis, "location", { value: { hash }, configurable: true, writable: true });
  globalThis.voxUpdate = { keepsDraft: (key, find) => keepers.set(key, find) };
  t.after(() => {
    if (before.location) Object.defineProperty(globalThis, "location", before.location);
    else delete globalThis.location;
    globalThis.voxUpdate = before.voxUpdate;
  });
  return { keepers, lostFrom: (here) => keepers.get("nota")?.(here) ?? null };
}

const NOTE_PAGE = "#/dungeon/mestre/camp-d8b";
const LOST_NOTE = { what: "a nota que estava escrevendo", href: NOTE_PAGE };

test("versão nova: a nota em escrita é avisada a partir de outra tela, e deixa de ser ao cancelar ou salvar", async (t) => {
  const { state, store } = await gmSession();
  const { listeners } = await wiredDm(state, store);
  const { lostFrom } = fakeUpdate(t, NOTE_PAGE);
  const draft = noteForm({ title: "Traidor", text: "O ferreiro trabalha" });
  assert.equal(lostFrom("#/feed"), null, "sem escrever, nada se perde");

  typeInto(listeners, "noteText", draft);
  globalThis.location.hash = "#/feed";
  assert.deepEqual(lostFrom("#/feed"), LOST_NOTE, "de outra tela, avisa e aponta a página da nota");
  assert.equal(lostFrom(NOTE_PAGE), null, "na própria página o campo à mostra já conta");
  assert.doesNotMatch(JSON.stringify(lostFrom("#/feed")), /Traidor|ferreiro/, "o aviso não leva o texto da nota");
  await ACTION_HANDLERS["note-cancel"]?.(state, { dataset: {} }, null, { store });
  assert.equal(lostFrom("#/feed"), null, "cancelada, não há o que perder");

  globalThis.location.hash = NOTE_PAGE;
  typeInto(listeners, "noteText", draft);
  await dispatchDungeonFormSubmit("note-form", state, draft, ctx(store));
  assert.equal(lostFrom("#/feed"), null, "salva, não há o que perder");
});

test("versão nova: a nota recusada no envio continua avisada", async (t) => {
  const { state, store } = await gmSession();
  const { lostFrom } = fakeUpdate(t, NOTE_PAGE);
  await dispatchDungeonFormSubmit("note-form", state, noteForm({ text: "Sem nome ainda" }), ctx(store));
  assert.ok(state.noteDraft, "o envio sem nome guarda o rascunho");
  assert.deepEqual(lostFrom("#/feed"), LOST_NOTE);
});

test("sem o aviso de versão nova, escrever a nota segue igual", async (t) => {
  const { state, store } = await gmSession();
  const { listeners } = await wiredDm(state, store);
  fakeUpdate(t, NOTE_PAGE);
  for (const voxUpdate of [undefined, {}]) {
    globalThis.voxUpdate = voxUpdate;
    typeInto(listeners, "noteText", noteForm({ title: "Traidor" }));
    assert.equal(state.noteDraft.title, "Traidor");
  }
});
