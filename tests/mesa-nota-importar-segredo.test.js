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
import { markdownToNote, markdownToSheet, noteToMarkdown, readCanvasFile, sheetToMarkdown, splitGmSecrets } from "../client/js/dungeon/obsidian-bridge.js";
import { renderNoteForm, renderNotesPanel } from "../client/js/dungeon/screen-notes.js";
import { projectStateForPlayer, reduceCampaign } from "../client/js/dungeon/vtt-reducer.js";
import { createCampaign, createNoteDoc } from "../client/js/dungeon/vtt-schema.js";
import { createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";
import { filterOpForPlayer } from "../client/js/dungeon/vtt-sync.js";

const GM = "vx_gm";
const S = "O conde é vampiro";
const nota = (extra) => createNoteDoc({ id: "pista", title: "Pista", visibility: "shared", ...extra });

async function gmSession(notes = []) {
  const backend = createMemoryVttBackend();
  const store = createVttStore(backend);
  const camp = createCampaign({ id: "camp-imp", name: "Mesa", gmRouteId: GM });
  const saved = await store.saveCampaign({ ...camp, notesById: Object.fromEntries(notes.map((n) => [n.id, n])) });
  const state = createDungeonSessionState({ viewerRole: "gm", campaignId: saved.id, syncPeer: null });
  state.vttKeypair = { routeId: GM };
  hydrateStateFromCampaign(state, saved);
  return { state, store, backend };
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

const PORTAS = "A sala tem duas portas.\n%% Armadilha\n> [!gm] CD 15 %%\nHá um baú.\n%% SEGREDO o conde é vampiro\n> [!gm] CD 20 %%\nFim.";
const MEIO = "Entrada.\n> [!gm] a %% b\no conde é vampiro\n> [!gm] c %% d\nFim.";

/** O mesmo texto por todas as portas de entrada: formulário, `.md` de fora, `.md` da exportação antiga, ficha e cartão de quadro. */
const PORTAS_DE_ENTRADA = {
  nota: (t) => splitGmSecrets(t),
  md: (t) => markdownToNote(`---\ntitulo: Pista\n---\n${t}`),
  mdAntigo: (t) => markdownToNote(`---\ntipo: nota\nid: pista\n---\n${t}`),
  mdNovo: (t) => markdownToNote(`---\ntipo: nota\nid: pista\nvisibilidade: shared\nsegredo: bloco\n---\n${t}\n\n> [!gm] Segredo do Mestre\n> outro`),
  ficha: (t) => {
    const meta = markdownToSheet(`---\ntipo: ficha\nnome: Lyra\n---\n${t}`).sheet_meta;
    return { publicMarkdown: meta.notes_public, gmSecretMarkdown: meta.notes_gm };
  },
  quadro: (t) => {
    const { note } = readCanvasFile(JSON.stringify({ nodes: [{ id: "a", type: "text", text: t }] }), "Quadro");
    return { publicMarkdown: note.canvasJson.nodes[0].text, gmSecretMarkdown: note.gmSecretMarkdown };
  },
};

test("%% que abre ou fecha dentro de um callout: o que está entre os sinais não chega à mesa, por nenhuma entrada", () => {
  for (const [nome, entrar] of Object.entries(PORTAS_DE_ENTRADA)) {
    for (const texto of [PORTAS, MEIO]) {
      const out = entrar(texto);
      assert.doesNotMatch(out.publicMarkdown, /conde|Armadilha|CD \d/, `${nome}: ${texto}`);
      assert.match(out.gmSecretMarkdown, /conde/, `${nome}: nada se perde`);
    }
  }
});

test("callout com recuo, em citação, em lista ou depois de qualquer quebra de linha é segredo", () => {
  const formas = [
    `  > [!gm] ${S}`, `\t> [!gm] x\n\t> ${S}`, `> > [!gm] x\n> > ${S}`, `- > [!gm] ${S}`, `1. > [!GM]- x\n   > ${S}`, `- [ ] > [!gm] ${S}`,
    `> - [!gm] ${S}`, ...["\r", "\r\n", "\u2028", "\u2029"].map((br) => `oi${br}> [!gm] x${br}> ${S}`),
    `> [!gm ${S}`, `> [!gm ${S} %% x] y %%`, `> [!g%%a%%m] ${S}`,
  ];
  for (const forma of formas) {
    for (const [nome, entrar] of Object.entries(PORTAS_DE_ENTRADA)) {
      const out = entrar(`Carta.\n\n${forma}\n\nFim.`);
      assert.doesNotMatch(out.publicMarkdown, /conde/, `${nome}: ${JSON.stringify(forma)}`);
      assert.match(out.publicMarkdown, /Carta/, nome);
    }
  }
  assert.equal(splitGmSecrets("> citação\n> [!nota] oi").hadSecrets, false, "outros callouts seguem públicos");
});

/** O corte de antes, copiado como era (`%%` primeiro, depois callouts por `\\r?\\n`): o que ele escondia não pode reaparecer. */
function publicoDeAntes(texto) {
  const semPares = texto.replace(/%%([\s\S]*?)%%/g, "");
  const fica = [];
  let dentro = false;
  for (const linha of semPares.split(/\r?\n/)) {
    dentro = dentro ? /^>\s?/.test(linha) : /^>\s*\[!gm\b[^\]]*\](.*)$/i.test(linha);
    if (!dentro) fica.push(linha);
  }
  return fica.join("\n");
}

/** Linhas de verdade: `\\n` e `\\r\\n`, ou `\\r` quando o texto só tem ele. As outras quebras abrem um callout, mas não o fecham. */
const linhasDe = (texto) => texto.split(texto.includes("\n") ? /\r?\n/ : /\r/);

/** Palavras que alguma das leituras do texto marca como segredo; escrito à parte do código, letra a letra. */
function marcadas(texto) {
  const linhas = linhasDe(texto);
  const foraDosCallouts = [];
  const secretas = [];
  let dentro = false;
  for (const linha of linhas) {
    dentro = dentro && linha.trim().startsWith(">");
    for (const pedaco of linha.split(/[\r\v\f\u0085\u2028\u2029]/)) {
      dentro ||= />.*\[!gm\]/.test(pedaco);
      if (dentro) secretas.push(pedaco.replace(/^.*?(?=>[\s>-]*\[!gm\])/, "")); // o que vem antes do callout na linha não é dele
      else foraDosCallouts.push(pedaco);
    }
  }
  const temCallout = secretas.length > 0;
  for (const leitura of [linhas.join("\n"), foraDosCallouts.join("\n")]) {
    const partes = leitura.split("%%");
    const semPar = partes.length % 2 === 0;
    partes.forEach((parte, i) => {
      const abertaNoFim = semPar && i === partes.length - 1;
      if (i % 2 === 1 && (!abertaNoFim || partes.length > 2 || temCallout)) secretas.push(parte);
    });
  }
  const palavras = (t) => t.match(/w\d+/g) || [];
  const jaEscondidas = texto.includes("\n") ? palavras(texto).filter((w) => !palavras(publicoDeAntes(texto)).includes(w)) : [];
  return new Set([...palavras(secretas.join(" ")), ...jaEscondidas]);
}

test("casos gerados: nada que alguma leitura marca como segredo aparece no texto público, e nenhuma palavra se perde", () => {
  let semente = 20261224;
  const sorteio = (n) => { semente = (semente * 48271) % 2147483647; return semente % n; };
  const pecas = ["w", "w", "%%", "%% w", "w %%", "%%w%%", "> [!gm] w", "> [!gm] w %%", "> [!gm] %% w", "> [!gm]", "> w", "> w %%", "> w\u2028w", "> w\rw", "> [!gm] w\u2029w", "> [!gm] w\vw", "%%w%%> w", "  > [!gm] w", "> > [!gm] w", "- > [!gm] w %%", "- w", ""];
  const quebras = ["\n", "\n", "\n\n", "\r\n", "\r", "\r\r\n", "\u2028", "\u2029", "\v", "\f", "\u0085", " "];
  let comSegredo = 0;
  for (let caso = 0; caso < 6000; caso += 1) {
    let n = 0;
    let texto = "";
    for (let i = 1 + sorteio(9); i > 0; i -= 1) texto += pecas[sorteio(pecas.length)].replace(/w/g, () => `w${(n += 1)}`) + quebras[sorteio(quebras.length)];
    const secretas = marcadas(texto);
    if (secretas.size) comSegredo += 1;
    for (const [nome, entrar] of Object.entries(PORTAS_DE_ENTRADA)) {
      const out = entrar(texto);
      const publicas = out.publicMarkdown.match(/w\d+/g) || [];
      assert.deepEqual(publicas.filter((w) => secretas.has(w)), [], `${nome}: ${JSON.stringify(texto)}`);
      const todas = new Set([...publicas, ...(out.gmSecretMarkdown.match(/w\d+/g) || [])]);
      assert.equal(todas.size, n, `${nome}: perdeu palavra em ${JSON.stringify(texto)}`);
    }
  }
  assert.ok(comSegredo > 3000, "o sorteio cobre textos com segredo");
});

test("o bloco do arquivo novo mexido em outro editor: linha com recuo ou colada nele continua segredo", () => {
  const md = `---\ntipo: nota\nid: pista\nvisibilidade: shared\nsegredo: bloco\n---\nCarta 50%%\n\n> [!gm] Segredo do Mestre\n> um\n  > ${S}\n${S}\n\nFim.`;
  const note = markdownToNote(md);
  assert.equal(note.publicMarkdown, "Carta 50%%\n\nFim.");
  assert.match(note.gmSecretMarkdown, /conde[^]*conde/);
});

test("cartão antigo cortado, com um %% só: a lista não o oferece à mesa, e salvar em Editar separa", async () => {
  for (const text of [`Porta. %%${S} ${"x".repeat(5000)}%%`.slice(0, 4000), ` - > [!gm] ${S}`, PORTAS]) {
    const { state, store } = await gmSession([nota({ visibility: "gm_only", canvasJson: JSON.parse(canvas(["Porta norte", text])) })]);
    const html = renderNotesPanel(state);
    assert.doesNotMatch(html, /data-next-vis="shared"/, text.slice(0, 60));
    assert.match(html, /Há segredo dentro do quadro/);
    const fields = { "[name=noteTitle]": "Pista", "[name=noteText]": "", "[name=noteSecret]": "", "[name=noteVisibility]:checked": "shared" };
    const form = { dataset: { noteId: "pista" }, querySelector: (sel) => (sel in fields ? { value: fields[sel] } : null) };
    await dispatchDungeonFormSubmit("note-form", state, form, { viewOpts: { store }, settle: (p) => p });
    assert.match(playerCopy(state), /Porta norte/);
    assert.doesNotMatch(playerCopy(state), /conde/);
  }
});

test("importar por cima de nota já mostrada: o aparelho do jogador é avisado antes, em .md e em .canvas", async () => {
  const arquivos = [{ name: "pista.md", bytes: "---\nid: pista\n---\nTexto novo" }, { name: "pista.canvas", bytes: canvas(["Porta norte"]) }];
  for (const arquivo of arquivos) {
    const { state, store, backend } = await gmSession([nota({ publicMarkdown: "Cartaz" })]);
    const antes = state.campaignDoc;
    await importCampaignFile(state, arquivo, { store });
    const ops = (await backend.getOpsByCampaign("camp-imp")).map((row) => row.op).sort((a, b) => a.lamport - b.lamport);
    let campaign = antes;
    const enviadas = ops.map((op) => { campaign = reduceCampaign(campaign, op); return filterOpForPlayer(campaign, op, "vx_j"); });
    assert.deepEqual(ops.map((op) => op.type), ["NOTE_VISIBILITY", "NOTE_UPSERT"], arquivo.name);
    assert.ok(enviadas.some((out) => out?.refreshSnapshot), `${arquivo.name}: o jogador recebe a cópia nova, sem a nota`);
    assert.doesNotMatch(JSON.stringify(enviadas), /Texto novo|Porta/);
    assert.equal(only(state).visibility, "gm_only");
  }
});

test("quebra que não é fim de linha, dentro de um callout: não o encerra, no cabeçalho nem na continuação", () => {
  for (const br of ["\u2028", "\u2029", "\v", "\f", "\u0085", "\r"]) {
    for (const bloco of [`> [!gm] Verdade${br}${S}`, `> [!gm] Verdade\n> A carta mente${br}${S}`, `> [!gm] Verdade${br}${S}\n> 5%% a %%b%%`]) {
      for (const [nome, entrar] of Object.entries(PORTAS_DE_ENTRADA)) {
        const out = entrar(`Carta.\n\n${bloco}\n\nFim.`);
        assert.doesNotMatch(out.publicMarkdown, /conde|mente/, `${nome}: ${JSON.stringify(br)}`);
        assert.match(out.gmSecretMarkdown, /conde/, nome);
      }
    }
    assert.doesNotMatch(markdownToNote(`---\ntitulo: P\n---\n> [!gm] x${br}${S}`).publicMarkdown, /conde/, "corpo de uma linha só");
  }
  const soCr = splitGmSecrets(`Carta.\r\r> [!gm] x\r> ${S}\r\rFim.`);
  assert.deepEqual([soCr.publicMarkdown, soCr.gmSecretMarkdown], ["Carta.\n\nFim.", `x\n${S}`], "arquivo que só usa CR: ali ele é a quebra de linha");
});

const AVISO = /Parte do texto foi para o Segredo do Mestre\. Confira em Editar\./;

test("quando o corte leva parte do texto, o Mestre é avisado ao salvar e ao importar", async () => {
  const importar = async (name, bytes) => {
    const { state, store } = await gmSession();
    await importCampaignFile(state, { name, bytes }, { store });
    return state.campaignNotice;
  };
  assert.match(await importar("a.md", "# A\n50%% hoje\n\n> [!gm] x"), AVISO);
  assert.match(await importar("a.canvas", canvas(["Porta", "100%% cheia"])), AVISO);
  assert.doesNotMatch(await importar("a.md", "# A\n50%% hoje"), AVISO);
  assert.doesNotMatch(await importar("a.canvas", canvas(["Porta"])), AVISO);
  assert.doesNotMatch(await importar("a.md", noteToMarkdown(nota({ publicMarkdown: "50%% hoje", gmSecretMarkdown: S }))), AVISO, "o segredo já era segredo");

  const salvar = async (texto, guardada) => {
    const { state, store } = await gmSession(guardada ? [guardada] : []);
    const fields = { "[name=noteTitle]": "Pista", "[name=noteText]": texto, "[name=noteSecret]": "", "[name=noteVisibility]:checked": "shared" };
    const form = { dataset: { noteId: guardada?.id || "" }, querySelector: (sel) => (sel in fields ? { value: fields[sel] } : null) };
    await dispatchDungeonFormSubmit("note-form", state, form, { viewOpts: { store }, settle: (p) => p });
    return state.campaignNotice;
  };
  assert.match(await salvar("Loja: 50%% hoje\n\n> [!gm] x"), AVISO);
  assert.match(await salvar("Loja", nota({ canvasJson: JSON.parse(canvas(["100%% cheia"])) })), AVISO);
  assert.doesNotMatch(await salvar("Loja: 50%% hoje"), AVISO);
});
