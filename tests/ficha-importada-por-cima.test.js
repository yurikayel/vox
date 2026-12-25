/**
 * @file Importar `.md` ou `.canvas` por cima de uma ficha ou nota que já existe troca só o que o arquivo traz: a mochila, o
 * sistema, o quadro, o alfinete, a pasta e o segredo ficam. O segredo do Mestre nunca passa para a parte visível, o rascunho
 * antigo não cobre o que entrou, e "Editar" em outra nota pergunta antes de descartar a que está em digitação.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { projectCharacterPools } from "../client/js/rpg-sheet-and-lore.js";
import { ACTION_HANDLERS } from "../client/js/dungeon/dungeon-controller-actions.js";
import { importCampaignFile, mutateSheetInventory } from "../client/js/dungeon/dungeon-persistence.js";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { hydrateStateFromCampaign, openSheetAt } from "../client/js/dungeon/dungeon-sync-bridge.js";
import { markdownToSheet, noteToMarkdown, sheetToMarkdown } from "../client/js/dungeon/obsidian-bridge.js";
import { captureNoteDraft, renderNotesPanel } from "../client/js/dungeon/screen-notes.js";
import { renderSheetEditPanel } from "../client/js/dungeon/screen-sheet-levelup.js";
import { projectStateForPlayer } from "../client/js/dungeon/vtt-reducer.js";
import { createCampaign, createNoteDoc } from "../client/js/dungeon/vtt-schema.js";
import { createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";

const GM = "vx_gm";
const S = "O conde é vampiro";
const QUADRO = { nodes: [{ id: "a", type: "text", text: "Porta norte", x: 0, y: 0 }], edges: [] };
const PINO = { sceneId: "c1", floorZ: 0, x: 3, y: 2 };

function lyra() {
  const base = markdownToSheet("---\ntipo: ficha\nid: lyra\nnome: Lyra\nclasse: Barda\nnivel: 3\nca: 14\nhp_max: 30\nouro: 50\n---\nCanta bem.\n");
  return {
    ...base,
    owner_pubkey_p256: "vx_jogadora",
    system: { id: "t20", version: 1 },
    system_choices: { proficientSkills: ["luta"], conditions: [] },
    pools_base: { ...base.pools_base, mp_max: 6 },
    delta_ledger: [{ op_id: "golpe", lamport_clock: 1, target_pool: "hp_current", delta: -4, reason: "Goblin", actor_pubkey: GM }],
    sheet_meta: { ...base.sheet_meta, notes_gm: S, favorites: ["action:act-ataque"] },
  };
}
const pista = (extra = {}) => createNoteDoc({ id: "pista", title: "Pista", visibility: "shared", publicMarkdown: "Carta.", gmSecretMarkdown: S, folder: "Pistas", pin: PINO, canvasJson: QUADRO, tags: ["ato1"], links: ["https://exemplo.test/mapa.pdf"], ...extra });

async function mesa(notes = [pista()]) {
  const store = createVttStore(createMemoryVttBackend());
  const saved = await store.saveCampaign(createCampaign({ id: "camp-x", name: "Mesa", gmRouteId: GM, activeSheetId: "lyra", sheetsById: { lyra: lyra() }, notesById: Object.fromEntries(notes.map((n) => [n.id, n])) }));
  const state = createDungeonSessionState({ viewerRole: "gm", campaignId: saved.id, syncPeer: null });
  state.vttKeypair = { routeId: GM };
  hydrateStateFromCampaign(state, saved);
  const importa = async (name, bytes) => {
    await importCampaignFile(state, { name, bytes }, { store });
    if (state.pendingRestore) await ACTION_HANDLERS["confirm-restore"](state, { dataset: {} }, null, { store }); // a ficha é de quem joga: trocar foi confirmado
  };
  const ficha = () => state.campaignDoc.sheetsById.lyra;
  const nota = () => state.campaignDoc.notesById.pista;
  return { store, state, importa, ficha, nota };
}
const recursos = (s) => projectCharacterPools(s.pools_base, s.delta_ledger).pools;
const naMesa = (state) => JSON.stringify(projectStateForPlayer(state.campaignDoc, "player", "vx_outro"));

test("ficha: exportar, mudar o nome e importar mantém mochila, sistema, dono, PM, histórico e favoritos", async () => {
  const { store, state, importa, ficha } = await mesa();
  await mutateSheetInventory(state, "add", { label: "Espada", qty: 1 }, store);
  const antes = structuredClone(ficha());
  await importa("lyra.md", sheetToMarkdown(antes).replaceAll("Lyra", "Lyra Nova"));
  const depois = ficha();
  assert.equal(depois.attributes_lww.name, "Lyra Nova");
  for (const campo of ["inventory_orset", "system", "owner_pubkey_p256", "pools_base", "delta_ledger"]) assert.deepEqual(depois[campo], antes[campo], campo);
  assert.deepEqual(depois.system_choices.proficientSkills, ["luta"]);
  assert.deepEqual(depois.sheet_meta, antes.sheet_meta, "ações, favoritos, nota e segredo voltam iguais, sem a mochila dentro da nota");
});

test("ficha: arquivo só com o nome e a CA muda só os dois", async () => {
  const { importa, ficha } = await mesa();
  const antes = structuredClone(ficha());
  await importa("x.md", "---\ntipo: ficha\nid: lyra\nca: 17\nnome: Lia\n---\n");
  assert.deepEqual(ficha().attributes_lww, { ...antes.attributes_lww, name: "Lia", armor_class: 17 });
  assert.deepEqual(ficha().sheet_meta, antes.sheet_meta);
  assert.deepEqual(recursos(ficha()), recursos(antes));
});

test("ficha: Vida, ouro e atributos do arquivo valem, e importar de novo também", async () => {
  const { importa, ficha } = await mesa();
  const md = (vida, ouro) => `---\ntipo: ficha\nid: lyra\nhp_max: 40\nhp_atual: ${vida}\nouro: ${ouro}\natributos:\n  des: 14\n---\n`;
  for (const [vida, ouro] of [[12, 7], [33, 90], [0, 0]]) {
    await importa("lyra.md", md(vida, ouro));
    assert.deepEqual([recursos(ficha()).hp_current, recursos(ficha()).currency_gp], [vida, ouro]);
  }
  assert.equal(ficha().pools_base.hp_max, 40);
  assert.equal(ficha().attributes_lww.abilities.dex, 14);
  assert.ok(ficha().delta_ledger.some((op) => op.op_id === "golpe"), "o histórico fica");
});

test("ficha: o segredo guardado não some nem aparece, e o texto que virou segredo no arquivo sai da parte pública", async () => {
  const { importa, ficha } = await mesa();
  await importa("lyra.md", "---\ntipo: ficha\nid: lyra\nnome: Lyra\n---\n# Lyra\n\n%%Canta bem.%%\n");
  assert.equal(ficha().sheet_meta.notes_public, "");
  assert.match(ficha().sheet_meta.notes_gm, /conde/);
  assert.match(ficha().sheet_meta.notes_gm, /Canta bem/);
  await importa("lyra.md", "---\ntipo: ficha\nid: lyra\nnome: Lyra\nsegredo: bloco\n---\nCanta mal.\n\n> [!gm] Segredo do Mestre\n> Outro segredo\n");
  assert.equal(ficha().sheet_meta.notes_public, "Canta mal.");
  assert.equal(ficha().sheet_meta.notes_gm, "Outro segredo", "o bloco do arquivo é o segredo inteiro, já editado");
});

test("ficha: o rascunho antigo não cobre a importada, e o de outra ficha fica", async () => {
  const { state, importa } = await mesa();
  state.sheetEditDraft = { name: "Texto antigo", sheetId: "lyra" };
  await importa("lyra.md", "---\ntipo: ficha\nid: lyra\nnome: Lyra Nova\n---\n");
  assert.equal(state.sheetEditDraft, null);
  assert.match(renderSheetEditPanel(state.sheet, { draft: state.sheetEditDraft }), /name="sheetName"[^>]*value="Lyra Nova"/);
  state.sheetEditDraft = { name: "Texto da Lyra", sheetId: "lyra" };
  await importa("nina.md", "---\ntipo: ficha\nid: nina\nnome: Nina\n---\n");
  assert.equal(state.sheet.name, "Nina");
  openSheetAt(state, "lyra");
  assert.equal(state.sheetEditDraft.name, "Texto da Lyra", "importar Nina não mexe no de Lyra");
  openSheetAt(state, "nina");
  await importa("lyra.md", "---\ntipo: ficha\nid: lyra\nnome: Lyra Final\n---\n");
  openSheetAt(state, "lyra");
  assert.equal(state.sheet.name, "Lyra Final");
  assert.equal(state.sheetEditDraft, null, "importada com Nina na tela: o texto antigo de Lyra não volta por cima");
});

test("nota: ida e volta mantém quadro, alfinete, pasta, anexo e segredo", async () => {
  const { importa, nota } = await mesa();
  const antes = structuredClone(nota());
  await importa("pista.md", noteToMarkdown(antes).replace("Carta.", "Carta rasgada, veja [[Torre]]."));
  const { updatedAt: _a, links, publicMarkdown, ...depois } = nota();
  const { updatedAt: _b, links: _l, publicMarkdown: _p, ...igual } = antes;
  assert.deepEqual(depois, igual);
  assert.equal(publicMarkdown, "Carta rasgada, veja [[Torre]].");
  assert.deepEqual([...links].sort(), ["Torre", "https://exemplo.test/mapa.pdf"]);
});

test("nota: arquivo sem o segredo não o apaga, e o trecho que virou segredo sai da mesa", async () => {
  const { state, importa, nota } = await mesa();
  await importa("pista.md", noteToMarkdown(nota(), { includeGmSecrets: false }).replace("Carta.", "%%Carta.%%"));
  assert.equal(nota().publicMarkdown, "");
  assert.match(nota().gmSecretMarkdown, /conde[\s\S]*Carta/);
  assert.doesNotMatch(naMesa(state), /conde|Carta/);
});

test("nota: segredo dentro de um cartão do quadro guardado não vai à mesa com o arquivo aberto", async () => {
  const canvasJson = { nodes: [{ id: "a", type: "text", text: `Porta %%${S}%%` }], edges: [] };
  const { state, importa, nota } = await mesa([pista({ canvasJson, gmSecretMarkdown: "" })]);
  await importa("pista.md", noteToMarkdown(nota()));
  assert.doesNotMatch(naMesa(state), /conde/);
  assert.match(naMesa(state), /Porta/);
  assert.match(nota().gmSecretMarkdown, /conde/);
});

test("nota só do Mestre com quadro ou anexo: um arquivo antigo aberto não a mostra", async () => {
  const { state, importa, nota } = await mesa([pista({ visibility: "gm_only" })]);
  await importa("pista.md", noteToMarkdown(pista()));
  assert.equal(nota().visibility, "gm_only");
  assert.match(state.campaignNotice, /Só você vê: parte dela não estava no arquivo/);
  assert.doesNotMatch(naMesa(state), /Porta norte|mapa\.pdf/);
});

test("nota só do Mestre e só de texto: o arquivo aberto a mostra, como antes", async () => {
  const { importa, nota } = await mesa([pista({ visibility: "gm_only", canvasJson: null, links: [], pin: null })]);
  await importa("pista.md", noteToMarkdown(pista()));
  assert.equal(nota().visibility, "shared");
});

test(".canvas com o nome de uma nota: troca o quadro e mantém texto, segredo, alfinete e pasta, fechada para a mesa", async () => {
  const velho = { nodes: [{ id: "a", type: "text", text: "Porta %%A chave é falsa%%" }], edges: [] };
  const { state, importa, nota } = await mesa([pista({ canvasJson: velho, folder: "Locais" })]);
  await importa("Pista.canvas", JSON.stringify({ nodes: [{ id: "z", type: "text", text: "Torre %%Há um dragão%%" }], edges: [] }));
  const n = nota();
  assert.deepEqual([n.publicMarkdown, n.folder, n.pin, n.tags, n.visibility], ["Carta.", "Locais", PINO, ["ato1"], "gm_only"]);
  assert.deepEqual(n.canvasJson.nodes.map((x) => x.text), ["Torre"]);
  for (const segredo of [/conde/, /chave é falsa/, /dragão/]) assert.match(n.gmSecretMarkdown, segredo);
  assert.doesNotMatch(naMesa(state), /conde|chave|dragão|Carta/);
});

test("importar por cima da nota em digitação: o que foi digitado vira nota nova, sem cobrir a importada", async () => {
  const { state, importa, nota } = await mesa();
  state.noteEditId = "pista";
  state.noteDraft = { title: "Pista", text: "Meu texto", secret: "", visibility: "gm_only" };
  await importa("pista.md", noteToMarkdown(nota()).replace("Carta.", "Do arquivo."));
  assert.equal(state.noteEditId, "");
  assert.equal(state.noteDraft.text, "Meu texto");
  assert.equal(nota().publicMarkdown, "Do arquivo.");
  assert.match(state.campaignNotice, /ficou no formulário, como nota nova/);
});

const toca = (state, acao, noteId) => ACTION_HANDLERS[acao](state, { dataset: { noteId } }, null, {});
const formulario = (campos) => ({ dataset: {}, querySelector: (sel) => ({ "[name=noteTitle]": { value: campos.title }, "[name=noteText]": { value: campos.text }, "[name=noteSecret]": { value: campos.secret } })[sel] ?? null });
const digita = (state, campos) => captureNoteDraft(state, { closest: () => formulario(campos) });

test("Editar em outra nota pergunta antes; continuar mantém o texto e descartar abre a outra", async () => {
  const { state } = await mesa([pista(), pista({ id: "torre", title: "Torre" })]);
  digita(state, { title: "Emboscada", text: "Três parágrafos", secret: "x" });
  toca(state, "note-edit", "torre");
  assert.equal(state.noteDraft.text, "Três parágrafos");
  assert.ok(!state.noteEditId);
  const html = renderNotesPanel(state);
  assert.match(html, /role="alert"[^>]*>[^<]*Emboscada/);
  assert.match(html, /data-dungeon="note-edit-discard" data-note-id="torre"/);
  toca(state, "note-edit-keep");
  assert.doesNotMatch(renderNotesPanel(state), /note-edit-discard/);
  assert.equal(state.noteDraft.secret, "x");
  toca(state, "note-edit", "torre");
  toca(state, "note-edit-discard", "torre");
  assert.deepEqual([state.noteEditId, state.noteDraft], ["torre", null]);
  assert.doesNotMatch(renderNotesPanel(state), /note-edit-discard/);
});

test("Editar: sem nada digitado não pergunta, e tocar na mesma nota mantém o texto", async () => {
  const { state } = await mesa([pista(), pista({ id: "torre", title: "Torre" })]);
  toca(state, "note-edit", "torre");
  digita(state, { title: "Torre", text: "Carta.", secret: S });
  assert.ok(state.noteDraft, "igual ao guardado, exceto a chave, que a nota tem ligada");
  state.noteDraft.visibility = "shared";
  toca(state, "note-edit", "pista");
  assert.equal(state.noteEditId, "pista", "nada mudou na outra: abre direto");
  digita(state, { title: "Pista", text: "Novo", secret: S });
  toca(state, "note-edit", "pista");
  assert.equal(state.noteDraft.text, "Novo");
});
