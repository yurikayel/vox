/**
 * @file Mesa no celular: a primeira tela junta vez, mapa, última fala, campo de fala e Rolar, nessa ordem no HTML (a do
 * Tab e a do leitor de tela). Em tela larga a Mesa continua como era.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { assertNoImportant, readCss, ruleBody } from "./helpers/css-contrato.js";
import { createDungeonSessionState, performFairD20Roll, submitTableAction } from "../client/js/dungeon/dungeon-state.js";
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

test("erro de dado e aviso de névoa ficam em linha própria: a última fala continua à vista", () => {
  const tela = primeira(mesa(fresh("player", { rollError: "A névoa cobre esse lugar.", chronicle: [fala("Bia", "abriu a porta")] })));
  assert.match(tela, /class="[^"]*sv-aviso-dado[^"]*"[^>]*>A névoa cobre esse lugar\./);
  assert.match(tela, /sv-ultima-fala[^>]*>[\s\S]*abriu a porta/);
  assert.doesNotMatch(primeira(mesa(fresh("player"))), /sv-aviso-dado/);
});

test("o erro de dado sai quando a pessoa fala ou rola de novo", () => {
  const falou = fresh("player", { rollError: "Termo de dado inválido" });
  submitTableAction(falou, "Abro a porta");
  assert.equal(falou.rollError, "");
  const rolou = fresh("player", { rollError: "Termo de dado inválido" });
  performFairD20Roll(rolou);
  assert.equal(rolou.rollError, "");
});

const rolagem = (text, visibility = "public") => ({ id: `r-${text}`, speaker: "Lyra, A Espada da Vila", badge: visibility === "public" ? "Rolagem" : "Rolagem GM", text, visibility });

test("última fala: o total da rolagem vai num elemento próprio, depois do nome curto", () => {
  const tela = primeira(mesa(fresh("player", { chronicle: [rolagem("Dano da espada longa: 2d6+3 → [4, 2] = 9")] })));
  assert.match(tela, /<strong>Lyra<\/strong> Dano da espada longa: 2d6\+3 → \[4, 2\]<\/span><strong class="sv-fala-total">= 9<\/strong>/);
  const critico = primeira(mesa(fresh("player", { chronicle: [rolagem("1d20 → [1] = 1 · FALHA CRÍTICA!")] })));
  assert.match(critico, /sv-fala-total">= 1<\/strong>/);
  assert.match(critico, /FALHA CRÍTICA!/);
  assert.doesNotMatch(primeira(mesa(fresh("player", { chronicle: [fala("Ana", "a conta dá 2 = 2")] }))), /sv-fala-total/);
});

test("última fala: a rolagem só para o Mestre leva o cadeado e o texto para leitor de tela", () => {
  const tela = primeira(mesa(fresh("gm", { chronicle: [rolagem("Emboscada: 1d20 → [7] = 7", "gm")] })));
  assert.match(tela, /sv-ultima-fala[^>]*>\s*<svg[\s\S]*?<span class="sr-only">Só para o Mestre:<\/span>/);
  assert.doesNotMatch(primeira(mesa(fresh("gm", { chronicle: [fala("Ana", "oi")] }))), /Só para o Mestre:/);
});

test("linha da vez: só o nome encolhe; a rodada fica fora do trecho que corta", () => {
  assert.match(primeira(mesa(emCombate("gm", 1))), /<strong>Vez de Bia<\/strong> <span class="sv-vez-rodada">Rodada 2<\/span>/);
  const css = readCss("sv-mesa-cartas.css");
  assert.match(ruleBody(css, ".sv-vez--linha strong"), /text-overflow:\s*ellipsis/);
  assert.match(ruleBody(css, ".sv-primeira .sv-vez-rodada"), /flex:\s*none/);
});

test("mapa: Ferramentas, Ajustar e zoom ficam ao lado do mapa, fora dele, e não se repetem embaixo", () => {
  for (const role of ["gm", "player"]) {
    const html = mesa(fresh(role));
    const tela = primeira(html);
    const trilho = tela.slice(tela.indexOf("sv-trilho-mapa"), tela.indexOf("sv-ultima-fala"));
    for (const parte of ["sv-dock-handle", 'data-dungeon="canvas-fit"', 'data-dungeon="canvas-zoom-in"', 'data-dungeon="canvas-zoom-out"']) {
      assert.ok(trilho.includes(parte), `${role}: ${parte}`);
      assert.equal(html.split(parte).length - 1, 1, `${role}: ${parte} uma vez só`);
    }
  }
  assert.doesNotMatch(mesa(fresh("gm"), false), /sv-trilho-mapa/);
});

test("mapa vazio: o aviso fica sobre o mapa, uma vez só", () => {
  const state = fresh("player");
  state.scene = { ...state.scene, tokens: [] };
  const html = mesa(state);
  assert.match(primeira(html), /dungeon-map-empty/);
  assert.equal(html.split("dungeon-map-empty").length - 1, 1);
});

test("folha: a altura da primeira tela desconta a faixa de conta e o aviso de versão nova", () => {
  const altura = (folha, seletor) => /(?:^|;\s*)height:\s*calc\(([^;]+)\)/.exec(ruleBody(readCss(folha), seletor))?.[1] || "";
  const base = altura("sv-mesa-cartas.css", ".sv-primeira");
  assert.match(base, /--exit-banner-h/);
  const comAviso = altura("update-notice.css", "body:has(.update-notice) .sv-primeira");
  assert.equal(comAviso.replace(" - var(--update-notice-h, 62px)", ""), base, "a mesma conta, menos o aviso");
  assert.notEqual(comAviso, base);
});

test("folha: mapa flexível, texto de 13 px ou mais, alvo de 44 px e sem !important", () => {
  const css = readCss("sv-mesa-cartas.css");
  assertNoImportant(css, "sv-mesa-cartas.css");
  assert.match(ruleBody(css, ".sv-primeira"), /display:\s*flex/);
  assert.match(ruleBody(css, ".sv-ultima-fala"), /font-size:\s*0\.8125rem/);
  assert.match(ruleBody(css, ".sv-primeira .sv-linha-acoes .dungeon-btn"), /min-height:\s*2\.75rem/);
});

test("folha: com Ferramentas aberta, Carta X reserva topo, linha da vez e folga para fonte Linux", () => {
  const css = readCss("sv-mesa-cartas.css");
  const dockMax = ruleBody(css, ".sv-primeira .sv-dock .sv-dock-body");
  const fabBottom = ruleBody(css, "body:has(.sv-dock[open]) .dungeon-sanctum:has(.sv-primeira) .sv-report-fab");
  assert.match(dockMax, /- 2\.75rem - 8\.5rem\)\)\)/, "reserva 8.5rem (faixa quebrada + vez + >= 20px de folga) além da Carta X");
  assert.match(fabBottom, /- 2\.75rem - 8\.5rem\)\)\)/, "mesma conta no bottom da Carta X");
});
