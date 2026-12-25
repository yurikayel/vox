/**
 * @file Remover uma ação (×) ou um item da mochila (Remover) na Ficha não perde o foco (WCAG 2.4.3): ele vai ao botão do
 * vizinho seguinte, ao do anterior se o removido era o último, ou ao título da seção quando a lista esvazia. O que foi
 * removido fica no aviso da Ficha (`<p class="dungeon-inline-status">`, sem `role`) e é anunciado pela região viva fixa
 * dos avisos da Mesa (`state.noticePending`), sem região viva nova dentro da tela.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { renderDungeonView, wireDungeonView } from "../client/js/dungeon/dungeon-controller.js";
import { addCustomSheetAction, mutateSheetInventory, removeCustomSheetAction } from "../client/js/dungeon/dungeon-persistence.js";
import { createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";

const HOSTIL = `Tio "Z" <b>`;
const HOSTIL_ESC = "Tio &quot;Z&quot; &lt;b&gt;";

function datasetDe(attrs) {
  return Object.fromEntries(Object.entries(attrs).filter(([k]) => k.startsWith("data-")).map(([k, v]) => [k.slice(5).replace(/-(\w)/g, (_x, c) => c.toUpperCase()), v]));
}

/** Casa os `[attr="valor"]` do seletor (é tudo o que a Ficha usa para achar botões e títulos). */
function casa(el, sel) {
  const pares = [...sel.matchAll(/\[([\w-]+)(?:="([^"]*)")?\]/g)].map((m) => [m[1], m[2]]);
  return pares.length > 0 && pares.every(([k, v]) => (v === undefined ? k in el.attrs : el.attrs[k] === v));
}

/** Contêiner falso: lê do HTML gravado os controles com `data-*` e registra cada `focus()` em `focados`. */
function criarTela(state) {
  const listeners = {};
  const focados = [];
  const tela = {
    dataset: {},
    innerHTML: "",
    focados,
    ownerDocument: { activeElement: null },
    contains: () => true,
    addEventListener: (nome, fn) => { listeners[nome] = fn; },
    /** Os mesmos objetos enquanto o HTML não muda, como os nós de um DOM de verdade (`indexOf` do vizinho depende disso). */
    elementos() {
      if (this.cache?.html === this.innerHTML) return this.cache.lista;
      const lista = [...this.innerHTML.matchAll(/<(button|h2|h3)\b([^>]*)>/g)]
        .map((m) => {
          const attrs = Object.fromEntries([...m[2].matchAll(/([\w-]+)(?:="([^"]*)")?/g)].map((a) => [a[1], a[2] ?? ""]));
          return { tag: m[1], attrs, dataset: datasetDe(attrs), focus() { focados.push(this); } };
        })
        .filter((e) => Object.keys(e.attrs).some((k) => k.startsWith("data-")));
      this.cache = { html: this.innerHTML, lista };
      return lista;
    },
    querySelectorAll(sel) { return this.elementos().filter((e) => casa(e, sel)); },
    /** Seletores consultados, na ordem: o foco por seletor fixo (`#id`) mira elementos que a tela falsa não monta. */
    consultas: [],
    querySelector(sel) { this.consultas.push(sel); return this.querySelectorAll(sel)[0] ?? null; },
    botoes(acao) { return this.elementos().filter((e) => e.attrs["data-dungeon"] === acao); },
  };
  const opts = { screen: "ficha", state, store: createVttStore(createMemoryVttBackend()) };
  tela.innerHTML = renderDungeonView(opts);
  wireDungeonView(tela, opts);
  tela.clicar = (el) => {
    tela.ownerDocument.activeElement = el;
    return listeners.click({ target: { closest: () => el } });
  };
  return tela;
}

/** Ficha só com as ações e os itens pedidos: a de exemplo vem com ações e itens, que saem antes. */
async function fichaCom({ acoes = [], itens = [] }) {
  const state = createDungeonSessionState();
  for (const a of [...state.sheet.sheet_meta.clickable_actions]) await removeCustomSheetAction(state, a.id);
  for (const it of [...state.sheet.inventoryItems]) await mutateSheetInventory(state, "remove", { itemId: it.id });
  for (const label of acoes) await addCustomSheetAction(state, { label, roll: "1d20" });
  for (const label of itens) await mutateSheetInventory(state, "add", { label, qty: 1 });
  state.campaignNotice = "";
  return state;
}

const idDe = (b) => b.attrs["data-action-id"] ?? b.attrs["data-item-id"];

/** Clica no botão `acao` do `indice`-ésimo da lista e devolve a tela, o id removido, os ids que sobraram e onde o foco parou. */
async function remover(state, acao, indice) {
  const tela = criarTela(state);
  const antes = tela.botoes(acao).map(idDe);
  await tela.clicar(tela.botoes(acao)[indice]);
  return { tela, removido: antes[indice], antes, depois: tela.botoes(acao).map(idDe), foco: tela.focados.at(-1) };
}

test("remover uma ação do meio leva o foco ao × da seguinte", async () => {
  const { removido, antes, depois, foco } = await remover(await fichaCom({ acoes: ["Arco", "Faca", "Lança"] }), "remove-action", 1);
  assert.equal(antes.length, 3);
  assert.equal(depois.includes(removido), false, "a ação saiu da tela");
  assert.equal(foco?.attrs["data-dungeon"], "remove-action");
  assert.equal(idDe(foco), antes[2], "a seguinte");
});

test("remover a última ação leva o foco ao × da anterior", async () => {
  const { antes, foco } = await remover(await fichaCom({ acoes: ["Arco", "Faca", "Lança"] }), "remove-action", 2);
  assert.equal(foco?.attrs["data-dungeon"], "remove-action");
  assert.equal(idDe(foco), antes[1], "a anterior");
});

test("remover a única ação leva o foco ao título da lista, que aceita foco", async () => {
  const { tela, depois, foco } = await remover(await fichaCom({ acoes: ["Arco"] }), "remove-action", 0);
  assert.deepEqual(depois, []);
  assert.equal(foco?.tag, "h2");
  assert.ok("data-actions-focus" in foco.attrs, "o título é o alvo do foco das ações");
  assert.equal(foco?.attrs.tabindex, "-1", "o título recebe foco por programa");
  assert.match(tela.innerHTML, /<h2 [^>]*data-actions-focus[^>]*>Ataques e Habilidades<\/h2>/);
});

test("remover item do meio leva o foco ao Remover do seguinte; o último, ao do anterior", async () => {
  const meio = await remover(await fichaCom({ itens: ["Corda", "Tocha", "Pão"] }), "inv-remove", 1);
  assert.equal(meio.foco?.attrs["data-dungeon"], "inv-remove");
  assert.equal(idDe(meio.foco), meio.antes[2], "o seguinte");
  const ultimo = await remover(await fichaCom({ itens: ["Corda", "Tocha", "Pão"] }), "inv-remove", 2);
  assert.equal(idDe(ultimo.foco), ultimo.antes[1], "o anterior");
  assert.equal(ultimo.depois.length, 2);
});

test("remover o único item leva o foco ao título da Mochila", async () => {
  const { depois, foco } = await remover(await fichaCom({ itens: ["Corda"] }), "inv-remove", 0);
  assert.deepEqual(depois, []);
  assert.equal(foco?.tag, "h2");
  assert.ok("data-backpack-focus" in foco.attrs, "o título é o alvo do foco da mochila");
  assert.equal(foco?.attrs.tabindex, "-1");
});

test("o foco não vai a um botão de outro tipo: só × com ×, Remover com Remover", async () => {
  const state = await fichaCom({ acoes: ["Arco", "Faca"], itens: ["Corda", "Tocha"] });
  const itens = await remover(state, "inv-remove", 0);
  assert.equal(itens.foco?.attrs["data-dungeon"], "inv-remove");
  const acoes = await remover(await fichaCom({ acoes: ["Arco", "Faca"], itens: ["Corda", "Tocha"] }), "remove-action", 0);
  assert.equal(acoes.foco?.attrs["data-dungeon"], "remove-action");
});

test("o aviso diz o que saiu, no aviso da Ficha, escapado", async () => {
  const acao = await remover(await fichaCom({ acoes: ["Arco", HOSTIL] }), "remove-action", 1);
  assert.match(acao.tela.innerHTML, new RegExp(`<p class="dungeon-inline-status dungeon-notice-float">Ação &quot;${HOSTIL_ESC.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}&quot; removida\\. Vale só nesta tela: para guardar, crie uma campanha no Acampamento\\.</p>`));
  const item = await remover(await fichaCom({ itens: ["Corda", HOSTIL] }), "inv-remove", 1);
  assert.match(item.tela.innerHTML, new RegExp(`<p class="dungeon-inline-status dungeon-notice-float">Item &quot;${HOSTIL_ESC.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}&quot; removido\\. Vale só nesta tela: para guardar, crie uma campanha no Acampamento\\.</p>`));
});

test("a tela não ganha região viva nova: o aviso desenhado não é região viva (quem anuncia é a região fixa do F54)", async () => {
  const state = await fichaCom({ acoes: ["Arco", "Faca"], itens: ["Corda"] });
  const antes = (criarTela(state).innerHTML.match(/role="status"/g) || []).length;
  const { tela } = await remover(state, "remove-action", 0);
  assert.equal((tela.innerHTML.match(/role="status"/g) || []).length, antes + 0, "o aviso desenhado não soma região viva");
  assert.equal((tela.innerHTML.match(/aria-live/g) || []).length, (criarTela(state).innerHTML.match(/aria-live/g) || []).length, "nem aria-live novo");
  assert.match(state.noticePending, /Ação &quot;|Ação "/, "o aviso espera na região viva fixa dos avisos da Mesa, que o anuncia");
  assert.match(state.campaignNotice, /removida\./, "e segue visível no <p> da Ficha");
});

test("as ações de seletor fixo seguem valendo: abrir o assistente leva o foco ao título dele", async () => {
  const state = await fichaCom({});
  const tela = criarTela(state);
  await tela.clicar({ dataset: { dungeon: "wizard-open" } });
  const foco = tela.focados.at(-1);
  assert.equal(foco?.tag, "h3");
  assert.ok("data-wizard-focus" in foco.attrs, "o foco foi ao elemento marcado com data-wizard-focus");
});

test("o seletor fixo do acesso fair play também vale (a regra por vizinho não o toma)", async () => {
  const state = await fichaCom({});
  state.syncPeer = { approveFairplayPeer: async () => true, getPendingFairplayPeers: () => [] };
  const tela = criarTela(state);
  await tela.clicar({ dataset: { dungeon: "fairplay-approve", peer: "vx_par" } });
  assert.ok(tela.consultas.includes("#dungeon-fairplay-access"), "buscou o bloco de acesso para devolver o foco");
});

test("só remover diz o que saiu: equipar e trocar quantidade ficam no aviso genérico, sem nome", async () => {
  const state = await fichaCom({ itens: ["Corda"] });
  const itemId = state.sheet.inventoryItems[0].id;
  await mutateSheetInventory(state, "toggle_equip", { itemId });
  assert.equal(state.campaignNotice, "Mochila atualizada. Vale só nesta tela: para guardar, crie uma campanha no Acampamento.");
  await mutateSheetInventory(state, "set_qty", { itemId, qty: 3 });
  assert.equal(state.campaignNotice, "Mochila atualizada. Vale só nesta tela: para guardar, crie uma campanha no Acampamento.");
});

test("sem rótulo para citar, o aviso não escreve undefined", async () => {
  const state = await fichaCom({ acoes: ["Arco"], itens: ["Corda"] });
  await removeCustomSheetAction(state, "nao-existe");
  assert.equal(state.campaignNotice, "", "ação que não existe: nenhum aviso com nome");
  await mutateSheetInventory(state, "remove", { itemId: "nao-existe" });
  assert.equal(state.campaignNotice, "Mochila atualizada. Vale só nesta tela: para guardar, crie uma campanha no Acampamento.");
  assert.doesNotMatch(state.campaignNotice, /undefined/);
});
