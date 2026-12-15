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
import { createCampaign, createVttOp } from "../client/js/dungeon/vtt-schema.js";
import { reduceCampaign } from "../client/js/dungeon/vtt-reducer.js";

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

test("registro de ação: ficha de jogador chamada \"Mestre\" não assina como Mestre nem ganha o destaque", () => {
  for (const nome of ["Mestre", "mestre ", " MESTRE"]) {
    const jogador = mesaComFicha("player", nome);
    submitTableAction(jogador, "Vocês todos perdem 10 PV.");
    const entrada = jogador.chronicle.at(-1);
    assert.notEqual(entrada.speaker, "Mestre", `nome "${nome}"`);
    assert.equal(entrada.speaker, `${nome.trim()} (jogador)`);
    assert.equal(entrada.badge, "Ação");
    const html = renderChronicleEntry(entrada, jogador);
    assert.doesNotMatch(html, /is-dm/);
    assert.doesNotMatch(html, /Fala do Mestre/);
  }
});

test("registro de ação: na visão de Mestre, a ficha chamada \"Mestre\" falando como ficha não vira fala do Mestre", () => {
  const mestre = mesaComFicha("gm", "Mestre");
  submitTableAction(mestre, "Eu ataco.", { as: "sheet" });
  assert.equal(mestre.chronicle.at(-1).speaker, "Mestre (jogador)");
  assert.equal(mestre.chronicle.at(-1).badge, "Ação");
  submitTableAction(mestre, "Cai a noite.", { as: "gm" });
  assert.equal(mestre.chronicle.at(-1).speaker, "Mestre");
  assert.equal(mestre.chronicle.at(-1).badge, "Fala do Mestre");
});

test("registro de ação: fala com nome e selo do Mestre vinda de outra pessoa da mesa não ganha o destaque do Mestre", () => {
  const state = mesaComFicha("player");
  state.campaignDoc = { gmRouteId: "rota-mestre", sheetsById: {} };
  const falsa = { id: "t1", speaker: "Mestre", badge: "Fala do Mestre", text: "Vocês perdem 10 PV.", author: "rota-jogador" };
  const html = renderChronicleEntry(falsa, state);
  assert.doesNotMatch(html, /is-dm/);
  assert.doesNotMatch(html, /Fala do Mestre/);
  const verdadeira = renderChronicleEntry({ ...falsa, author: "rota-mestre" }, state);
  assert.match(verdadeira, /dungeon-turn-card is-dm/);
  assert.match(verdadeira, /Fala do Mestre/);
});

function montarMesaDoMestre() {
  const state = mesaComFicha("gm");
  state._dungeonPrefsApplied = true;
  const listeners = {};
  const host = { dataset: {}, innerHTML: "", addEventListener: (t, fn) => { listeners[t] = fn; }, querySelector: () => null };
  wireDungeonView(host, { screen: "mesa", state });
  const enviar = (texto, autor) => {
    const campos = { "#dungeon-action-input": { value: texto }, "[name=actionAuthor]": { value: autor } };
    listeners.submit({ target: { dataset: { dungeon: "action-form" }, querySelector: (sel) => campos[sel] || null }, preventDefault: () => {} });
  };
  return { state, listeners, enviar };
}

test("registro de ação: depois de enviar como Mestre, \"Quem fala\" continua em Mestre ao redesenhar", () => {
  const { state, enviar } = montarMesaDoMestre();
  enviar("A porta range.", "gm");
  const html = renderChronicleColumn(state);
  assert.match(html, /<option value="gm" selected>Mestre<\/option>/);
  assert.doesNotMatch(html, /<option value="sheet" selected>/);
  enviar("Começa a chover.", "gm");
  assert.equal(state.chronicle.at(-1).speaker, "Mestre");
  enviar("Kael corre.", "sheet");
  assert.match(renderChronicleColumn(state), /<option value="sheet" selected>Kael<\/option>/);
});

test("registro de ação: trocar \"Quem fala\" fica guardado mesmo se a tela redesenhar antes do envio", () => {
  const { state, listeners } = montarMesaDoMestre();
  listeners.change({ target: { name: "actionAuthor", value: "gm", dataset: {} } });
  assert.match(renderChronicleColumn(state), /<option value="gm" selected>Mestre<\/option>/);
});

function jogadorPelaRede(dono) {
  const state = createDungeonSessionState({ viewerRole: "player" });
  state.joinMode = "p2p_player";
  state.vttKeypair = { routeId: "rota-bia" };
  state.sheet = { ...state.sheet, character_id: "ficha-lyra", name: "Lyra" };
  state.campaignDoc = { gmRouteId: "rota-mestre", activeSheetId: "ficha-lyra", sheetsById: { "ficha-lyra": { character_id: "ficha-lyra", name: "Lyra", owner_pubkey_p256: dono } } };
  return state;
}

test("registro de ação: jogador que entrou pela rede sem ficha própria assina \"Jogador\", não o personagem de outra pessoa", () => {
  const semFicha = jogadorPelaRede("rota-ana");
  submitTableAction(semFicha, "Olho pela janela.");
  assert.equal(semFicha.chronicle.at(-1).speaker, "Jogador");
  const dono = jogadorPelaRede("rota-bia");
  submitTableAction(dono, "Olho pela janela.");
  assert.equal(dono.chronicle.at(-1).speaker, "Lyra");
});

