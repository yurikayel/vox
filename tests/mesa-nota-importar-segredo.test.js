/**
 * @file O segredo do Mestre não escapa por arquivo: exportar e reimportar em `.md` devolve cada parte ao seu lugar mesmo
 * com `%%` solto, a nota volta com a visibilidade que tinha (sem ela, só o Mestre vê), e o quadro `.canvas` entra
 * fechado, com o segredo dos cartões separado e a contagem do que a mesa vai receber.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { dispatchDungeonFormSubmit } from "../client/js/dungeon/dungeon-controller-actions.js";
import { importCampaignFile } from "../client/js/dungeon/dungeon-persistence.js";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { hydrateStateFromCampaign } from "../client/js/dungeon/dungeon-sync-bridge.js";
import { markdownToNote, markdownToSheet, noteToMarkdown, sheetToMarkdown, splitGmSecrets } from "../client/js/dungeon/obsidian-bridge.js";
import { renderNoteForm, renderNotesPanel } from "../client/js/dungeon/screen-notes.js";
import { projectStateForPlayer } from "../client/js/dungeon/vtt-reducer.js";
import { createCampaign, createNoteDoc } from "../client/js/dungeon/vtt-schema.js";
import { createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";

const GM = "vx_gm";
const S = "O conde é vampiro";
const nota = (extra) => createNoteDoc({ id: "pista", title: "Pista", visibility: "shared", ...extra });

async function gmSession(notes = []) {
  const store = createVttStore(createMemoryVttBackend());
  const camp = createCampaign({ id: "camp-imp", name: "Mesa", gmRouteId: GM });
  const saved = await store.saveCampaign({ ...camp, notesById: Object.fromEntries(notes.map((n) => [n.id, n])) });
  const state = createDungeonSessionState({ viewerRole: "gm", campaignId: saved.id, syncPeer: null });
  state.vttKeypair = { routeId: GM };
  hydrateStateFromCampaign(state, saved);
  return { state, store };
}
const only = (state) => Object.values(state.campaignDoc.notesById)[0];
const playerCopy = (state) => JSON.stringify(projectStateForPlayer(state.campaignDoc, "player", "vx_j"));

test("exportar e reimportar em .md: %% solto em qualquer lado não troca segredo e texto público", () => {
  const publicos = ["Desconto de 50%% na loja", "Carta.", "", "%%", "> citação\n> [!nota] oi", "a\n\n%%"];
  const segredos = [S, `${S} 10%% x`, `a %%b%% ${S}`, `linha\n\n> [!gm] ${S} 5%%\n> outra`, `%%${S}`, `${S}%%\n---\n`];
  for (const publicMarkdown of publicos) {
    for (const gmSecretMarkdown of segredos) {
      const back = markdownToNote(noteToMarkdown(nota({ publicMarkdown, gmSecretMarkdown })));
      assert.equal(back.publicMarkdown, publicMarkdown, JSON.stringify([publicMarkdown, gmSecretMarkdown]));
      assert.equal(back.gmSecretMarkdown, gmSecretMarkdown.trim());
    }
  }
});

test("a ficha exportada em .md segue a mesma regra", () => {
  const base = markdownToSheet("---\ntipo: ficha\nnome: Lyra\n---\n");
  const sheet = { ...base, sheet_meta: { ...base.sheet_meta, notes_public: "Paga 50%% do preço", notes_gm: `${S} 5%%` } };
  const back = markdownToSheet(sheetToMarkdown(sheet));
  assert.equal(back.sheet_meta.notes_public, "Paga 50%% do preço");
  assert.equal(back.sheet_meta.notes_gm, `${S} 5%%`);
});

test("arquivos antigos continuam abrindo; na dúvida, o trecho ambíguo fica com o Mestre", () => {
  const antigo = (body) => markdownToNote(`---\ntipo: nota\nid: pista\ntitulo: Pista\n---\n\n${body}\n`);
  const simples = antigo(`Carta.\n\n%%${S}%%`);
  assert.deepEqual([simples.publicMarkdown, simples.gmSecretMarkdown], ["Carta.", S]);
  assert.equal(antigo("Só 50%% hoje").publicMarkdown, "Só 50%% hoje", "sem segredo, o sinal solto é texto");
  for (const body of [`Desconto de 50%% na loja\n\n%%${S}%%`, `Carta.\n\n%%a %%${S}%% b%%`]) {
    const note = antigo(body);
    assert.doesNotMatch(note.publicMarkdown, /conde/, body);
    assert.match(note.gmSecretMarkdown, /conde/, "nada se perde");
  }
});

test("splitGmSecrets: %% dentro de > [!gm] ou sem par não joga o segredo no texto público", () => {
  for (const md of [`Desconto 50%% hoje\n> [!gm] paga 10%% ${S}\nfim`, `Desconto de 50%% na loja %%${S}%%`]) {
    const out = splitGmSecrets(md);
    assert.doesNotMatch(out.publicMarkdown, /conde/, md);
    assert.match(out.gmSecretMarkdown, /conde/);
  }
});

test("a visibilidade vai no .md; sem ela, ou com valor estranho, a nota importada é só do Mestre", async () => {
  assert.equal(markdownToNote(noteToMarkdown(nota({}))).visibility, "shared");
  assert.equal(markdownToNote(noteToMarkdown(nota({ visibility: "gm_only" }))).visibility, "gm_only");
  assert.equal(markdownToNote(noteToMarkdown(nota({ visibility: "player_private" }))).visibility, "gm_only");
  assert.equal(markdownToNote("---\nvisibilidade: todos\n---\noi").visibility, "gm_only");
  for (const md of [noteToMarkdown(nota({ visibility: "gm_only", publicMarkdown: S })), `# Plano\n${S}`]) {
    const { state, store } = await gmSession();
    await importCampaignFile(state, { name: "plano.md", bytes: md }, { store });
    assert.equal(only(state).visibility, "gm_only");
    assert.doesNotMatch(playerCopy(state), /conde/);
  }
});

const canvas = (texts) => JSON.stringify({ nodes: texts.map((text, i) => ({ id: `n${i}`, type: "text", text })), edges: [] });

test(".canvas entra só para o Mestre, com o segredo dos cartões separado e a contagem do que a mesa recebe", async () => {
  const { state, store } = await gmSession();
  const longo = `%%${"x".repeat(5000)} ${S}%% Porta sul`;
  await importCampaignFile(state, { name: "Quadro.canvas", bytes: canvas(["Porta norte", `Torre %%${S}%%`, longo]) }, { store });
  const note = only(state);
  assert.equal(note.visibility, "gm_only");
  assert.match(note.gmSecretMarkdown, /conde/);
  assert.doesNotMatch(JSON.stringify(note.canvasJson), /conde|xxx/);
  assert.match(JSON.stringify(note.canvasJson), /Porta sul/);
  assert.match(state.campaignNotice, /Só você vê\. Ao mostrar, a mesa recebe os 3 cartões/);
  assert.match(renderNotesPanel(state), /Ao mostrar, a mesa recebe os 3 cartões do quadro, inteiros\./);
  state.noteEditId = note.id;
  assert.match(renderNoteForm(state), /Ao mostrar, a mesa recebe os 3 cartões do quadro, inteiros\./);
  assert.doesNotMatch(playerCopy(state), /Porta/);
  await assert.rejects(importCampaignFile(state, { name: "ruim.canvas", bytes: "[]" }, { store }), /Canvas inválido/);
});

test("quadro antigo com segredo nos cartões: a lista não publica, e salvar em Editar separa", async () => {
  const canvasJson = JSON.parse(canvas(["Porta norte", `> [!gm] ${S}`]));
  const { state, store } = await gmSession([nota({ visibility: "gm_only", canvasJson })]);
  const html = renderNotesPanel(state);
  assert.doesNotMatch(html, /data-next-vis="shared"/);
  assert.match(html, /Há segredo dentro do quadro\. Salve em Editar para separar\./);
  const fields = { "[name=noteTitle]": "Pista", "[name=noteText]": "", "[name=noteSecret]": "", "[name=noteVisibility]:checked": "shared" };
  const form = { dataset: { noteId: "pista" }, querySelector: (sel) => (sel in fields ? { value: fields[sel] } : null) };
  await dispatchDungeonFormSubmit("note-form", state, form, { viewOpts: { store }, settle: (p) => p });
  assert.equal(only(state).visibility, "shared");
  assert.match(only(state).gmSecretMarkdown, /conde/);
  assert.match(playerCopy(state), /Porta norte/);
  assert.doesNotMatch(playerCopy(state), /conde/);
});
