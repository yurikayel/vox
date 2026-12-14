/**
 * @file D8: o Mestre cria, edita e apaga nota pela tela (formulário no painel de notas), sem importar arquivo. A nota
 * "Só o Mestre vê" não chega ao jogador: nem no painel de notas, nem nos anexos da Mesa, nem na cópia da campanha que
 * segue para o aparelho dele. Apagar pede confirmação e só o Mestre pode.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { ACTION_HANDLERS, dispatchDungeonFormSubmit, SUBMIT_FORMS } from "../client/js/dungeon/dungeon-controller-actions.js";
import { renderHandoutViewer, renderNotesPanel } from "../client/js/dungeon/screen-notes.js";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { hydrateStateFromCampaign } from "../client/js/dungeon/dungeon-sync-bridge.js";
import { createCampaign, createNoteDoc, createVttOp } from "../client/js/dungeon/vtt-schema.js";
import { isAuthorizedVttOp, projectStateForPlayer, reduceCampaign } from "../client/js/dungeon/vtt-reducer.js";
import { createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";

const GM = "vx_gm";
const PLAYER = "vx_jogador";

async function gmSession(notes = []) {
  const store = createVttStore(createMemoryVttBackend());
  const camp = createCampaign({ id: "camp-d8", name: "Mesa", gmRouteId: GM });
  const notesById = Object.fromEntries(notes.map((n) => [n.id, n]));
  const saved = await store.saveCampaign({ ...camp, notesById });
  const state = createDungeonSessionState({ viewerRole: "gm", campaignId: saved.id, syncPeer: null });
  state.vttKeypair = { routeId: GM };
  hydrateStateFromCampaign(state, saved);
  return { state, store };
}

/** Formulário de mentira: `[name=x]` devolve o campo; a escolha de quem vê é o rádio marcado. */
const noteForm = ({ title = "", text = "", who = "gm_only" } = {}, dataset = {}) => ({
  dataset,
  querySelector: (sel) => ({
    "[name=noteTitle]": { value: title },
    "[name=noteText]": { value: text },
    "[name=noteVisibility]:checked": { value: who },
  })[sel] ?? null,
});
const ctx = (store) => ({ viewOpts: { store }, redraw() {}, settle: (p) => p });
const click = (state, action, dataset, store) => ACTION_HANDLERS[action](state, { dataset }, null, { store });
const asPlayer = (state) => ({ ...state, viewerRole: "player" });

test("o formulário de nota está registrado e só aparece para o Mestre com campanha aberta", async () => {
  const { state } = await gmSession();
  assert.ok(SUBMIT_FORMS.has("note-form"));
  assert.match(renderNotesPanel(state), /data-dungeon="note-form"/);
  assert.match(renderNotesPanel(state), /name="noteVisibility" value="gm_only" checked/, "nota nova nasce só do Mestre");
  assert.doesNotMatch(renderNotesPanel(asPlayer(state)), /data-dungeon="note-form"/);
  assert.doesNotMatch(renderNotesPanel({ ...state, campaignId: "" }), /data-dungeon="note-form"/);
});

test("nota secreta e nota pública: o jogador vê só a pública", async () => {
  const { state, store } = await gmSession();
  await dispatchDungeonFormSubmit("note-form", state, noteForm({ title: "Traidor", text: "O ferreiro trabalha para o culto.", who: "gm_only" }), ctx(store));
  await dispatchDungeonFormSubmit("note-form", state, noteForm({ title: "Cartaz da vila", text: "Procura-se o lobo.", who: "shared" }), ctx(store));
  const notes = Object.values(state.campaignDoc.notesById);
  assert.equal(notes.length, 2);
  assert.notEqual(notes[0].id, notes[1].id);
  const saved = await store.loadCampaign(state.campaignId);
  assert.equal(Object.keys(saved.notesById).length, 2, "as notas ficam guardadas na campanha");

  const gmView = renderNotesPanel(state);
  assert.match(gmView, /Traidor/);
  assert.match(gmView, /Cartaz da vila/);
  for (const html of [renderNotesPanel(asPlayer(state)), renderHandoutViewer(asPlayer(state))]) {
    assert.match(html, /Cartaz da vila/);
    assert.doesNotMatch(html, /Traidor|ferreiro/);
  }
  const copy = JSON.stringify(projectStateForPlayer(saved, "player", PLAYER));
  assert.match(copy, /Procura-se o lobo/);
  assert.doesNotMatch(copy, /Traidor|ferreiro/);
});

