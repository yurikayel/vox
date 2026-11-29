/**
 * @file O erro do formulário "Adicionar ação" da Ficha aparece logo abaixo dos campos, e não no banner de rolagem: a aba
 * Habilidades fica 1477 px abaixo do banner a 390 px, então "Informe nome e fórmula da ação" saía fora da tela e a pessoa
 * não via nada. O erro guarda os campos inválidos (nome, rolagem, dano), cada um o aponta por `aria-describedby` e
 * `aria-invalid`, o foco fica onde está, e ele sai quando a pessoa digita ou envia a ação certa. O banner de rolagem segue
 * com os erros de rolagem (que vêm de botões perto dele); o erro do Dado de Vida (botão desabilitado sem dado) e o do
 * assistente de nível (abre no topo, perto do banner) não mudam.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { renderDungeonView, wireDungeonView } from "../client/js/dungeon/dungeon-controller.js";
import { dispatchDungeonFormSubmit } from "../client/js/dungeon/dungeon-controller-actions.js";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";
// Import dinâmico: o módulo não existe na base, e um import estático derrubaria o arquivo inteiro (inconclusivo, não vermelho).
const acaoErro = await import("../client/js/dungeon/action-form-issue.js").catch(() => ({ clearActionFormIssue() {}, revealActionFormIssue() {} }));
import { drainMicrotasks } from "./helpers/wait-until.js";
import { readFileSync } from "node:fs";
import { ruleBody } from "./helpers/css-contrato.js";

const ERRO_ID = "dungeon-action-error";
const novoEstado = () => createDungeonSessionState({ viewerRole: "gm", campaignId: "", syncPeer: null });
const formDaAcao = (html) => /<form class="dungeon-action-form" data-dungeon="add-action-form">([\s\S]*?)<\/form>/.exec(html)?.[1] ?? "";
const bannerDeRolagem = (html) => /<section class="dungeon-sheet-roll-controls"[^>]*>([\s\S]*?)<\/section>/.exec(html)?.[1] ?? "";
const campoDe = (form, id) => new RegExp(`<input id="${id}"[^>]*>`).exec(form)?.[0] ?? "";

let acomodacoes = 0;
const store = () => createVttStore(createMemoryVttBackend());
const ctx = (viewOpts) => ({ viewOpts, redraw() {}, settle: (p) => { acomodacoes += 1; return p; } });
const formulario = (label, roll, damage = "") => ({
  dataset: {},
  querySelector: (sel) => ({ "#dungeon-action-label": { value: label }, "#dungeon-action-formula": { value: roll }, "#dungeon-action-damage": { value: damage } })[sel] ?? null,
});
const enviar = (state, label, roll, damage) => dispatchDungeonFormSubmit("add-action-form", state, formulario(label, roll, damage), ctx({ store: store() }));

test("a) o erro é um parágrafo dentro do formulário, abaixo dos campos, e os campos inválidos o apontam", () => {
  const state = novoEstado();
  state.actionFormIssue = { message: "Informe nome e fórmula da ação (ex.: Arco Longo · 1d20+@des).", fields: ["label", "roll"] };
  const form = formDaAcao(renderDungeonView({ screen: "ficha", state }));
  assert.match(form, new RegExp(`<p id="${ERRO_ID}" class="dungeon-alert-warn" role="alert">Informe nome e fórmula da ação`), "o erro está no formulário");
  assert.ok(form.indexOf("</div>") < form.indexOf(`id="${ERRO_ID}"`), "e vem depois dos campos e do botão");
  for (const id of ["dungeon-action-label", "dungeon-action-formula"]) {
    assert.match(campoDe(form, id), new RegExp(`aria-invalid="true" aria-describedby="${ERRO_ID}"`), `${id} aponta o erro`);
  }
  assert.doesNotMatch(campoDe(form, "dungeon-action-damage"), /aria-invalid|aria-describedby/, "o dano opcional não é apontado");
});

test("b) sem erro o formulário não declara nada inválido nem desenha o parágrafo", () => {
  const form = formDaAcao(renderDungeonView({ screen: "ficha", state: novoEstado() }));
  assert.ok(form.includes("dungeon-action-label"), "o formulário existe e traz o campo do nome");
  assert.doesNotMatch(form, /dungeon-alert-warn|aria-invalid|aria-describedby/);
});

test("c) enviar vazio guarda o erro do formulário, não toca o erro de rolagem e manda redesenhar", async () => {
  const state = novoEstado();
  state.rollError = "Atributo não encontrado nesta ficha.";
  acomodacoes = 0;
  await enviar(state, "", "");
  assert.ok(state.actionFormIssue, "o erro do formulário foi guardado");
  assert.match(state.actionFormIssue.message, /Informe nome e fórmula da ação/);
  assert.deepEqual(state.actionFormIssue.fields, ["label", "roll"]);
  assert.equal(state.rollError, "Atributo não encontrado nesta ficha.", "o erro de rolagem de antes fica como estava");
  assert.equal(acomodacoes, 1, "a tela é redesenhada para mostrar o erro");
});

test("d) cada campo inválido é apontado: só o nome, só a rolagem, fórmula de rolagem inválida e fórmula de dano inválida", async () => {
  const casos = [
    [["", "1d20"], ["label"]],
    [["Arco", ""], ["roll"]],
    [["Arco", "1d"], ["roll"]],
    [["Arco", "1d20", "2d"], ["damage"]],
  ];
  for (const [[label, roll, damage], campos] of casos) {
    const state = novoEstado();
    await enviar(state, label, roll, damage);
    assert.deepEqual(state.actionFormIssue?.fields, campos, JSON.stringify([label, roll, damage]));
    assert.ok(state.actionFormIssue.message, "com uma mensagem");
  }
});

test("e) enviar a ação certa tira o erro, inclui a ação e avisa; o erro de rolagem de antes também sai, como antes", async () => {
  const state = novoEstado();
  state.rollError = "Fórmula inválida de uma rolagem antiga.";
  await enviar(state, "", "");
  const antes = state.sheet.sheet_meta.clickable_actions.length;
  await enviar(state, "Arco Zeta", "1d20+3", "1d8");
  assert.equal(state.actionFormIssue, null);
  assert.equal(state.rollError, "");
  assert.equal(state.sheet.sheet_meta.clickable_actions.length, antes + 1);
  assert.match(state.campaignNotice, /Ação "Arco Zeta" adicionada/);
  assert.doesNotMatch(formDaAcao(renderDungeonView({ screen: "ficha", state })), /dungeon-alert-warn/);
});

test("f) o erro de formulário não vai para o banner de rolagem; o erro de rolagem segue nele", () => {
  const state = novoEstado();
  state.actionFormIssue = { message: "Informe nome e fórmula da ação", fields: ["label"] };
  const html = renderDungeonView({ screen: "ficha", state });
  assert.doesNotMatch(bannerDeRolagem(html), /dungeon-alert-warn|Informe nome/, "o banner não repete o erro do formulário");
  assert.equal((html.match(/role="alert"/g) ?? []).length, 1, "um só alerta na tela: o do formulário");
  state.actionFormIssue = null;
  state.rollError = "Atributo não encontrado nesta ficha.";
  assert.match(bannerDeRolagem(renderDungeonView({ screen: "ficha", state })), /<p class="dungeon-alert-warn" role="alert">Atributo não encontrado nesta ficha\.<\/p>/, "o erro de rolagem fica no banner, perto dos botões de rolar");
});

test("g) clearActionFormIssue tira o erro da sessão, o parágrafo e os atributos dos três campos; sem erro não faz nada", () => {
  const removidos = [];
  const atributos = new Map();
  const campo = (id) => ({ id, removeAttribute: (a) => atributos.set(`${id}:${a}`, true) });
  const paragrafo = { remove: () => removidos.push("p") };
  const campos = { "#dungeon-action-label": campo("label"), "#dungeon-action-formula": campo("formula"), "#dungeon-action-damage": campo("damage"), [`#${ERRO_ID}`]: paragrafo };
  const form = { querySelector: (sel) => campos[sel] ?? null };
  const entrada = { closest: (sel) => (sel === "form" ? form : null) };
  const state = { actionFormIssue: { message: "x", fields: ["label"] } };
  acaoErro.clearActionFormIssue(state, entrada);
  assert.equal(state.actionFormIssue, null);
  assert.deepEqual(removidos, ["p"]);
  for (const id of ["label", "formula", "damage"]) {
    assert.ok(atributos.get(`${id}:aria-invalid`) && atributos.get(`${id}:aria-describedby`), `${id}: sem os dois atributos`);
  }
  removidos.length = 0;
  acaoErro.clearActionFormIssue(state, entrada);
  assert.deepEqual(removidos, [], "sem erro pendente não mexe em nada");
});

test("h) a tela ligada reage ao teclado: digitar em um campo da ação tira o erro, digitar em outro campo não", async () => {
  const state = novoEstado();
  const listeners = {};
  const container = { dataset: {}, innerHTML: "", addEventListener: (t, fn) => { listeners[t] = fn; }, querySelector: () => null, querySelectorAll: () => [] };
  wireDungeonView(container, { screen: "ficha", state, store: store() });
  await drainMicrotasks(300);
  const telaAntes = container.innerHTML;
  state.actionFormIssue = { message: "x", fields: ["roll"] };
  const form = { querySelector: () => null };
  listeners.input({ target: { id: "dungeon-item-label", closest: () => form } });
  assert.ok(state.actionFormIssue, "outro campo não tira o erro da ação");
  for (const id of ["dungeon-action-label", "dungeon-action-formula", "dungeon-action-damage"]) {
    state.actionFormIssue = { message: "x", fields: ["roll"] };
    listeners.input({ target: { id, closest: () => form } });
    assert.equal(state.actionFormIssue, null, `digitar em #${id} tira o erro`);
  }
  assert.equal(container.innerHTML, telaAntes, "digitar não redesenha a tela");
});

test("i) pelo controlador: enviar vazio mostra o erro sob o formulário, deixa o banner e o aviso quietos", async () => {
  const state = novoEstado();
  const handlers = {};
  const container = { dataset: {}, innerHTML: "", addEventListener: (t, fn) => { handlers[t] = fn; }, querySelector: () => null, querySelectorAll: () => [] };
  wireDungeonView(container, { screen: "ficha", state, store: store() });
  await drainMicrotasks(300);
  await handlers.submit({ target: { ...formulario("", ""), dataset: { dungeon: "add-action-form" } }, preventDefault() {} });
  assert.match(formDaAcao(container.innerHTML), new RegExp(`id="${ERRO_ID}"[^>]*>Informe nome e fórmula da ação`));
  assert.doesNotMatch(bannerDeRolagem(container.innerHTML), /dungeon-alert-warn/);
  assert.equal(state.rollError, "");
});

test("m) pelo controlador: o erro recusado é trazido à vista (block nearest) depois do redesenho, e o foco não é tocado", async () => {
  const state = novoEstado();
  const handlers = {};
  const rolagens = [];
  const erroEl = { scrollIntoView: (o) => rolagens.push(o), focus: () => assert.fail("o foco não muda") };
  const container = { dataset: {}, innerHTML: "", addEventListener: (t, fn) => { handlers[t] = fn; }, querySelector: (sel) => (sel === `#${ERRO_ID}` && container.innerHTML.includes(`id="${ERRO_ID}"`) ? erroEl : null), querySelectorAll: () => [] };
  wireDungeonView(container, { screen: "ficha", state, store: store() });
  await drainMicrotasks(300);
  assert.deepEqual(rolagens, [], "sem erro nada rola");
  await handlers.submit({ target: { ...formulario("", ""), dataset: { dungeon: "add-action-form" } }, preventDefault() {} });
  assert.deepEqual(rolagens, [{ block: "nearest" }]);
});

test("j) a mensagem do parser aparece como está: o termo inválido da rolagem e o operador duplicado do dano", async () => {
  const roll = novoEstado();
  await enviar(roll, "Arco", "xyz");
  assert.equal(roll.actionFormIssue?.message, 'Termo de dado inválido: "xyz".');
  const dano = novoEstado();
  await enviar(dano, "Arco", "1d20", "1d8+");
  assert.equal(dano.actionFormIssue?.message, "Operador duplicado ou fórmula incompleta.");
});

test("k) a mensagem ecoa o que a pessoa digitou, então sai escapada: <b>x</b> vira texto, nunca marcação", async () => {
  const state = novoEstado();
  await enviar(state, "Arco", "<b>x</b>");
  assert.match(state.actionFormIssue?.message ?? "", /<b>x<\/b>/, "o erro guardado traz o texto digitado");
  const form = formDaAcao(renderDungeonView({ screen: "ficha", state }));
  assert.doesNotMatch(form, /<b>x<\/b>/, "a marcação digitada não chega ao HTML");
  assert.match(form, /&lt;b&gt;x&lt;\/b&gt;/, "chega como texto escapado");
});

test("l) o erro novo é trazido à vista com block nearest uma só vez; sem erro, ou já mostrado, não rola", () => {
  const chamadas = [];
  const el = { scrollIntoView: (o) => chamadas.push(o) };
  const container = { querySelector: (sel) => (sel === `#${ERRO_ID}` ? el : null) };
  const state = { actionFormIssue: { message: "x", fields: ["label"] } };
  acaoErro.revealActionFormIssue(container, { actionFormIssue: null });
  assert.deepEqual(chamadas, [], "sem erro não rola");
  acaoErro.revealActionFormIssue(container, state);
  assert.deepEqual(chamadas, [{ block: "nearest" }]);
  acaoErro.revealActionFormIssue(container, state);
  assert.equal(chamadas.length, 1, "um redesenho seguinte não rola de novo");
  acaoErro.revealActionFormIssue({ querySelector: () => null }, { actionFormIssue: { message: "y" } });
  assert.equal(chamadas.length, 1, "sem o parágrafo na tela não há o que rolar");
});

/**
 * Valor do `scroll-margin-bottom` do erro para um `--exit-banner-clear` de `faixa` px (0 = sem faixa), lido da folha. Aceita a
 * margem fixa (`4.5rem`) e a forma `max(0px, calc(Nrem - var(--exit-banner-clear, 0px)))`; outra forma reprova o teste.
 */
