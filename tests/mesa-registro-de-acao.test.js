/**
 * @file Campo "O que você faz neste turno?" da Mesa: registra a frase na crônica, assinada por quem tem a ficha
 * ativa ou pelo Mestre, sem narrador pronto e sem mexer em PV nem em moedas.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { createDungeonSessionState, submitTableAction } from "../client/js/dungeon/dungeon-state.js";
import { renderChronicleColumn, renderChronicleEntry } from "../client/js/dungeon/screen-table-layout.js";
import { wireDungeonView } from "../client/js/dungeon/dungeon-controller.js";

function mesaComFicha(viewerRole, nome = "Kael") {
  const state = createDungeonSessionState({ viewerRole });
  state.sheet = { ...state.sheet, name: nome };
  return state;
}

test("registro de ação: a frase entra na crônica com o nome da ficha ativa e PV e moedas ficam iguais", () => {
  const state = mesaComFicha("player");
  const antes = state.chronicle.length;
  const fichaAntes = JSON.stringify(state.sheet);
  submitTableAction(state, "ataco e ganho 10 moedas");
  const novas = state.chronicle.slice(antes);
  assert.equal(novas.length, 1, "uma frase, uma entrada: sem resposta de narrador pronto");
  assert.equal(novas[0].speaker, "Kael");
  assert.equal(novas[0].text, "ataco e ganho 10 moedas");
  assert.equal(JSON.stringify(state.sheet), fichaAntes, "PV, moedas e histórico da ficha não mudam");
});

test("registro de ação: palavras de cura, armadilha e compra também não mexem na ficha", () => {
  const state = mesaComFicha("player");
  const fichaAntes = JSON.stringify(state.sheet);
  for (const frase of ["bebo a poção e descanso", "piso na armadilha de veneno", "compro corda e pago"]) submitTableAction(state, frase);
  assert.equal(JSON.stringify(state.sheet), fichaAntes);
  assert.ok(state.chronicle.every((e) => !String(e.speaker).includes("Narrador")));
});

test("registro de ação: o Mestre assina como Mestre; jogador não consegue assinar como Mestre", () => {
  const mestre = mesaComFicha("gm");
  submitTableAction(mestre, "A porta range e se abre.", { as: "gm" });
  assert.equal(mestre.chronicle.at(-1).speaker, "Mestre");
  submitTableAction(mestre, "Kael empurra a porta.");
  assert.equal(mestre.chronicle.at(-1).speaker, "Kael", "sem escolher Mestre, vale a ficha ativa");
  const jogador = mesaComFicha("player");
  submitTableAction(jogador, "Eu sou o Mestre agora.", { as: "gm" });
  assert.equal(jogador.chronicle.at(-1).speaker, "Kael");
});

test("registro de ação: sem ficha com nome, o Mestre assina como Mestre e o jogador como Jogador", () => {
  const mestre = mesaComFicha("gm", "  ");
  submitTableAction(mestre, "Começa a chover.");
  assert.equal(mestre.chronicle.at(-1).speaker, "Mestre");
  const jogador = mesaComFicha("player", "");
  submitTableAction(jogador, "Olho em volta.");
  assert.equal(jogador.chronicle.at(-1).speaker, "Jogador");
});

test("registro de ação: na visão do Mestre há escolha de quem fala; na do jogador, não", () => {
  const htmlMestre = renderChronicleColumn(mesaComFicha("gm"));
  assert.match(htmlMestre, /<select[^>]*name="actionAuthor"/);
  assert.match(htmlMestre, /<option value="sheet"[^>]*>Kael<\/option>/);
  assert.match(htmlMestre, /<option value="gm">Mestre<\/option>/);
  assert.match(htmlMestre, /<label[^>]*for="dungeon-action-author"[^>]*>Quem fala<\/label>/);
  assert.doesNotMatch(renderChronicleColumn(mesaComFicha("player")), /name="actionAuthor"/);
});

test("registro de ação: a fala do Mestre aparece com o destaque do Mestre", () => {
  const html = renderChronicleEntry({ id: "t", speaker: "Mestre", badge: "Fala do Mestre", text: "Chove." }, mesaComFicha("player"));
  assert.match(html, /dungeon-turn-card is-dm/);
});

test("registro de ação: o formulário com Mestre escolhido grava a frase assinada pelo Mestre", () => {
  const state = mesaComFicha("gm");
  state._dungeonPrefsApplied = true; // mantém a visão de Mestre escolhida antes (sem isso, a 1ª visita abre como jogador)
  const listeners = {};
  const host = { dataset: {}, innerHTML: "", addEventListener: (t, fn) => { listeners[t] = fn; }, querySelector: () => null };
  wireDungeonView(host, { screen: "mesa", state });
  const campos = { "#dungeon-action-input": { value: "O chão treme." }, "[name=actionAuthor]": { value: "gm" } };
  listeners.submit({ target: { dataset: { dungeon: "action-form" }, querySelector: (sel) => campos[sel] || null }, preventDefault: () => {} });
  assert.equal(state.chronicle.at(-1).speaker, "Mestre");
  assert.equal(state.chronicle.at(-1).text, "O chão treme.");
});
