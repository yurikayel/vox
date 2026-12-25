/**
 * @file Mesa no celular: a primeira tela junta vez, mapa, última fala, campo de fala e Rolar, nessa ordem no HTML (a do
 * Tab e a do leitor de tela). Em tela larga a Mesa continua como era.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { assertNoImportant, readCss, ruleBody } from "./helpers/css-contrato.js";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { buildFocusSelector } from "../client/js/dungeon/dungeon-dom-focus.js";
import { renderTableScreen } from "../client/js/dungeon/screen-table.js";

const fresh = (viewerRole, extra = {}) => createDungeonSessionState({ viewerRole, campaignId: "", syncPeer: null, ...extra });

/** Desenha a Mesa como se a janela fosse estreita (`true`) ou larga. */
function mesa(state, estreita = true) {
  const antes = globalThis.window;
  globalThis.window = { matchMedia: () => ({ matches: estreita }) };
  try {
    return renderTableScreen(state);
  } finally {
    globalThis.window = antes;
  }
}

/** Trecho da primeira tela, até o comentário que marca o fim dela. */
function primeira(html) {
  const inicio = html.indexOf("data-sv-primeira");
  assert.ok(inicio >= 0, "a Mesa tem a primeira tela do celular");
  return html.slice(inicio, html.indexOf("data-sv-primeira-fim"));
}

/** Estado com combate: a vez é do token no índice `turno`. */
function emCombate(role, turno = 0, extra = {}) {
  const state = fresh(role, extra);
  const lyra = state.scene.tokens.find((t) => t.layer === "player");
  const bia = { ...lyra, tokenId: "tok-bia", sheetId: "", name: "Bia", x: 4 };
  state.scene = { ...state.scene, tokens: [...state.scene.tokens, bia] };
  state.initiative = { active: true, round: 2, turnIndex: turno, entries: [lyra, bia].map((t, i) => ({ tokenId: t.tokenId, name: t.name, roll: 20 - i, hidden: false })) };
  return state;
}

const fala = (speaker, text, visibility = "public") => ({ id: `${speaker}-${text}`, speaker, badge: "Ação", text, visibility });

test("celular: vez, mapa, última fala, campo de fala e Rolar vêm primeiro, nessa ordem, para Mestre e jogadora", () => {
  for (const role of ["gm", "player"]) {
    const html = mesa(emCombate(role));
    const tela = primeira(html);
    const ordem = ["<h1", 'data-dungeon-zone="mesaVez"', 'id="dungeon-vtt-canvas"', "sv-ultima-fala", 'id="dungeon-action-input"', 'data-dungeon="roll-d20"'].map((s) => tela.indexOf(s));
    assert.ok(ordem.every((i) => i >= 0), `${role}: falta uma parte (${ordem})`);
    assert.deepEqual([...ordem].sort((x, y) => x - y), ordem, `${role}: ordem do Tab`);
    assert.ok(html.indexOf("data-sv-primeira") < html.indexOf("dungeon-status-strip"), `${role}: o resumo vem depois`);
    assert.match(tela, /data-dungeon="submit-action"/);
  }
});

test("celular: nada se repete por id e há um só título principal; o resto da Mesa continua na página", () => {
  for (const role of ["gm", "player"]) {
    const html = mesa(emCombate(role));
    const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(ids.filter((id, i) => ids.indexOf(id) !== i), [], role);
    assert.equal(html.split("<h1").length - 1, 1, role);
    for (const parte of ["mapHud", 'data-dungeon-details="mesa-gaveta"', "dungeon-token-roster", 'aria-label="Crônica da Mesa"', 'id="mesa-seguranca"', "sv-init-rail", 'data-dungeon="canvas-fit"']) {
      assert.ok(html.includes(parte), `${role}: ${parte}`);
    }
  }
});

test("tela larga: a Mesa não ganha a primeira tela, e o campo de fala fica na crônica", () => {
  const html = mesa(emCombate("gm"), false);
  assert.doesNotMatch(html, /data-sv-primeira|sv-ultima-fala/);
  assert.ok(html.indexOf("dungeon-status-strip") < html.indexOf('id="dungeon-vtt-canvas"'));
  assert.ok(html.indexOf('id="dungeon-action-input"') > html.indexOf('aria-label="Crônica da Mesa"'));
});

