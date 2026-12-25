/**
 * @file Importar um `.md` por cima não deixa à vista o que o Mestre moveu para o segredo, diz o que ficou guardado, não abre
 * nota fechada com o que o arquivo não mostrava, e não põe um NPC dentro da ficha de quem joga sem perguntar.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { ACTION_HANDLERS } from "../client/js/dungeon/dungeon-controller-actions.js";
import { applySheetLevelUp, importCampaignFile, updateSheetBasicInfo } from "../client/js/dungeon/dungeon-persistence.js";
import { resolveSheetVars } from "../client/js/dungeon/dice-engine.js";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { hydrateStateFromCampaign } from "../client/js/dungeon/dungeon-sync-bridge.js";
import { markdownToSheet, noteToMarkdown, sheetToMarkdown } from "../client/js/dungeon/obsidian-bridge.js";
import { renderDungeonView } from "../client/js/dungeon/dungeon-controller.js";
import { finishQuick } from "../client/js/dungeon/sheet-wizard.js";
import { projectStateForPlayer } from "../client/js/dungeon/vtt-reducer.js";
import { createCampaign, createNoteDoc, isHiddenSeed } from "../client/js/dungeon/vtt-schema.js";
import { createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";

const GM = "vx_gm";
const BIA = "vx_bia";
const BLOCO = "> [!gm] Segredo do Mestre";
const pista = (extra = {}) => createNoteDoc({ id: "pista", title: "Pista", visibility: "shared", publicMarkdown: "O duque mente.", gmSecretMarkdown: "Conde vampiro", ...extra });
const fichaDe = (dono, extra = {}, id = "nina") => {
  const base = markdownToSheet(`---\ntipo: ficha\nid: ${id}\nnome: Nina\n---\nTraiu o grupo.\n`);
  return { ...base, owner_pubkey_p256: dono, ...extra };
};

async function mesa({ note = pista(), sheet = fichaDe(GM) } = {}) {
  const store = createVttStore(createMemoryVttBackend());
  const saved = await store.saveCampaign(createCampaign({ id: "camp-s", name: "Mesa", gmRouteId: GM, activeSheetId: sheet.character_id, sheetsById: { [sheet.character_id]: sheet }, notesById: { [note.id]: note } }));
  const state = createDungeonSessionState({ viewerRole: "gm", campaignId: saved.id, syncPeer: null });
  state.vttKeypair = { routeId: GM };
  hydrateStateFromCampaign(state, saved);
  const importa = (bytes, name = "arquivo.md") => importCampaignFile(state, { name, bytes }, { store });
  const visto = (quem = "vx_outro") => projectStateForPlayer(state.campaignDoc, "player", quem);
  return { store, state, importa, visto, nota: () => state.campaignDoc.notesById.pista, ficha: (id = "nina") => state.campaignDoc.sheetsById[id] };
}

test("nota: o texto movido para dentro do bloco de segredo sai da mesa", async () => {
  const { state, importa, visto, nota } = await mesa();
  await importa(noteToMarkdown(nota()).replace("O duque mente.\n\n", "").replace(/\n$/, "\n> O duque mente.\n"));
  assert.doesNotMatch(JSON.stringify(visto()), /duque|vampiro/);
  assert.equal(nota().gmSecretMarkdown, "Conde vampiro\nO duque mente.", "sem repetir o que já está no bloco");
  assert.match(state.campaignNotice, /foi para o Segredo do Mestre/);
});

test("nota: bloco de segredo com o corpo vazio leva o texto guardado para o segredo, sem perdê-lo", async () => {
  const { importa, visto, nota } = await mesa();
  await importa(noteToMarkdown(nota()).replace("O duque mente.\n\n", ""));
  assert.doesNotMatch(JSON.stringify(visto()), /duque/);
  assert.match(nota().gmSecretMarkdown, /vampiro[\s\S]*duque/);
});

test("ficha: o texto movido para dentro do bloco de segredo sai da vista da dona", async () => {
  const { importa, visto, ficha, state } = await mesa({ sheet: fichaDe(BIA) });
  await importa(`---\ntipo: ficha\nid: nina\nnome: Nina\nsegredo: bloco\n---\n# Nina\n\n${BLOCO}\n> Traiu o grupo.\n`);
  await ACTION_HANDLERS["confirm-restore"](state, { dataset: {} }, null, {});
  assert.equal(ficha().sheet_meta.notes_public, "");
  assert.equal(ficha().sheet_meta.notes_gm, "Traiu o grupo.");
  assert.doesNotMatch(JSON.stringify(visto(BIA)), /Traiu/);
});

test("o aviso diz o que ficou guardado por não estar no arquivo, e como apagar", async () => {
  const { state, importa, nota, ficha } = await mesa({ sheet: { ...fichaDe(GM), sheet_meta: { notes_public: "Canta.", notes_gm: "É espiã." } } });
  await importa("---\ntipo: nota\nid: pista\ntitulo: Pista\nvisibilidade: shared\n---\n");
  assert.deepEqual([nota().publicMarkdown, nota().gmSecretMarkdown], ["O duque mente.", "Conde vampiro"]);
  assert.match(state.campaignNotice, /O texto e o segredo guardados ficaram, porque o arquivo não os traz\. Para apagar, use Editar\./);
  await importa(noteToMarkdown(nota(), { includeGmSecrets: false }));
  assert.match(state.campaignNotice, /O segredo guardado ficou, porque o arquivo não o traz\./);
  await importa(noteToMarkdown(nota()));
  assert.doesNotMatch(state.campaignNotice, /guardado/, "o arquivo trouxe os dois");
  await importa("---\ntipo: ficha\nid: nina\nnome: Nina\n---\n");
  assert.equal(ficha().sheet_meta.notes_gm, "É espiã.");
  assert.match(state.campaignNotice, /O texto e o segredo guardados ficaram/);
});

test("nota fechada: título, etiqueta ou alfinete que não estavam no arquivo não a deixam abrir", async () => {
  const pin = { sceneId: "c1", floorZ: 0, x: 3, y: 2 };
  const arquivo = (linhas) => `---\ntipo: nota\nid: pista\nvisibilidade: shared\n${linhas}---\nTexto novo.\n`;
  for (const [guardada, linhas] of [[{ title: "Vampiro" }, ""], [{ tags: ["conde-vampiro"] }, "titulo: Pista\n"], [{ pin }, "titulo: Pista\n"]]) {
    const { state, importa, visto, nota } = await mesa({ note: pista({ visibility: "gm_only", ...guardada }) });
    await importa(arquivo(linhas));
    assert.equal(nota().visibility, "gm_only", JSON.stringify(guardada));
    assert.deepEqual(visto().notesById, {});
    assert.match(state.campaignNotice, /Só você vê: parte dela não estava no arquivo/);
  }
  const { importa, nota } = await mesa({ note: pista({ visibility: "gm_only" }) });
  await importa(arquivo("titulo: Pista\n"));
  assert.equal(nota().visibility, "shared", "o arquivo mostrava tudo o que a mesa recebe");
});

test("citação depois de linha em branco no fim do bloco de segredo continua segredo", async () => {
  for (const resto of ["\n> Segunda parte secreta\n", "\n\n\n  > Segunda parte\nsecreta\n\n> Terceira parte secreta\n"]) {
    const { state, importa, visto, nota } = await mesa();
    await importa(noteToMarkdown(nota()) + resto);
    assert.equal(nota().publicMarkdown, "O duque mente.");
    assert.doesNotMatch(JSON.stringify(visto()), /parte|secreta/);
    assert.match(nota().gmSecretMarkdown, /Conde vampiro[\s\S]*secreta/);
    assert.match(state.campaignNotice, /foi para o Segredo do Mestre/);
  }
  const { importa, nota } = await mesa();
  await importa(`${noteToMarkdown(nota())}\nEscrito depois, para a mesa.\n`);
  assert.match(nota().publicMarkdown, /Escrito depois, para a mesa\./, "texto comum depois do bloco segue público");
});

const OGRO = "---\ntipo: npc\nnome: Nina\n---\nGuarda a chave do cofre.\n";

test("NPC com o id da ficha de uma jogadora: nada entra nela sem escolha, e a outra ficha nasce só do Mestre", async () => {
  for (const md of [OGRO, OGRO.replace("tipo: npc", "tipo: ficha\nid: nina")]) {
    const { state, store, importa, visto, ficha } = await mesa({ sheet: fichaDe(BIA) });
    state.syncPeer = { getPeerNames: () => ({ [BIA]: "Bia" }) };
    const antes = structuredClone(ficha());
    const out = await importa(md);
    assert.equal(out.ok, false);
    assert.deepEqual(ficha(), antes, "nada foi trocado");
    assert.match(state.campaignNotice, /A ficha "Nina" é de Bia/);
    const html = renderDungeonView({ screen: "acampamento", state });
    assert.match(html, /Criar outra ficha/);
    assert.match(html, /Trocar a ficha de Bia/);
    state.syncPeer = null;
    await ACTION_HANDLERS["confirm-restore"](state, { dataset: { asNew: "1" } }, null, { store });
    assert.deepEqual(ficha(), antes);
    const nova = Object.values(state.campaignDoc.sheetsById).find((s) => /cofre/.test(s.sheet_meta.notes_public));
    assert.notEqual(nova.character_id, "nina");
    assert.equal(nova.owner_pubkey_p256, "");
    assert.doesNotMatch(nova.sheet_meta.notes_public, /Traiu/, "nada da ficha de Bia vai junto");
    assert.doesNotMatch(JSON.stringify(visto(BIA)), /cofre/);
    assert.equal(state.pendingRestore, null);
  }
});

test("ficha de jogadora: trocar pede a confirmação, e quem é dona pelo token também conta", async () => {
  const { state, store, importa, ficha } = await mesa({ sheet: fichaDe("") });
  const scene = Object.values(state.campaignDoc.scenesById)[0];
  scene.tokens = [{ ...scene.tokens[0], sheetId: "nina", ownerRouteId: BIA }];
  await importa(sheetToMarkdown(ficha()).replace("Traiu", "Salvou"));
  assert.match(ficha().sheet_meta.notes_public, /Traiu/);
  assert.match(state.campaignNotice, /é de outra pessoa da mesa/);
  await ACTION_HANDLERS["confirm-restore"](state, { dataset: {} }, null, { store });
  assert.match(ficha().sheet_meta.notes_public, /Salvou/);
  const minha = await mesa();
  await minha.importa(sheetToMarkdown(minha.ficha()).replace("Traiu", "Salvou"));
  assert.match(minha.ficha().sheet_meta.notes_public, /Salvou/, "a ficha do Mestre entra direto");
});

test("GURPS: exportar e importar não inventa os atributos da 5e", async () => {
  const base = fichaDe(GM, { system: { id: "gurps4e", version: 1 } });
  const abilities = { st: 13, dx: 11, iq: 10, ht: 12 };
  const { importa, ficha } = await mesa({ sheet: { ...base, attributes_lww: { ...base.attributes_lww, abilities } } });
  const md = sheetToMarkdown(ficha());
  assert.doesNotMatch(md, /for: 10/);
  await importa(md);
  assert.deepEqual(ficha().attributes_lww.abilities, abilities);
  await importa(md.replace("---\n\n", "atributos:\n  for: 10\n  des: 10\n---\n\n"));
  assert.deepEqual(ficha().attributes_lww.abilities, abilities, "nem de um arquivo antigo");
});

test("trocar o sistema de uma ficha do Tormenta20: proficiência e ação passam a ser as do novo", async () => {
  const cria = async () => {
    const m = await mesa();
    await finishQuick(m.state, "Tuca", { store: m.store, systemId: "t20" });
    await applySheetLevelUp(m.state, m.store);
    return m;
  };
  const ataque = (s) => s.sheet_meta.clickable_actions.find((a) => a.id === "act-ataque");
  const { state, store } = await cria();
  await updateSheetBasicInfo(state, { system: "5e" }, { store });
  assert.equal(state.sheet.attributes_lww.level, 2);
  assert.equal(resolveSheetVars(state.sheet).prof, 2);
  assert.equal(ataque(state.sheet).roll, "1d20+@for+@prof");
  const g = await cria();
  await updateSheetBasicInfo(g.state, { system: "gurps4e" }, { store: g.store });
  assert.ok(isHiddenSeed(ataque(g.state.sheet), "gurps4e"), "a ação do Tormenta20 não aparece em GURPS");
});
