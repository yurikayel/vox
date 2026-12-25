/**
 * @file Notas da mesa: o jogador lê a nota inteira (sem corte, com as quebras de linha, como texto e sem travar com nota
 * enorme) e o segredo do Mestre mora num campo próprio, que volta preenchido na edição, pode ser corrigido e apagado, e
 * nunca chega ao aparelho do jogador: nem na tela, nem nas mensagens da rede, nem no que ele guarda ou exporta.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { ACTION_HANDLERS, dispatchDungeonFormSubmit } from "../client/js/dungeon/dungeon-controller-actions.js";
import { exportCampaignBackup } from "../client/js/dungeon/dungeon-persistence.js";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { hydrateStateFromCampaign } from "../client/js/dungeon/dungeon-sync-bridge.js";
import { markdownToNote, noteToMarkdown } from "../client/js/dungeon/obsidian-bridge.js";
import { renderCampScreen } from "../client/js/dungeon/screen-camp.js";
import { captureNoteDraft, renderHandoutViewer, renderNoteForm, renderNotesPanel } from "../client/js/dungeon/screen-notes.js";
import { renderTableScreen } from "../client/js/dungeon/screen-table.js";
import { createCampaign, createNoteDoc } from "../client/js/dungeon/vtt-schema.js";
import { createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";
import { generateRoomKey, generateVttKeypair } from "../client/js/dungeon/vtt-sync-codec.js";
import { createInMemorySyncHub, createVttSyncPeer } from "../client/js/dungeon/vtt-sync.js";
import { settlePeers } from "./helpers/wait-until.js";

const GM = "vx_gm";
const SEGREDO = "MARCA_SEGREDO_7Q";
const decode = (html) => html.replace(/<[^>]*>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&#39;/g, "'").replace(/&amp;/g, "&");
/** Só o texto da nota no HTML de leitura, já sem marcação. */
const readText = (html) => [...html.matchAll(/<p class="sv-nota-texto[^"]*">([\s\S]*?)<\/p>/g)].map((m) => decode(m[1])).join("");
const shared = (publicMarkdown, extra = {}) => createNoteDoc({ id: "pista", title: "Pista", publicMarkdown, visibility: "shared", ...extra });

async function gmSession(notes = []) {
  const backend = createMemoryVttBackend();
  const store = createVttStore(backend);
  const camp = createCampaign({ id: "camp-notas", name: "Mesa", gmRouteId: GM });
  const saved = await store.saveCampaign({ ...camp, notesById: Object.fromEntries(notes.map((n) => [n.id, n])) });
  const state = createDungeonSessionState({ viewerRole: "gm", campaignId: saved.id, syncPeer: null });
  state.vttKeypair = { routeId: GM };
  hydrateStateFromCampaign(state, saved);
  return { state, store };
}

/** Formulário de mentira; `secret` ausente simula um formulário sem o campo. */
function noteForm({ title = "Pista", text = "", secret, on = false } = {}, noteId = "") {
  const fields = {
    "[name=noteTitle]": { value: title },
    "[name=noteText]": { value: text },
    ...(secret === undefined ? {} : { "[name=noteSecret]": { value: secret } }),
    ...(on ? { "[name=noteVisibility]:checked": { value: "shared" } } : {}),
  };
  const form = { dataset: noteId ? { noteId } : {}, querySelector: (sel) => fields[sel] ?? null };
  return { ...form, closest: () => form };
}
const ctx = (store) => ({ viewOpts: { store }, redraw() {}, settle: (p) => p });
const submit = (state, store, fields, noteId) => dispatchDungeonFormSubmit("note-form", state, noteForm(fields, noteId), ctx(store));
const fieldValue = (html, name) => decode(new RegExp(`<textarea[^>]*name="${name}"[^>]*>([\\s\\S]*?)</textarea>`).exec(html)?.[1] ?? "SEM CAMPO");

test("o jogador lê a nota inteira na Mesa e no Acampamento, com as quebras de linha", () => {
  const text = `${"Linha da carta antiga.\n".repeat(130)}FIM DA CARTA`;
  assert.ok(text.length > 3000);
  const state = { notes: [shared(text)], viewerRole: "player", campaignId: "c" };
  assert.equal(readText(renderHandoutViewer(state)), text);
  assert.equal(readText(renderNotesPanel(state)), text);
});

test("a lista do Mestre segue curta e nunca mostra o segredo", () => {
  const html = renderNotesPanel({ notes: [shared("a".repeat(900), { gmSecretMarkdown: SEGREDO })], viewerRole: "gm", campaignId: "c" });
  assert.doesNotMatch(html, /a{300}/);
  assert.doesNotMatch(html, new RegExp(SEGREDO));
  assert.match(html, /A mesa vê, menos o segredo/);
});

test("texto recebido é só texto: nenhuma marcação da nota vira HTML", () => {
  const evil = `<img src=x onerror="alert(1)"></p><script>alert(2)</script> **oi** ${"x".repeat(300)}<b>fim</b>`;
  for (const html of [renderHandoutViewer({ notes: [shared(evil)] }), renderNotesPanel({ notes: [shared(evil)], viewerRole: "player" })]) {
    assert.doesNotMatch(html, /<img|<script|<b>/);
    assert.equal(readText(html), evil);
  }
});

test("anexo: só http(s), no fim do texto, com o aviso de que abre fora da Vox", () => {
  const html = renderHandoutViewer({ notes: [shared("Carta.", { links: ["https://exemplo.org/a.pdf", "javascript:alert(1)"] })] });
  assert.equal(html.match(/<a /g).length, 1);
  assert.doesNotMatch(html, /javascript:/);
  assert.ok(html.indexOf("Carta.") < html.indexOf("Abrir anexo"));
  assert.match(html, /Abre no navegador, fora da Vox\./);
});

test("nota enorme: chega inteira, em blocos que o navegador só desenha quando aparecem", () => {
  for (const text of ["palavra ".repeat(130_000), "x".repeat(1_000_000), "🐺".repeat(200_000), `a${"\n".repeat(200_000)}b`]) {
    const html = renderHandoutViewer({ notes: [shared(text)] });
    assert.equal(readText(html), text, "nenhuma letra se perde entre os blocos");
    const blocks = [...html.matchAll(/<p class="sv-nota-texto is-bloco">([\s\S]*?)<\/p>/g)].map((m) => m[1]);
    assert.ok(blocks.length > 10 && blocks.every((b) => b.length <= 4000 && b.isWellFormed()));
  }
});

test("editar traz o segredo salvo para o campo próprio; corrigir substitui e esvaziar apaga", async () => {
  const { state, store } = await gmSession([shared("Runas frias.", { gmSecretMarkdown: "Abre com sangue." })]);
  ACTION_HANDLERS["note-edit"](state, { dataset: { noteId: "pista" } }, null, { store });
  assert.equal(fieldValue(renderNoteForm(state), "noteText"), "Runas frias.");
  assert.equal(fieldValue(renderNoteForm(state), "noteSecret"), "Abre com sangue.");
  await submit(state, store, { text: "Runas frias.", secret: "Abre com prata.", on: true }, "pista");
  assert.equal(state.campaignDoc.notesById.pista.gmSecretMarkdown, "Abre com prata.");
  await submit(state, store, { text: "Runas frias.", secret: "", on: true }, "pista");
  assert.equal(state.campaignDoc.notesById.pista.gmSecretMarkdown, "");
  assert.equal((await store.loadCampaign(state.campaignId)).notesById.pista.gmSecretMarkdown, "");
});

test("formulário sem o campo do segredo mantém o que a nota guardava", async () => {
  const { state, store } = await gmSession([shared("Runas.", { gmSecretMarkdown: "Abre com sangue." })]);
  captureNoteDraft(state, noteForm({ text: "Runas" }, "pista"));
  state.noteEditId = "pista";
  assert.equal(fieldValue(renderNoteForm(state), "noteSecret"), "Abre com sangue.");
  await submit(state, store, { text: "Runas quentes.", on: true }, "pista");
  assert.equal(state.campaignDoc.notesById.pista.gmSecretMarkdown, "Abre com sangue.");
});

test("uma jogada que chega no meio da digitação não apaga o segredo digitado nem desliga a chave", async () => {
  const { state } = await gmSession();
  captureNoteDraft(state, noteForm({ title: "Vila", text: "Vila calma. ", secret: "O prefeito é ", on: true }));
  hydrateStateFromCampaign(state, state.campaignDoc);
  const html = renderNoteForm(state);
  assert.equal(fieldValue(html, "noteSecret"), "O prefeito é ");
  assert.equal(fieldValue(html, "noteText"), "Vila calma. ");
  assert.match(html, /role="switch"[^>]* checked/);
});

test("nota nova nasce fechada", async () => {
  const { state } = await gmSession();
  const html = renderNoteForm(state);
  assert.match(html, /type="checkbox" role="switch"[^>]*name="noteVisibility"/);
  assert.doesNotMatch(html, / checked/);
});

test("chave ligada sem texto para a mesa: pede o texto, guarda o rascunho e não publica", async () => {
  const { state, store } = await gmSession([shared("", { visibility: "gm_only", gmSecretMarkdown: SEGREDO })]);
  for (const text of ["   ", `%%${SEGREDO}%%`]) {
    await submit(state, store, { text, secret: SEGREDO, on: true }, "pista");
    assert.equal(state.campaignDoc.notesById.pista.visibility, "gm_only", "não publica");
    state.noteEditId = "pista";
    const html = renderNoteForm(state);
    assert.match(html, /role="alert">Escreva o que a mesa vai ler\.</);
    assert.match(html, /name="noteText"[^>]*aria-invalid="true"/);
    assert.equal(fieldValue(html, "noteSecret"), SEGREDO);
  }
});

test("a lista também não publica nota sem texto para a mesa; nota com texto, sim", async () => {
  const semTexto = renderNotesPanel({ notes: [shared("", { visibility: "gm_only", gmSecretMarkdown: SEGREDO })], viewerRole: "gm", campaignId: "" });
  assert.doesNotMatch(semTexto, /data-next-vis="shared"/);
  assert.match(semTexto, /Falta o texto para a mesa/);
  assert.match(semTexto, /data-dungeon="note-edit"/);
  assert.match(renderNotesPanel({ notes: [shared("Oi", { visibility: "gm_only" })], viewerRole: "gm" }), /data-next-vis="shared"/);
  const quadro = shared("", { visibility: "gm_only", canvasJson: { nodes: [{ id: "a", type: "text", text: "Porta" }] } });
  assert.match(renderNotesPanel({ notes: [quadro], viewerRole: "gm" }), /data-next-vis="shared"/, "o quadro importado tem o que mostrar");
});

test("texto acima do limite avisa e não grava cortado; nota importada maior continua editável", async () => {
  const longa = "s".repeat(6000);
  const { state, store } = await gmSession([shared("Oi.", { gmSecretMarkdown: longa })]);
  await submit(state, store, { text: "Oi, gente.", secret: longa, on: true }, "pista");
  assert.equal(state.campaignDoc.notesById.pista.publicMarkdown, "Oi, gente.");
  assert.equal(state.campaignDoc.notesById.pista.gmSecretMarkdown, longa, "nada foi cortado");
  await submit(state, store, { text: "Outro.", secret: `${longa}s`, on: true }, "pista");
  assert.equal(state.campaignDoc.notesById.pista.publicMarkdown, "Oi, gente.", "não grava");
  assert.match(renderNoteForm(state), /role="alert">O segredo passou do limite/);
  await submit(state, store, { text: "t".repeat(4001), secret: "", on: true });
  assert.equal(Object.keys(state.campaignDoc.notesById).length, 1);
  assert.match(renderNoteForm(state), /role="alert">O texto para a mesa passou do limite/);
});

test("sinais %% dentro do campo do segredo não abrem um buraco na exportação em .md", async () => {
  const { state, store } = await gmSession();
  await submit(state, store, { text: "Vila.", secret: `antes %%${SEGREDO}%% depois`, on: true });
  const [note] = Object.values(state.campaignDoc.notesById);
  const back = markdownToNote(noteToMarkdown(note));
  assert.equal(back.publicMarkdown, "Vila.");
  assert.match(back.gmSecretMarkdown, new RegExp(SEGREDO));
});

/** Dois aparelhos: o Mestre e um jogador, cada um com o próprio armazenamento, e tudo que passou no fio para o jogador. */
async function twoDevices() {
  const [gm, player] = [await generateVttKeypair(), await generateVttKeypair()];
  const [hub, roomKey, wire] = [createInMemorySyncHub(), generateRoomKey(), []];
  const [gmBackend, playerBackend] = [createMemoryVttBackend(), createMemoryVttBackend()];
  const [gmStore, playerStore] = [createVttStore(gmBackend), createVttStore(playerBackend)];
  const saved = await gmStore.saveCampaign(createCampaign({ id: "camp-fio", name: "Mesa", gmRouteId: gm.routeId }));
  const link = hub.connect(gm.routeId);
  const transport = { ...link, send: (to, msg) => { wire.push(JSON.stringify(msg)); return link.send(to, msg); }, broadcast: (msg) => { wire.push(JSON.stringify(msg)); return link.broadcast?.(msg); } };
  const common = { campaignId: saved.id, roomKey };
  const gmPeer = createVttSyncPeer({ ...common, role: "gm", keypair: gm, store: gmStore, transport });
  const playerPeer = createVttSyncPeer({ ...common, role: "player", keypair: player, store: playerStore, transport: hub.connect(player.routeId), gmRouteId: gm.routeId });
  const settle = () => settlePeers(gmPeer, playerPeer);
  playerPeer.join();
  await settle();
  const state = createDungeonSessionState({ viewerRole: "gm", campaignId: saved.id, syncPeer: gmPeer });
  state.vttKeypair = gm;
  hydrateStateFromCampaign(state, saved);
  const close = () => { gmPeer.close(); playerPeer.close(); };
  return { state, gmStore, playerStore, playerBackend, playerPeer, player, wire, settle, close };
}

/** Tudo o que o aparelho do jogador tem: tabelas guardadas, telas e exportação. */
async function playerHolds(env) {
  const tables = await Promise.all(["campaigns", "snapshots", "ops", "blobs"].map((t) => env.playerBackend.getAll(t)));
  const doc = await env.playerStore.loadCampaign("camp-fio");
  const state = createDungeonSessionState({ viewerRole: "player", joinMode: "p2p_player", campaignId: "camp-fio", syncPeer: null });
  state.vttKeypair = env.player;
  hydrateStateFromCampaign(state, doc);
  const zip = new TextDecoder().decode((await exportCampaignBackup(state, { store: env.playerStore })).bytes);
  return { stored: JSON.stringify(tables), screens: `${renderTableScreen(state)}${renderCampScreen(state)}`, zip };
}

test("dois aparelhos: o segredo não sai na rede, não é guardado, não aparece nem é exportado pelo jogador", async () => {
  const env = await twoDevices();
  const { state, gmStore } = env;
  const long = `${"Carta. ".repeat(500)}FIM DA CARTA`;
  const save = async (fields, id) => { await submit(state, gmStore, fields, id); await env.settle(); };
  await save({ title: "Carta", text: long, secret: `${SEGREDO} um`, on: true });
  const { id } = Object.values(state.campaignDoc.notesById)[0];
  await save({ title: "Carta", text: `${long}!`, secret: `${SEGREDO} dois`, on: true }, id);
  await save({ title: "Só minha", text: `rascunho ${SEGREDO}`, secret: SEGREDO });
  const mine = Object.values(state.campaignDoc.notesById).find((n) => n.title === "Só minha").id;
  await ACTION_HANDLERS["note-toggle-vis"](state, { dataset: { noteId: id, nextVis: "gm_only" } }, null, { store: gmStore });
  await ACTION_HANDLERS["note-toggle-vis"](state, { dataset: { noteId: id, nextVis: "shared" } }, null, { store: gmStore });
  await env.settle();
  const held = await playerHolds(env);
  assert.ok(env.wire.length > 2 && env.wire.some((m) => m.includes("FIM DA CARTA!")), "controle: a nota pública passou no fio");
  for (const [where, text] of Object.entries({ rede: env.wire.join("\n"), ...held })) {
    assert.ok(where === "rede" || text.includes("FIM DA CARTA!"), `controle: a nota pública chegou (${where})`);
    assert.ok(!text.includes(SEGREDO) && !text.includes("Só minha"), `o segredo não está em: ${where}`);
  }
  assert.match(state.campaignDoc.notesById[id].gmSecretMarkdown, /dois/, "o Mestre continua com ele");
  assert.ok(state.campaignDoc.notesById[mine]);
  env.close();
});