test("linha da vez: diz de quem é a vez, e só o Mestre passa a vez", () => {
  const gm = primeira(mesa(emCombate("gm", 1)));
  assert.match(gm, /Vez de Bia/);
  assert.match(gm, /data-dungeon="next-turn"[^>]*>Passar a vez</);
  const jogadora = primeira(mesa(emCombate("player", 1)));
  assert.match(jogadora, /Vez de Bia/);
  assert.match(primeira(mesa(emCombate("player", 0))), /data-minha-vez="true"[\s\S]*Sua vez!/);
  assert.doesNotMatch(jogadora, /next-turn|roll-initiative/);
});

test("linha da vez sem combate: a linha fica, e o Mestre rola a iniciativa dali", () => {
  const gm = primeira(mesa(fresh("gm")));
  assert.match(gm, /data-dungeon-zone="mesaVez"[^>]*>[\s\S]*Sem combate/);
  assert.match(gm, /data-dungeon="roll-initiative"/);
  const jogadora = primeira(mesa(fresh("player")));
  assert.match(jogadora, /Sem combate/);
  assert.doesNotMatch(jogadora, /roll-initiative/);
});

test("linha da vez: a jogadora não fica sabendo do combatente oculto", () => {
  const state = emCombate("player");
  state.initiative.entries[0] = { tokenId: "oculto", name: "Assassino", roll: 21, hidden: true };
  const html = mesa(state);
  assert.match(primeira(html), /Vez do Mestre/);
  assert.doesNotMatch(html, /Assassino/);
});

test("última fala: a mais recente que a pessoa pode ver; o segredo do Mestre não aparece para a jogadora", () => {
  const chronicle = [fala("Ana", "abriu a porta"), fala("Mestre", "armadilha no chão", "gm")];
  assert.match(primeira(mesa(fresh("player", { chronicle }))), /sv-ultima-fala[^>]*>[\s\S]*abriu a porta/);
  assert.doesNotMatch(primeira(mesa(fresh("player", { chronicle }))), /armadilha/);
  assert.match(primeira(mesa(fresh("gm", { chronicle }))), /armadilha no chão/);
});

test("última fala: o erro de um dado digitado no campo aparece ali, escapado", () => {
  const tela = primeira(mesa(fresh("player", { rollError: "Fórmula <b> inválida" })));
  assert.match(tela, /sv-ultima-fala[^>]*>[\s\S]*Fórmula &lt;b&gt; inválida/);
});

test("Quem fala: o Mestre com ficha escolhe ao lado do campo; a jogadora não vê o seletor", () => {
  assert.match(primeira(mesa(fresh("gm"))), /<label class="sr-only" for="dungeon-action-author">Quem fala<\/label>\s*<select id="dungeon-action-author"/);
  assert.doesNotMatch(mesa(fresh("player")), /dungeon-action-author/);
});

test("foco: cada Rolar d20 e cada Passar a vez tem o próprio seletor, para o redesenho não levar o foco a outro ponto da página", () => {
  for (const [acao, state] of [["roll-d20", emCombate("gm")], ["next-turn", emCombate("gm")], ["roll-initiative", fresh("gm")]]) {
    const html = mesa(state);
    const zonas = [...html.matchAll(new RegExp(`<button[^>]*data-dungeon="${acao}"[^>]*>`, "g"))].map((m) => /data-focus-zone="([^"]+)"/.exec(m[0])?.[1] || "");
    assert.ok(zonas.length > 1 && zonas.every(Boolean), `${acao}: ${zonas}`);
    assert.equal(new Set(zonas).size, zonas.length, `${acao}: ${zonas}`);
  }
  assert.equal(buildFocusSelector({ dataset: { dungeon: "roll-d20", focusZone: "barra" } }), '[data-dungeon="roll-d20"][data-focus-zone="barra"]');
});

test("foco: o botão da linha da vez é o mesmo com e sem combate; ao rolar a iniciativa o foco fica nele", () => {
  const id = (state) => /<button[^>]*\sid="([^"]+)"[^>]*data-focus-zone="vez"/.exec(primeira(mesa(state)))?.[1];
  assert.ok(id(fresh("gm")), "o botão tem id");
  assert.equal(id(fresh("gm")), id(emCombate("gm")));
});

test("folha: mapa flexível, texto de 13 px ou mais, alvo de 44 px e sem !important", () => {
  const css = readCss("sv-mesa-cartas.css");
  assertNoImportant(css, "sv-mesa-cartas.css");
  assert.match(ruleBody(css, ".sv-primeira"), /display:\s*flex/);
  assert.match(ruleBody(css, ".sv-ultima-fala"), /font-size:\s*0\.8125rem/);
  assert.match(ruleBody(css, ".sv-primeira .sv-linha-acoes .dungeon-btn"), /min-height:\s*2\.75rem/);
});