test("nota sem nome não entra e o erro aparece sob o campo", async () => {
  const { state, store } = await gmSession();
  await dispatchDungeonFormSubmit("note-form", state, noteForm({ title: "  ", text: "sem nome" }), ctx(store));
  assert.equal(Object.keys(state.campaignDoc.notesById).length, 0);
  assert.match(renderNotesPanel(state), /aria-invalid="true"/);
  assert.match(renderNotesPanel(state), /Dê um nome para a nota\./);
  assert.match(renderNotesPanel(state), />sem nome<\/textarea>/, "o texto digitado volta no formulário");
});

test("editar muda o texto e quem vê, sem perder o segredo nem o alfinete da nota importada", async () => {
  const imported = createNoteDoc({ id: "altar", title: "Altar", publicMarkdown: "Runas frias.", gmSecretMarkdown: "Abre com sangue.", visibility: "shared", pin: { sceneId: "s", x: 2, y: 3 } });
  const { state, store } = await gmSession([imported]);
  await click(state, "note-edit", { noteId: "altar" }, store);
  const form = renderNotesPanel(state);
  assert.match(form, /data-dungeon="note-form" data-note-id="altar"/);
  assert.match(form, /value="Altar"/);
  assert.match(form, />Runas frias\.<\/textarea>/);
  await dispatchDungeonFormSubmit("note-form", state, noteForm({ title: "Altar", text: "Runas quentes.", who: "gm_only" }, { noteId: "altar" }), ctx(store));
  const note = state.campaignDoc.notesById.altar;
  assert.equal(Object.keys(state.campaignDoc.notesById).length, 1);
  assert.equal(note.publicMarkdown, "Runas quentes.");
  assert.equal(note.visibility, "gm_only");
  assert.equal(note.gmSecretMarkdown, "Abre com sangue.");
  assert.equal(note.pin.x, 2);
  assert.doesNotMatch(renderNotesPanel(state), /data-dungeon="note-form" data-note-id=/, "depois de salvar, o formulário volta a ser de nota nova");
});

test("apagar pede confirmação; cancelar mantém; confirmar tira da campanha guardada", async () => {
  const { state, store } = await gmSession([createNoteDoc({ id: "pista", title: "Pista", publicMarkdown: "x", visibility: "gm_only" })]);
  await click(state, "note-arm-delete", { noteId: "pista" }, store);
  assert.match(renderNotesPanel(state), /data-dungeon="note-delete" data-note-id="pista"/);
  await click(state, "note-cancel-delete", {}, store);
  assert.doesNotMatch(renderNotesPanel(state), /data-dungeon="note-delete"/);
  assert.ok(state.campaignDoc.notesById.pista);
  await click(state, "note-arm-delete", { noteId: "pista" }, store);
  await click(state, "note-delete", { noteId: "pista" }, store);
  assert.equal(state.campaignDoc.notesById.pista, undefined);
  assert.equal((await store.loadCampaign(state.campaignId)).notesById.pista, undefined);
  assert.doesNotMatch(renderNotesPanel(state), />Pista</);
});

test("só o Mestre apaga nota (NOTE_REMOVE)", () => {
  const camp = { ...createCampaign({ id: "c", gmRouteId: GM }), notesById: { n: createNoteDoc({ id: "n", title: "N" }) } };
  const byPlayer = createVttOp({ type: "NOTE_REMOVE", actor: PLAYER, lamport: 2, payload: { noteId: "n" } });
  assert.equal(isAuthorizedVttOp(camp, byPlayer), false);
  assert.ok(reduceCampaign(camp, byPlayer).notesById.n);
  const byGm = createVttOp({ type: "NOTE_REMOVE", actor: GM, lamport: 2, payload: { noteId: "n" } });
  assert.equal(reduceCampaign(camp, byGm).notesById.n, undefined);
});