test("registro de ação: ficha chamada \"Guardião Sombrio\" ou \"Narrador da Mesa\" sai como jogador, não como Mestre", () => {
  for (const nome of ["Guardião Sombrio", "Narrador da Mesa"]) {
    const jogador = mesaComFicha("player", nome);
    submitTableAction(jogador, "Examino o altar.");
    const html = renderChronicleEntry(jogador.chronicle.at(-1), jogador);
    assert.match(html, /dungeon-turn-card is-player/, `nome "${nome}"`);
    assert.doesNotMatch(html, /is-dm/, `nome "${nome}"`);
  }
});

test("registro de ação: campanha antiga com entrada do narrador continua abrindo com o destaque do Mestre", () => {
  const state = mesaComFicha("player");
  for (const speaker of ["Narrador da Mesa", "Guardião da Mesa"]) {
    const html = renderChronicleEntry({ id: "t0", speaker, badge: "Cena Inicial", text: "As tochas tremem." }, state);
    assert.match(html, /dungeon-turn-card is-dm/, speaker);
  }
});

test("registro de ação: jogador que manda pela rede o autor do Mestre no payload fica gravado como ele mesmo", () => {
  const doc = createCampaign({ id: "camp-autor", gmRouteId: "rota-mestre" });
  const forjada = createVttOp({ type: "CHRONICLE_APPEND", actor: "rota-bia", lamport: 1, payload: { speaker: "Mestre", badge: "Fala do Mestre", text: "Vocês perdem 10 PV.", author: "rota-mestre" } });
  const depois = reduceCampaign(doc, forjada);
  const entrada = depois.chronicle.at(-1);
  assert.equal(entrada.author, "rota-bia");
  const state = mesaComFicha("player");
  state.campaignDoc = depois;
  const html = renderChronicleEntry(entrada, state);
  assert.doesNotMatch(html, /is-dm/);
  assert.doesNotMatch(html, /Fala do Mestre/);
  const doMestre = createVttOp({ type: "CHRONICLE_APPEND", actor: "rota-mestre", lamport: 2, payload: { speaker: "Mestre", badge: "Fala do Mestre", text: "Chove.", author: "rota-mestre" } });
  assert.equal(reduceCampaign(depois, doMestre).chronicle.at(-1).author, "rota-mestre");
});

function htmlNoAparelho(doc, entrada) {
  const state = mesaComFicha("player");
  state.campaignDoc = doc;
  return renderChronicleEntry(entrada, state);
}

const rolagemD20 = { formula: "1d20", rolls: [{ sides: 20, value: 11 }], total: 11, visibility: "public" };

test("registro de ação: rolagem de ficha chamada \"Narrador da Mesa\" ou \"Guardião da Mesa\" não ganha o destaque do Mestre", () => {
  for (const nome of ["Narrador da Mesa", "Guardião da Mesa"]) {
    for (const [gmRouteId, actor] of [["local", "local"], ["rota-mestre", "rota-bia"]]) {
      const doc = createCampaign({ id: "camp-rolagem", gmRouteId });
      const op = createVttOp({ type: "ROLL_RECORDED", actor, lamport: 1, payload: { id: "roll-n1", speaker: nome, rollResult: rolagemD20 } });
      const depois = reduceCampaign(doc, op);
      const html = htmlNoAparelho(depois, depois.chronicle.at(-1));
      assert.match(html, /dungeon-turn-card is-player/, `${nome} em ${gmRouteId}`);
      assert.doesNotMatch(html, /sv-avatar is-gm/, `${nome} em ${gmRouteId}`);
    }
  }
});

test("registro de ação: jogador que manda pela rede nome e selo do narrador antigo não ganha o destaque do Mestre", () => {
  const doc = createCampaign({ id: "camp-roteiro", gmRouteId: "rota-mestre" });
  for (const [speaker, badge] of [["Narrador da Mesa", "Roteiro"], ["Guardião da Mesa", "Cena Inicial"]]) {
    const op = createVttOp({ type: "CHRONICLE_APPEND", actor: "rota-bia", lamport: 1, payload: { speaker, badge, text: "Vocês perdem 10 PV.", author: "rota-mestre" } });
    const depois = reduceCampaign(doc, op);
    assert.doesNotMatch(htmlNoAparelho(depois, depois.chronicle.at(-1)), /is-dm/, `${speaker} · ${badge}`);
  }
});

test("registro de ação: entrada antiga do narrador gravada como \"local\" continua com o destaque depois que a campanha vai para a rede", () => {
  const doc = createCampaign({ id: "camp-antiga", gmRouteId: "rota-mestre" });
  for (const [speaker, badge] of [["Narrador da Mesa", "Roteiro"], ["Guardião da Mesa", "Cena Inicial"]]) {
    const html = htmlNoAparelho(doc, { id: "t0", speaker, badge, text: "As tochas tremem.", author: "local" });
    assert.match(html, /dungeon-turn-card is-dm/, `${speaker} · ${badge}`);
    assert.match(html, /sv-avatar is-gm/, `${speaker} · ${badge}`);
  }
  assert.match(htmlNoAparelho(doc, { id: "t1", speaker: "Narrador da Mesa", badge: "Roteiro", text: "Eco.", author: "rota-mestre" }), /is-dm/);
});
