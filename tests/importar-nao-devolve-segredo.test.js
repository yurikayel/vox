/**
 * @file Importar um `.md` não devolve à mesa o que já é segredo guardado: nem com o bloco mexido no editor, nem de um arquivo
 * antigo, nem na nota particular. Uma nota fechada não reabre pelo arquivo, e os avisos dizem o que ficou à vista. As
 * combinações sorteadas comparam o que quem joga recebe (`projectStateForPlayer`) antes e depois de importar.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { ACTION_HANDLERS } from "../client/js/dungeon/dungeon-controller-actions.js";
import { renderDungeonView, wireDungeonView } from "../client/js/dungeon/dungeon-controller.js";
import { importCampaignFile, updateSheetBasicInfo } from "../client/js/dungeon/dungeon-persistence.js";
import { resolveSheetVars } from "../client/js/dungeon/dice-engine.js";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { hydrateStateFromCampaign } from "../client/js/dungeon/dungeon-sync-bridge.js";
import { markdownToSheet, noteToMarkdown, sheetToMarkdown } from "../client/js/dungeon/obsidian-bridge.js";
import { finishQuick } from "../client/js/dungeon/sheet-wizard.js";
import { projectStateForPlayer } from "../client/js/dungeon/vtt-reducer.js";
import { createCampaign, createNoteDoc } from "../client/js/dungeon/vtt-schema.js";
import { createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";

const GM = "vx_gm";
const BIA = "vx_bia";
const BLOCO = "> [!gm] Segredo do Mestre";
const UM = "O conde é vampiro.";
const DOIS = "A chave está no poço.";
const pista = (extra = {}) => createNoteDoc({ id: "pista", title: "Pista", visibility: "shared", publicMarkdown: "Carta rasgada.", gmSecretMarkdown: `${UM}\n\n${DOIS}`, ...extra });
const nina = (publico = "Canta bem.", segredo = "") => {
  const base = markdownToSheet("---\ntipo: ficha\nid: nina\nnome: Nina\n---\n");
  return { ...base, owner_pubkey_p256: BIA, sheet_meta: { ...base.sheet_meta, notes_public: publico, notes_gm: segredo } };
};

async function mesa({ note = pista(), sheet = nina() } = {}) {
  const store = createVttStore(createMemoryVttBackend());
  const saved = await store.saveCampaign(createCampaign({ id: "camp-d", name: "Mesa", gmRouteId: GM, activeSheetId: "nina", sheetsById: { nina: sheet }, notesById: { pista: note } }));
  const state = createDungeonSessionState({ viewerRole: "gm", campaignId: saved.id, syncPeer: null });
  state.vttKeypair = { routeId: GM };
  hydrateStateFromCampaign(state, saved);
  const clica = (dataset = {}) => ACTION_HANDLERS["confirm-restore"](state, { dataset }, null, { store });
  const importa = async (bytes) => {
    const out = await importCampaignFile(state, { name: "arquivo.md", bytes }, { store });
    return state.pendingRestore ? clica() : out;
  };
  const visto = () => ["vx_outro", BIA].map((quem) => JSON.stringify(projectStateForPlayer(state.campaignDoc, "player", quem))).join("\n");
  return { store, state, importa, clica, visto, nota: () => state.campaignDoc.notesById.pista, ficha: () => state.campaignDoc.sheetsById.nina };
}
const SEGREDO = /vampiro|poço/;
const semSinal = (md) => md.replace(`> \n> ${DOIS}`, `\n${DOIS}`);

test("o parágrafo que já era segredo continua segredo sem o '>' depois da linha em branco", async () => {
  for (const visibility of ["shared", "player_private"]) {
    const { state, importa, visto, nota } = await mesa({ note: pista({ visibility, ownerRouteId: BIA }) });
    const md = semSinal(noteToMarkdown(nota()));
    assert.match(md, /\n\nA chave está no poço\.\n$/, "o arquivo está como o editor deixou");
    await importa(md);
    assert.equal(nota().visibility, visibility);
    assert.doesNotMatch(visto(), SEGREDO);
    assert.match(visto(), /Carta rasgada/);
    assert.match(nota().gmSecretMarkdown, /vampiro[\s\S]*poço/, "nada se perde");
    assert.match(state.campaignNotice, /já era segredo e continua só com você/);
  }
});

test("arquivo exportado antes de o trecho virar segredo não o devolve, inteiro ou no meio de uma linha", async () => {
  for (const corpo of [`Carta rasgada.\n\n${UM}`, `Carta rasgada.\n${UM}`, `Carta rasgada. ${UM}`, `Carta rasgada.\n\n- **O conde** é\n  vampiro`]) {
    const { state, importa, visto, nota, ficha } = await mesa({ sheet: nina("Canta bem.", UM) });
    await importa(`---\ntipo: nota\nid: pista\ntitulo: Pista\nvisibilidade: shared\n---\n${corpo}\n`);
    assert.doesNotMatch(visto(), SEGREDO, corpo);
    assert.match(nota().gmSecretMarkdown, /vampiro/);
    assert.match(state.campaignNotice, /já era segredo e continua só com você/);
    await importa(`---\ntipo: ficha\nid: nina\nnome: Nina\n---\n${corpo}\n`);
    assert.doesNotMatch(visto(), SEGREDO, `ficha: ${corpo}`);
    assert.match(ficha().sheet_meta.notes_gm, /vampiro/);
    assert.match(state.campaignNotice, /já era segredo e continua só com você/);
  }
});

test("o que a mesa já via segue à vista, mesmo citado no segredo", async () => {
  const { state, importa, nota } = await mesa({ note: pista({ gmSecretMarkdown: "Carta rasgada.\n\nÉ falsa." }) });
  await importa(noteToMarkdown(nota()).replace("Carta rasgada.\n\n>", "Carta rasgada.\n\nHá um selo.\n\n>"));
  assert.equal(nota().publicMarkdown, "Carta rasgada.\n\nHá um selo.");
  assert.doesNotMatch(state.campaignNotice, /já era segredo/);
});

test("título do bloco recolhido, com outra caixa, sem a linha 'segredo: bloco' ou em dois blocos: tudo é segredo", async () => {
  const mexidas = [
    (md) => md.replace("[!gm] ", "[!gm]- "),
    (md) => md.replace("[!gm] ", "[!GM]+ "),
    (md) => md.replace("Segredo do Mestre", "segredo do mestre"),
    (md) => md.replace("segredo: bloco\n", ""),
    (md) => `${md}\n${BLOCO}\n> Outro segredo\n`,
  ];
  for (const [i, mexe] of mexidas.entries()) {
    const { importa, visto, nota, state } = await mesa();
    await importa(`${mexe(noteToMarkdown(nota()))}\n> Terceira parte nova\n`);
    assert.doesNotMatch(visto(), /vampiro|poço|Outro segredo|Terceira/, `caso ${i}`);
    for (const parte of [/vampiro/, /poço/, /Terceira parte nova/]) assert.match(nota().gmSecretMarkdown, parte);
    assert.doesNotMatch(nota().gmSecretMarkdown, /\[!gm\]/i, "o título do bloco não vira texto");
    assert.doesNotMatch(state.campaignNotice, /segredo guardado ficou/, "o arquivo trouxe o segredo");
  }
});

test("nota fechada no app não reabre por um arquivo antigo; mostrar é escolha, e o aviso diz quem vê", async () => {
  const { store, state, importa, visto, nota } = await mesa({ note: pista({ visibility: "gm_only", gmSecretMarkdown: "" }) });
  await importa(noteToMarkdown(pista({ gmSecretMarkdown: "" })));
  assert.equal(nota().visibility, "gm_only");
  assert.doesNotMatch(visto(), /Carta rasgada/);
  assert.match(state.campaignNotice, /Só você vê: a nota estava fechada aqui/);
  await ACTION_HANDLERS["note-toggle-vis"](state, { dataset: { noteId: "pista", nextVis: "shared" } }, null, { store });
  assert.match(visto(), /Carta rasgada/);
  assert.match(state.campaignNotice, /A mesa toda vê/);
  await importa(noteToMarkdown(nota()));
  assert.match(state.campaignNotice, /A mesa toda vê/);
});

test("texto novo depois do bloco segue público, e o aviso diz isso", async () => {
  const { state, importa, nota, ficha } = await mesa({ sheet: nina("Canta bem.", UM) });
  await importa(`${noteToMarkdown(nota())}\nEscrito depois.\n`);
  assert.match(nota().publicMarkdown, /Escrito depois\./);
  assert.match(state.campaignNotice, /O texto depois do bloco de segredo ficou à vista da mesa\./);
  await importa(`${sheetToMarkdown(ficha())}\nEscrito depois.\n`);
  assert.match(state.campaignNotice, /O texto depois do bloco de segredo ficou à vista de quem joga com a ficha\./);
  await importa(noteToMarkdown(nota()));
  assert.doesNotMatch(state.campaignNotice, /depois do bloco/);
});

test("a pergunta da ficha tem 'Não importar', diz de quem ela é ao lado dos botões, e não deixa texto sem botão", async () => {
  const { state, store, clica, ficha } = await mesa();
  const pergunta = () => importCampaignFile(state, { name: "npc.md", bytes: "---\ntipo: npc\nnome: Nina\n---\nGuarda o cofre.\n" }, { store });
  const tela = () => renderDungeonView({ screen: "acampamento", state });
  const antes = structuredClone(ficha());
  await pergunta();
  assert.match(tela(), /<p[^>]*>A ficha &quot;Nina&quot; é de outra pessoa da mesa\.[^<]*<\/p>\s*<div[^>]*role="group"/);
  assert.match(tela(), /data-pick="skip"[^>]*>Não importar</);
  await clica({ pick: "skip" });
  assert.deepEqual(ficha(), antes);
  assert.equal(Object.keys(state.campaignDoc.sheetsById).length, 1);
  assert.doesNotMatch(tela(), /Não importar|escolha criar/);
  assert.match(tela(), /Arquivo não importado\. Nada mudou\./);
  await pergunta();
  const host = { dataset: {}, isConnected: true, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], ownerDocument: { querySelector: () => null } };
  wireDungeonView(host, { screen: "mesa", state, store })();
  assert.doesNotMatch(tela(), /Não importar|escolha criar/, "sair e voltar: nem o texto nem os botões");
});

test("etiqueta mantida entra no aviso, e 'tags: []' a tira", async () => {
  const { state, importa, nota } = await mesa({ note: pista({ tags: ["vampiro"], gmSecretMarkdown: "" }) });
  const md = noteToMarkdown(nota());
  await importa(md.replace("tags:\n  - vampiro\n", ""));
  assert.deepEqual(nota().tags, ["vampiro"]);
  assert.match(state.campaignNotice, /As etiquetas guardadas ficaram, porque o arquivo não as traz\. Para tirar, escreva "tags: \[\]" no arquivo\./);
  await importa(md.replace("tags:\n  - vampiro\n", "tags: []\n"));
  assert.deepEqual(nota().tags, []);
  assert.doesNotMatch(state.campaignNotice, /etiquetas/);
});

test("ataque de exemplo: do Tormenta20 para GURPS e depois 5e volta a somar a proficiência", async () => {
  const { state, store } = await mesa();
  await finishQuick(state, "Tuca", { store, systemId: "t20" });
  for (const system of ["gurps4e", "5e"]) await updateSheetBasicInfo(state, { system }, { store });
  assert.equal(state.sheet.sheet_meta.clickable_actions.find((a) => a.id === "act-ataque").roll, "1d20+@for+@prof");
});

test("o arquivo da ficha leva o sistema, e a cópia nasce com ele", async () => {
  const base = nina();
  const t20 = { ...base, system: { id: "t20", version: 1 }, attributes_lww: { ...base.attributes_lww, abilities: { ...base.attributes_lww.abilities, str: 14 } } };
  const { state, store, clica } = await mesa({ sheet: t20 });
  await importCampaignFile(state, { name: "nina.md", bytes: sheetToMarkdown(t20) }, { store });
  await clica({ pick: "new" });
  const copia = state.campaignDoc.sheetsById["nina-2"];
  assert.equal(copia.system?.id, "t20");
  assert.equal(resolveSheetVars(copia).for, 4);
  assert.equal(markdownToSheet("---\ntipo: ficha\nnome: X\nsistema: inventado\n---\n").system, undefined, "sistema desconhecido não entra");
});

/** Sorteio repetível (mulberry32). */
function dado(semente) {
  let a = semente;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const FRASES = ["O conde é vampiro.", "A chave está no poço.", "Há um dragão na torre.", "O duque mente ao rei.", "Traidora.", "A ponte cai à noite."];
const MARCA = /vampiro|poço|dragão|duque|Traidora|ponte/g;
const MEXIDAS = [
  (md) => md,
  (md) => md.replace(/^> $/gm, ""),
  (md) => md.replace(/^> \n> /gm, "\n"),
  (md) => md.replace("[!gm] ", "[!gm]- "),
  (md) => md.replace("Segredo do Mestre", "SEGREDO DO MESTRE"),
  (md) => md.replace("segredo: bloco\n", ""),
  (md) => md.replace(BLOCO, `${BLOCO}\n`),
  (md) => md.replace(BLOCO, `${BLOCO}\n> Outra coisa.\n\n${BLOCO}`),
  (md) => md.replace(/^> (?!\[)/gm, ""),
  (md) => md.replaceAll("\n", "\r\n"),
  (md) => md.replace(BLOCO, `---\n\n${BLOCO}`),
];

test("sorteio: nenhuma importação mostra a quem joga um segredo guardado que ele não via", async () => {
  const sorte = dado(7182);
  const um = (lista) => lista[Math.floor(sorte() * lista.length)];
  const alguns = () => FRASES.filter(() => sorte() < 0.4);
  const marcas = (texto) => new Set(texto.match(MARCA) || []);
  for (let n = 0; n < 600; n += 1) {
    const segredo = alguns();
    const publico = FRASES.filter((f) => !segredo.includes(f) && sorte() < 0.4);
    const eraPublico = [...publico, ...segredo.filter(() => sorte() < 0.5)]; // antes de o trecho virar segredo no app
    const junta = um(["\n\n", "\n", " "]);
    const agora = { text: publico.join("\n\n"), secret: segredo.join(um(["\n\n", "\n"])) };
    const antigo = sorte() < 0.5 ? agora : { text: eraPublico.join(junta), secret: um([agora.secret, ""]) };
    const visibility = um(["shared", "gm_only", "player_private"]);
    const m = await mesa({ note: pista({ visibility, ownerRouteId: BIA, publicMarkdown: agora.text, gmSecretMarkdown: agora.secret }), sheet: nina(agora.text, agora.secret) });
    const via = marcas(m.visto());
    const mexe = um(MEXIDAS);
    const nota = mexe(noteToMarkdown(pista({ visibility: um(["shared", visibility]), ownerRouteId: BIA, publicMarkdown: antigo.text, gmSecretMarkdown: antigo.secret })));
    const ficha = mexe(sheetToMarkdown(nina(antigo.text, antigo.secret)));
    await m.importa(nota);
    await m.importa(ficha);
    const secretas = marcas(agora.secret);
    const vazou = [...marcas(m.visto())].filter((x) => secretas.has(x) && !via.has(x));
    assert.deepEqual(vazou, [], `caso ${n}\nguardado: ${JSON.stringify(agora)}\nnota:\n${nota}\nficha:\n${ficha}`);
    const guardado = JSON.stringify(m.state.campaignDoc);
    for (const x of secretas) assert.ok(guardado.includes(x) || !antigo.secret.includes(x), `caso ${n}: ${x} se perdeu`);
  }
});
