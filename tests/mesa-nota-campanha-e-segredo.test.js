/**
 * @file D8, terceira volta: o formulário de nota do Mestre pertence à campanha aberta. Trocar de campanha (abrir outra,
 * criar uma nova ou apagar a aberta) descarta o rascunho, a edição, o erro e a confirmação de apagar, para o texto de
 * uma campanha não aparecer nem ser gravado em outra. E o trecho entre `%%...%%` digitado pela tela vira segredo do
 * Mestre, como na importação de `.md`: não chega ao jogador, nem na cópia da campanha nem na op que a sincronia manda.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { ACTION_HANDLERS, dispatchDungeonFormSubmit } from "../client/js/dungeon/dungeon-controller-actions.js";
import { createAndSelectCampaign, deleteSavedCampaign, openSavedCampaign } from "../client/js/dungeon/dungeon-persistence.js";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { hydrateStateFromCampaign } from "../client/js/dungeon/dungeon-sync-bridge.js";
import { buildNoteFromFields, captureNoteDraft } from "../client/js/dungeon/screen-notes.js";
import { renderNoteForm } from "../client/js/dungeon/screen-notes.js";
import { createCampaign, createNoteDoc } from "../client/js/dungeon/vtt-schema.js";
import { projectStateForPlayer, reduceCampaign } from "../client/js/dungeon/vtt-reducer.js";
import { filterOpForPlayer } from "../client/js/dungeon/vtt-sync.js";
import { createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";

const GM = "vx_gm";
const PLAYER = "vx_jogador";
const SEGREDO = "SEGREDO DE A";

const taverna = (publicMarkdown) => createNoteDoc({ id: "taverna", title: "Taverna", publicMarkdown, visibility: "gm_only" });

async function saveCamp(store, id, notes = []) {
  const camp = createCampaign({ id, name: id, gmRouteId: GM });
  return store.saveCampaign({ ...camp, notesById: Object.fromEntries(notes.map((n) => [n.id, n])) });
}

/**
 * Mestre com duas campanhas salvas, A aberta; as duas têm uma nota de id `taverna`. A chave da sala (`vttKeypair`) não
 * segue para outra campanha; o Mestre continua sendo ele em B pela identidade local do aparelho (`localActor`).
 */
async function twoCampaigns() {
  const backend = createMemoryVttBackend();
  const store = createVttStore(backend);
  const a = await saveCamp(store, "camp-a", [taverna("Taverna de A.")]);
  const b = await saveCamp(store, "camp-b", [taverna("Taverna de B.")]);
  const state = createDungeonSessionState({ viewerRole: "gm", campaignId: a.id, syncPeer: null });
  state.localActor = GM;
  state.vttKeypair = { routeId: GM };
  hydrateStateFromCampaign(state, a);
  return { state, store, backend, a, b };
}

/** Formulário de mentira: `[name=x]` devolve o campo; a chave ligada vale "shared". */
const noteForm = ({ title = "", text = "", who = "gm_only" } = {}, dataset = {}) => ({
  dataset,
  querySelector: (sel) => ({
    "[name=noteTitle]": { value: title },
    "[name=noteText]": { value: text },
    "[name=noteVisibility]:checked": { value: who },
  })[sel] ?? null,
  closest: (sel) => (sel.includes("note-form") ? noteForm({ title, text, who }, dataset) : null),
});
const ctx = (store) => ({ viewOpts: { store }, redraw() {}, settle: (p) => p });

/** O Mestre clica "Salvar nota" no formulário como a tela o mostrou (edição, texto e quem vê), só dando um nome. */
function formAsRendered(html, title) {
  const noteId = /data-note-id="([^"]*)"/.exec(html)?.[1];
  const text = /<textarea[^>]*>([^<]*)<\/textarea>/.exec(html)?.[1] ?? "";
  const who = / value="shared" checked/.test(html) ? "shared" : "gm_only";
  return noteForm({ title, text, who }, noteId ? { noteId } : {});
}

/** Na campanha A: abre a edição da taverna, digita o segredo, liga "Mostrar para a mesa", erra o envio e arma o apagar. */
async function dirtyFormInA(state, store) {
  await ACTION_HANDLERS["note-edit"](state, { dataset: { noteId: "taverna" } }, null, { store });
  captureNoteDraft(state, noteForm({ title: "Taverna", text: `${SEGREDO}: o taverneiro é espião.`, who: "shared" }, { noteId: "taverna" }));
  state.noteFormError = "Dê um nome para a nota.";
  state.notePendingDeleteId = "taverna";
}

function assertCleanForm(state, label) {
  assert.equal(state.noteEditId, "", `${label}: a edição de A não segue`);
  assert.equal(state.noteDraft, null, `${label}: o rascunho de A não segue`);
  assert.equal(state.noteFormError, "", `${label}: o erro de A não segue`);
  assert.equal(state.notePendingDeleteId, "", `${label}: a confirmação de apagar de A não segue`);
  const form = renderNoteForm(state);
  assert.doesNotMatch(form, new RegExp(SEGREDO), `${label}: o texto de A não aparece`);
  assert.doesNotMatch(form, /data-note-id=/, `${label}: volta o formulário de nota nova`);
  assert.match(form, /name="noteVisibility" value="shared" \/>/, `${label}: a chave volta desligada`);
}

