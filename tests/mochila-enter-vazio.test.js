/**
 * @file Enter no campo de novo item da mochila com o nome vazio não inclui nada, mas avisa "Digite o nome do item." no
 * mesmo lugar em que o formulário de ação avisa o que falta (`rollError`), e apaga o aviso da operação anterior, para a
 * tela não ficar dizendo "Item X adicionado" como se o Enter tivesse feito algo. Com nome, o erro anterior sai.
 */
import "./setup.js";
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { dispatchDungeonFormSubmit } from "../client/js/dungeon/dungeon-controller-actions.js";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";

const AVISO = "Digite o nome do item.";
let state;
let opts;
let acomodacoes;

const ctx = () => ({ viewOpts: opts, redraw() {}, settle: (p) => { acomodacoes += 1; return p; } });
const form = (fields) => ({ dataset: {}, querySelector: (sel) => (sel in fields ? { value: fields[sel] } : null) });
const enviar = (label) => dispatchDungeonFormSubmit("add-item-form", state, form({ "[name=itemLabel]": label }), ctx());

beforeEach(() => {
  state = createDungeonSessionState({ viewerRole: "gm", campaignId: "", syncPeer: null });
  opts = { store: createVttStore(createMemoryVttBackend()) };
  acomodacoes = 0;
  localStorage.clear();
});

test("Enter com o nome vazio avisa o que falta, não inclui nada e manda redesenhar", async () => {
  const antes = state.sheet.inventoryItems.length;
  await enviar("");
  assert.equal(state.rollError, AVISO);
  assert.equal(state.sheet.inventoryItems.length, antes, "nada entrou na mochila");
  assert.equal(acomodacoes, 1, "a tela é redesenhada para mostrar o aviso");
});

test("o aviso da operação anterior sai: a tela não diz que um item entrou quando o Enter não fez nada", async () => {
  await enviar("Corda");
  assert.match(state.campaignNotice, /Item "Corda" adicionado/);
  await enviar("");
  assert.equal(state.campaignNotice, "", "o aviso anterior foi apagado");
  assert.equal(state.rollError, AVISO);
});

test("nome só de espaços conta como vazio", async () => {
  const antes = state.sheet.inventoryItems.length;
  await enviar("   ");
  assert.equal(state.rollError, AVISO);
  assert.equal(state.sheet.inventoryItems.length, antes);
});

test("depois de um nome válido o erro anterior sai e o aviso cita o item", async () => {
  await enviar("");
  await enviar("Tocha");
  assert.equal(state.rollError, "", "o erro não fica na tela depois de um acerto");
  assert.match(state.campaignNotice, /Item "Tocha" adicionado/);
});

test("o aviso do Enter vazio toma o lugar de um erro de rolagem que estava na tela", async () => {
  state.rollError = "Fórmula inválida para a ação.";
  await enviar("");
  assert.equal(state.rollError, AVISO);
});