function margemDoErro(faixa) {
  const corpo = ruleBody(readFileSync(new URL("../client/css/sv-ficha.css", import.meta.url), "utf8"), "#dungeon-action-error");
  const valor = /scroll-margin-bottom:\s*([^;]+)/.exec(corpo)?.[1].trim();
  assert.ok(valor, `sem scroll-margin-bottom na regra do erro: "${corpo}"`);
  const fixa = /^([\d.]+)(rem|px)$/.exec(valor);
  if (fixa) return Number(fixa[1]) * (fixa[2] === "rem" ? 16 : 1);
  const calc = /^max\(0px,\s*calc\(([\d.]+)rem\s*-\s*var\(--exit-banner-clear,\s*0px\)\)\)$/.exec(valor);
  assert.ok(calc, `forma de scroll-margin-bottom que o teste não sabe avaliar: "${valor}"`);
  return Math.max(0, Number(calc[1]) * 16 - faixa);
}

test("n) CSS: sem a faixa, o erro tem margem de rolagem maior que a barra de baixo do celular (57 px), para não ficar atrás dela", () => {
  const px = margemDoErro(0);
  assert.ok(px >= 57, `a margem (${px} px) não cobre a barra de baixo (56 px + borda)`);
});

test("o) CSS: com a faixa de conta local a margem do erro não soma com o scroll-padding da página: o espaço reservado é o maior dos dois, não a soma", () => {
  for (const faixa of [57, 96, 120, 200]) {
    const reservado = margemDoErro(faixa) + faixa;
    assert.ok(reservado >= faixa, `${faixa} px de faixa: o padding da página continua valendo (${reservado} px)`);
    assert.equal(reservado, Math.max(72, faixa), `${faixa} px de faixa: margem ${margemDoErro(faixa)} px + padding ${faixa} px deveria ser ${Math.max(72, faixa)} px, e não a soma`);
  }
});