test("abrir a campanha B descarta o rascunho de A, mesmo com nota de mesmo id", async () => {
  const { state, store, b } = await twoCampaigns();
  await dirtyFormInA(state, store);
  await openSavedCampaign(state, b.id, store);
  assertCleanForm(state, "abrir B");
});

test("um \"Salvar nota\" depois de abrir B não grava o texto de A por cima da nota de B", async () => {
  const { state, store, backend, b } = await twoCampaigns();
  await dirtyFormInA(state, store);
  await openSavedCampaign(state, b.id, store);
  const before = (await backend.getOpsByCampaign(b.id)).length;
  await dispatchDungeonFormSubmit("note-form", state, formAsRendered(renderNoteForm(state), "Taverna"), ctx(store));
  const ops = (await backend.getOpsByCampaign(b.id)).slice(before);
  assert.doesNotMatch(JSON.stringify(ops), new RegExp(SEGREDO), "nada de A sai em B");
  assert.equal(state.campaignDoc.notesById.taverna.publicMarkdown, "Taverna de B.", "a nota de B fica como estava");
});

test("criar campanha nova e apagar a aberta também descartam o formulário de nota", async () => {
  const created = await twoCampaigns();
  await dirtyFormInA(created.state, created.store);
  await createAndSelectCampaign(created.state, "Nova", { store: created.store });
  assertCleanForm(created.state, "criar campanha");

  const deleted = await twoCampaigns();
  await dirtyFormInA(deleted.state, deleted.store);
  await deleteSavedCampaign(deleted.state, deleted.a.id, deleted.store);
  assert.equal(deleted.state.campaignId, deleted.b.id, "a próxima campanha abre");
  assertCleanForm(deleted.state, "apagar a aberta");
});

test("redesenho da mesma campanha (jogada que chega) mantém o rascunho", async () => {
  const { state, store, a } = await twoCampaigns();
  await dirtyFormInA(state, store);
  hydrateStateFromCampaign(state, a);
  assert.equal(state.noteEditId, "taverna");
  assert.match(String(state.noteDraft?.text), new RegExp(SEGREDO));
});

test("nota da mesa toda com %%...%%: o trecho vira segredo do Mestre e não chega ao jogador", async () => {
  const { state, store, backend, a } = await twoCampaigns();
  const before = (await backend.getOpsByCampaign(a.id)).length;
  const text = "Vila calma. %%O prefeito é o lobo.%%";
  await dispatchDungeonFormSubmit("note-form", state, noteForm({ title: "Vila", text, who: "shared" }), ctx(store));
  const note = Object.values(state.campaignDoc.notesById).find((n) => n.title === "Vila");
  assert.equal(note.publicMarkdown, "Vila calma.");
  assert.equal(note.gmSecretMarkdown, "O prefeito é o lobo.", "o Mestre continua vendo o segredo");
  assert.doesNotMatch(JSON.stringify(projectStateForPlayer(state.campaignDoc, PLAYER)), /prefeito/, "fora da cópia do jogador");
  const ops = (await backend.getOpsByCampaign(a.id)).slice(before).map((row) => row.op);
  let campaign = a;
  const sent = ops.map((op) => {
    campaign = reduceCampaign(campaign, op);
    return filterOpForPlayer(campaign, op, PLAYER);
  });
  assert.ok(sent.some(Boolean), "a nota da mesa toda segue para o jogador");
  assert.doesNotMatch(JSON.stringify(sent), /prefeito/, "fora da op filtrada");
});

test("editar com %%...%% junta o segredo novo ao que a nota já guardava, sem repetir", async () => {
  const existing = createNoteDoc({ id: "vila", title: "Vila", publicMarkdown: "Vila calma.", gmSecretMarkdown: "O padre sabe." });
  const once = await buildNoteFromFields({ title: "Vila", text: "Vila calma. %%O prefeito é o lobo.%%", visibility: "shared" }, existing);
  assert.equal(once.publicMarkdown, "Vila calma.");
  assert.equal(once.gmSecretMarkdown, "O padre sabe.\n\nO prefeito é o lobo.");
  const again = await buildNoteFromFields({ title: "Vila", text: "Vila calma. %%O prefeito é o lobo.%%", visibility: "shared" }, once);
  assert.equal(again.gmSecretMarkdown, once.gmSecretMarkdown, "salvar de novo não duplica");
  const plain = await buildNoteFromFields({ title: "Vila", text: "Vila em festa.", visibility: "shared" }, once);
  assert.equal(plain.gmSecretMarkdown, once.gmSecretMarkdown, "texto sem %% mantém o segredo guardado");
});

test("o formulário não pede sinal especial: o segredo tem campo próprio, que avisa que a mesa nunca vê", async () => {
  const { state } = await twoCampaigns();
  const html = renderNoteForm(state);
  assert.doesNotMatch(html, /%%/);
  assert.match(html, /name="noteSecret"[^>]*aria-describedby="dungeon-note-secret-hint"[\s\S]*id="dungeon-note-secret-hint"[^>]*>A mesa nunca vê esta parte\./);
});
