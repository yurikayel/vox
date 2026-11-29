/**
 * @file Enter no campo de novo item da mochila com o nome vazio não inclui nada: mostra "Digite o nome do item." sob o
 * campo (dentro do formulário, ligado a ele por `aria-describedby` e `aria-invalid`, nunca no banner de rolagem, que a
 * 390 px fica fora da tela) e apaga o aviso da operação anterior. O erro sai quando a pessoa digita ou envia com nome,
 * e o erro de rolagem e a última rolagem não são tocados.
 */
import "./setup.js";
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { installFakeDom, mount } from "./helpers/cov-t6-dom.mjs";
import { dispatchDungeonFormSubmit } from "../client/js/dungeon/dungeon-controller-actions.js";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";
import { wireDungeonView } from "../client/js/dungeon/dungeon-controller.js";
import { clearItemFormError } from "../client/js/dungeon/item-form-actions.js";
import { renderInventoryPanel } from "../client/js/dungeon/screen-sheet-inventory.js";

const AVISO = "Digite o nome do item.";
const doc = installFakeDom();
let state;
let opts;
let acomodacoes;

const ctx = () => ({ viewOpts: opts, redraw() {}, settle: (p) => { acomodacoes += 1; return p; } });
const form = (fields) => ({ dataset: {}, querySelector: (sel) => (sel in fields ? { value: fields[sel] } : null) });
const enviar = (label) => dispatchDungeonFormSubmit("add-item-form", state, form({ "[name=itemLabel]": label }), ctx());
const painel = () => mount(doc, renderInventoryPanel(state));
const formDoPainel = (p) => p.querySelector('[data-dungeon="add-item-form"]');

beforeEach(() => {
  state = createDungeonSessionState({ viewerRole: "gm", campaignId: "", syncPeer: null });
  opts = { store: createVttStore(createMemoryVttBackend()) };
  acomodacoes = 0;
  localStorage.clear();
});

test("Enter com o nome vazio guarda o erro do formulário, não inclui nada e manda redesenhar", async () => {
  const antes = state.sheet.inventoryItems.length;
  await enviar("");
  assert.equal(state.itemFormError, AVISO);
  assert.equal(state.sheet.inventoryItems.length, antes, "nada entrou na mochila");
  assert.equal(acomodacoes, 1, "a tela é redesenhada para mostrar o erro");
});

test("o erro não vai para o banner de rolagem: o erro de rolagem e a última rolagem ficam como estavam", async () => {
  state.rollError = "Fórmula inválida para a ação.";
  await enviar("");
  assert.equal(state.rollError, "Fórmula inválida para a ação.");
  state.rollError = "";
  await enviar("   ");
  assert.equal(state.rollError, "", "o Enter vazio não cria erro de rolagem");
});

test("o erro é filho do formulário da Mochila e o campo aponta para ele", async () => {
  await enviar("");
  const f = formDoPainel(painel());
  const erro = f.querySelector("#dungeon-item-label-error");
  assert.ok(erro, "o parágrafo de erro existe");
  assert.equal(erro.textContent.trim(), AVISO);
  assert.equal(erro.getAttribute("role"), "alert");
  assert.ok(f.contains(erro), "o erro está dentro do formulário, perto do campo");
  const campo = f.querySelector("[name=itemLabel]");
  assert.ok(campo.closest(".dungeon-item-name-field").contains(erro), "o erro fica no bloco do campo, colado sob ele (a 390 px os campos empilham)");
  assert.equal(campo.getAttribute("aria-invalid"), "true");
  assert.equal(campo.getAttribute("aria-describedby"), erro.id);
});

test("sem erro o campo não declara inválido nem aponta para nada", () => {
  const f = formDoPainel(painel());
  const campo = f.querySelector("[name=itemLabel]");
  assert.equal(f.querySelector("#dungeon-item-label-error"), null);
  assert.equal(campo.hasAttribute("aria-invalid"), false);
  assert.equal(campo.hasAttribute("aria-describedby"), false);
});

test("o aviso da operação anterior sai: a tela não diz que um item entrou quando o Enter não fez nada", async () => {
  await enviar("Corda");
  assert.match(state.campaignNotice, /Item "Corda" adicionado/);
  await enviar("");
  assert.equal(state.campaignNotice, "");
  assert.equal(state.itemFormError, AVISO);
});

test("nome só de espaços conta como vazio", async () => {
  const antes = state.sheet.inventoryItems.length;
  await enviar("   ");
  assert.equal(state.itemFormError, AVISO);
  assert.equal(state.sheet.inventoryItems.length, antes);
});

test("enviar com nome tira o erro e o aviso cita o item", async () => {
  await enviar("");
  await enviar("Tocha");
  assert.equal(state.itemFormError, "");
  assert.match(state.campaignNotice, /Item "Tocha" adicionado/);
  const f = formDoPainel(painel());
  assert.equal(f.querySelector("#dungeon-item-label-error"), null);
  assert.equal(f.querySelector("[name=itemLabel]").hasAttribute("aria-invalid"), false);
});

test("digitar no campo tira o erro da tela e dos atributos, sem redesenhar", async () => {
  await enviar("");
  const f = formDoPainel(painel());
  const campo = f.querySelector("[name=itemLabel]");
  clearItemFormError(state, campo);
  assert.equal(state.itemFormError, "");
  assert.equal(f.querySelector("#dungeon-item-label-error"), null, "o parágrafo saiu");
  assert.equal(campo.hasAttribute("aria-invalid"), false);
  assert.equal(campo.hasAttribute("aria-describedby"), false);
});

test("a tela ligada reage ao teclado: digitar no campo de nome tira o erro, digitar em outro campo não", async () => {
  const listeners = {};
  const container = { dataset: {}, innerHTML: "TELA-ORIGINAL", addEventListener: (t, fn) => { listeners[t] = fn; }, querySelector: () => null };
  wireDungeonView(container, { screen: "acampamento", state });
  await enviar("");
  const f = formDoPainel(painel());
  listeners.input({ target: f.querySelector("[name=itemQty]") });
  assert.equal(state.itemFormError, AVISO, "outro campo não tira o erro do nome");
  listeners.input({ target: f.querySelector("[name=itemLabel]") });
  assert.equal(state.itemFormError, "");
  assert.equal(f.querySelector("#dungeon-item-label-error"), null);
  assert.equal(container.innerHTML, "TELA-ORIGINAL", "digitar não redesenha a tela, o foco e o texto ficam");
});

test("digitar sem erro pendente não mexe em nada", () => {
  const f = formDoPainel(painel());
  const campo = f.querySelector("[name=itemLabel]");
  clearItemFormError(state, campo);
  assert.equal(state.itemFormError ?? "", "");
  assert.ok(campo, "o campo segue lá");
});
