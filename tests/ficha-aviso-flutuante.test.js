/**
 * @file Aviso da Ficha visível em qualquer rolagem. O aviso das operações (`campaignNotice`: item adicionado, removido,
 * "Mochila atualizada.", erros) era o primeiro filho da Ficha, centenas de pixels acima da tela de quem agiu no fim da
 * mochila (a 390 px: 1298 px acima). Agora o aviso NOVO (o que a região viva fixa do F54 ainda não anunciou,
 * `noticePending`) sai flutuante e fixo na viewport, acima da barra de baixo e da faixa de conta local, e não captura
 * toque. O aviso informativo flutua por 8 s (ou até o redesenho seguinte sem aviso novo) e volta ao lugar normal, como
 * `<p>` no fluxo (WCAG 2.2.1); o erro de operação flutua sem prazo, com botão Fechar. Só na Ficha, e sem `role` (quem
 * anuncia é a região fixa, então a operação anuncia uma vez só).
 */
import "./setup.js";
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { renderDungeonView, wireDungeonView } from "../client/js/dungeon/dungeon-controller.js";
import { ACTION_HANDLERS } from "../client/js/dungeon/dungeon-controller-actions.js";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";
import { drainMicrotasks } from "./helpers/wait-until.js";
import { installFakeDom } from "./helpers/cov-t6-dom.mjs";
import { assertMinTarget, assertNoImportant, assertVarsDefined, contrastRatio, readCss, readSaTokens, resolveVar, ruleBody } from "./helpers/css-contrato.js";

const doc = installFakeDom();
const FLUTUANTE = "dungeon-notice-float";
const aviso = (html) => /<p class="dungeon-inline-status[^"]*"[^>]*>([\s\S]*?)<\/p>/.exec(html);
const novoEstado = () => createDungeonSessionState({ viewerRole: "gm", campaignId: "", syncPeer: null });

/**
 * Ficha real num contêiner falso (strings), com a mochila ligada. O contêiner entrega `querySelector` do aviso flutuante e do
 * controle que recebe o foco, e registra o que foi tirado de classe e o que recebeu foco.
 */
async function fichaMontada({ store = createVttStore(createMemoryVttBackend()) } = {}) {
  const state = novoEstado();
  const handlers = {};
  const registro = { classesTiradas: [], focos: [] };
  const container = {
    dataset: {}, innerHTML: "",
    addEventListener: (type, fn) => { handlers[type] = fn; },
    querySelector(sel) {
      if (sel === `.${FLUTUANTE}`) return this.innerHTML.includes(FLUTUANTE) ? { classList: { remove: (c) => registro.classesTiradas.push(c) } } : null;
      if (sel === '[data-dungeon="wizard-open"]') return { focus: () => registro.focos.push(sel) };
      return null;
    },
    querySelectorAll: () => [],
  };
  wireDungeonView(container, { screen: "ficha", state, store });
  await drainMicrotasks(300);
  return { container, state, handlers, registro };
}

const incluirItem = (handlers, nome) => handlers.submit({
  target: { dataset: { dungeon: "add-item-form" }, querySelector: (sel) => (sel === "[name=itemLabel]" ? { value: nome } : null) },
  preventDefault() {},
});

test("a) aviso novo sai flutuante; no redesenho seguinte sem aviso novo o mesmo <p> volta ao lugar normal; nunca vira região viva", () => {
  const state = novoEstado();
  state.campaignNotice = 'Item "Lanterna Zeta" adicionado à mochila.';
  const novo = renderDungeonView({ screen: "ficha", state });
  assert.match(novo, new RegExp(`<p class="dungeon-inline-status ${FLUTUANTE}">Item &quot;Lanterna Zeta&quot; adicionado à mochila\\.</p>`), "aviso novo: flutuante");
  assert.equal((novo.match(/Lanterna Zeta/g) ?? []).length, 1, "o aviso aparece em um só lugar");
  state.noticePending = "";
  const velho = renderDungeonView({ screen: "ficha", state });
  assert.match(velho, /<p class="dungeon-inline-status">Item &quot;Lanterna Zeta&quot; adicionado à mochila\.<\/p>/, "aviso já anunciado: no lugar normal, sem a classe flutuante");
  assert.equal(velho.includes(FLUTUANTE), false);
  assert.equal(/<p class="dungeon-inline-status[^"]*"[^>]*role=/.test(novo + velho), false, "o <p> do aviso nunca é região viva");
});

test("b) incluir item na mochila: o aviso novo sai flutuante, é anunciado uma vez na região fixa e sai do estado pendente", async () => {
  const { container, state, handlers } = await fichaMontada();
  await incluirItem(handlers, "Lanterna Zeta");
  const m = aviso(container.innerHTML);
  assert.ok(m, "há um aviso desenhado");
  assert.match(container.innerHTML, new RegExp(`<p class="dungeon-inline-status ${FLUTUANTE}">Item &quot;Lanterna Zeta&quot; adicionado à mochila\\.</p>`));
  const regiao = doc.getElementById("dungeon-notice-live");
  assert.ok(regiao, "a região fixa dos avisos existe");
  assert.equal(regiao.textContent, 'Item "Lanterna Zeta" adicionado à mochila.', "anunciado na região fixa");
  assert.equal(m[0].includes("role="), false, "o aviso desenhado não é região viva: quem anuncia é a região fixa, uma vez só");
  assert.equal(state.noticePending, "", "o pendente foi consumido depois do anúncio");
  const depois = renderDungeonView({ screen: "ficha", state });
  assert.equal(depois.includes(FLUTUANTE), false, "o redesenho seguinte, sem aviso novo, não o repete flutuando");
  assert.match(depois, /<p class="dungeon-inline-status">Item &quot;Lanterna Zeta&quot; adicionado à mochila\.<\/p>/, "o texto continua visível, no lugar normal");
});

test("c) erro de operação sai flutuante com o botão Fechar, sem região viva, e persiste nos redesenhos até a próxima operação", () => {
  const state = novoEstado();
  state.campaignNotice = "Erro na operação local.";
  state.noticeError = true;
  const html = renderDungeonView({ screen: "ficha", state });
  assert.match(html, new RegExp(`<p class="dungeon-inline-status ${FLUTUANTE} dungeon-notice-erro">Erro na operação local\\. <button type="button" class="dungeon-notice-close" data-dungeon="notice-close" aria-label="Fechar aviso">Fechar</button></p>`));
  state.noticePending = "";
  assert.match(renderDungeonView({ screen: "ficha", state }), new RegExp(`${FLUTUANTE} dungeon-notice-erro`), "o erro já anunciado segue flutuando num redesenho sem aviso novo");
  state.campaignNotice = "Item adicionado.";
  assert.equal(state.noticeError, false, "o aviso seguinte nasce informativo");
  assert.doesNotMatch(renderDungeonView({ screen: "ficha", state }), /dungeon-notice-erro|notice-close/);
});

test("d) só na Ficha: acampamento, Mesa e Mestre desenham o aviso como antes", () => {
  for (const screen of ["acampamento", "mesa", "mestre"]) {
    const state = novoEstado();
    state.campaignNotice = "Campanha salva neste aparelho.";
    const html = renderDungeonView({ screen, state });
    assert.match(html, /Campanha salva neste aparelho\./, screen);
    assert.equal(html.includes(FLUTUANTE), false, `${screen}: sem a classe flutuante`);
  }
});

test("e) sem aviso, nada flutua; o estado do erro do campo de item (#813) segue sob o campo, não no aviso", () => {
  const state = novoEstado();
  state.itemFormError = "Digite o nome do item.";
  const html = renderDungeonView({ screen: "ficha", state });
  assert.equal(html.includes(FLUTUANTE), false, "sem campaignNotice não há aviso flutuante");
  assert.equal(/<p class="dungeon-inline-status[^"]*"[^>]*><\/p>/.test(html), false, "sem aviso não sobra um <p> vazio");
  assert.match(html, /id="dungeon-item-label-error"[^>]*>Digite o nome do item\.<\/p>/, "o erro do campo continua sob o campo");
});

test("i) o aviso informativo flutua por 8 s e então deixa de flutuar (volta ao fluxo); um aviso novo reinicia a contagem", async () => {
  const { handlers, registro } = await fichaMontada();
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    await incluirItem(handlers, "Lanterna Zeta");
    mock.timers.tick(7999);
    assert.deepEqual(registro.classesTiradas, [], "antes dos 8 s ainda flutua");
    mock.timers.tick(1);
    assert.deepEqual(registro.classesTiradas, [FLUTUANTE], "aos 8 s a classe sai: o <p> fica no fluxo");
    await incluirItem(handlers, "Corda Eta");
    mock.timers.tick(5000);
    await incluirItem(handlers, "Pedra Teta");
    mock.timers.tick(5000);
    assert.equal(registro.classesTiradas.length, 1, "o aviso novo, 5 s depois, reiniciou os 8 s (o prazo do anterior não vale)");
    mock.timers.tick(3000);
    assert.equal(registro.classesTiradas.length, 2, "8 s depois do último aviso a classe sai");
  } finally {
    mock.timers.reset();
  }
});

test("j) o erro de operação flutua sem prazo: passam-se minutos e a classe fica, com o botão Fechar", async () => {
  const { container, state, handlers, registro } = await fichaMontada();
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    await handlers.click({ target: { closest: () => ({ dataset: { dungeon: "export-voxrpg-enc" } }) } });
    assert.equal(state.noticeError, true, "a falha da operação (backup cifrado sem senha) é marcada como erro");
    assert.match(container.innerHTML, /dungeon-notice-erro">[^<]+ <button[^>]*data-dungeon="notice-close"/, "o erro flutua com o botão Fechar");
    mock.timers.tick(10 * 60 * 1000);
    assert.deepEqual(registro.classesTiradas, [], "dez minutos depois o erro segue flutuando");
  } finally {
    mock.timers.reset();
  }
});

test("j2) uma operação que rejeita cai no catch do redesenho: a mensagem vira erro flutuante e o aviso seguinte volta a ser informativo", async () => {
  const { container, state, handlers } = await fichaMontada();
  ACTION_HANDLERS["teste-falha"] = () => Promise.reject(new Error("falha forçada pelo teste"));
  try {
    await handlers.click({ target: { closest: () => ({ dataset: { dungeon: "teste-falha" } }) } });
  } finally {
    delete ACTION_HANDLERS["teste-falha"];
  }
  assert.equal(state.campaignNotice, "falha forçada pelo teste");
  assert.equal(state.noticeError, true);
  assert.match(container.innerHTML, new RegExp(`${FLUTUANTE} dungeon-notice-erro">falha forçada pelo teste `));
  await incluirItem(handlers, "Lanterna Zeta");
  assert.equal(state.noticeError, false, "a operação seguinte, bem-sucedida, tira a marca de erro");
  assert.doesNotMatch(container.innerHTML, /dungeon-notice-erro/);
});

test("k) Fechar tira o erro, zera o pendente e leva o foco ao controle que vem depois do aviso", async () => {
  const { container, state, handlers, registro } = await fichaMontada();
  state.campaignNotice = "Não foi possível exportar o backup.";
  state.noticeError = true;
  handlers.click({ target: { closest: () => ({ dataset: { dungeon: "notice-close" } }) } });
  assert.equal(state.campaignNotice, "", "o aviso saiu");
  assert.equal(state.noticePending, "");
  assert.equal(state.noticeError, false);
  assert.equal(aviso(container.innerHTML), null, "nenhum <p> de aviso depois de fechar");
  assert.deepEqual(registro.focos, ['[data-dungeon="wizard-open"]'], "o foco vai ao botão que vem depois do aviso na tela");
});

const css = readCss("sv-ficha.css");
const regraBase = /\.dungeon-notice-float \{([^}]*)\}/.exec(css)?.[1] ?? "";
const mediaMobile = /@media \(max-width: 1023\.98px\) \{([\s\S]*?)\n\}/.exec(css)?.[1] ?? "";
const REM = 16;

/** Avalia `calc(a + b)` de `px`/`rem` com `var(--x, fallback)` trocado pelos valores dados e `env(...)` valendo 0 (só o que a folha usa). */
function avaliaCalc(valor, vars) {
  const semVar = valor.replace(/var\((--[\w-]+),\s*([^)]+)\)/g, (_m, nome, fallback) => (nome in vars ? `${vars[nome]}px` : fallback));
  const soma = /calc\((.+)\)/.exec(semVar)?.[1] ?? semVar;
  return soma.split("+").reduce((total, t) => {
    const termo = t.trim();
    if (/^env\(/.test(termo)) return total;
    const n = /^(-?\d*\.?\d+)(px|rem)$/.exec(termo);
    assert.ok(n, `termo que o avaliador entende: ${termo}`);
    return total + Number(n[1]) * (n[2] === "rem" ? REM : 1);
  }, 0);
}
const bottomDe = (corpo) => /bottom: ([^;]+);/.exec(corpo)?.[1] ?? "";

test("f) CSS na folha da Ficha: fixo, sem captura de toque, abaixo do dock (z-index), sem prazo em CSS (o prazo é do JS, que a pessoa pode ver)", () => {
  assert.match(regraBase, /position: fixed;/);
  assert.match(regraBase, /pointer-events: none;/, "não bloqueia o toque no que está embaixo");
  const z = Number(/z-index: (\d+);/.exec(regraBase)?.[1]);
  const zDock = Number(/z-index: (\d+);/.exec(ruleBody(readCss("agora.css"), ".dungeon-mobile-dock"))?.[1]);
  assert.ok(z > 0 && z < zDock, `z-index ${z} fica abaixo do dock (${zDock}) e acima do conteúdo`);
  assert.doesNotMatch(css, /@keyframes dungeon-notice-float|animation:[^;]*dungeon-notice/, "nenhum sumiço automático por CSS");
  assert.equal(readCss("agora.css").includes("dungeon-notice-float"), false, "o CSS do aviso saiu da folha legada (agora.css)");
});

test("f2) CSS: o aviso nunca passa da largura da tela (max-width), nem a 320 px", () => {
  const max = /max-width: ([^;]+);/.exec(regraBase)?.[1];
  assert.equal(max, "min(32rem, calc(100vw - 2rem))", "teto de 32 rem ou a largura da tela menos 2 rem, o que for menor");
  const larguraMax = (vw) => Math.min(32 * REM, vw - 2 * REM);
  assert.equal(larguraMax(320), 288, "a 320 px sobram 16 px de cada lado");
  assert.equal(larguraMax(1280), 512, "a 1280 px vale o teto de 32 rem");
  assert.ok(larguraMax(320) <= 320 - 2 * REM);
});

test("g) CSS no celular e no tablet: o aviso fica acima da barra de baixo e da faixa de conta local (variáveis do #824, com fallbacks)", () => {
  const bottom = bottomDe(mediaMobile);
  assert.equal(bottom, "calc(var(--exit-banner-clear, 4rem) + 0.5rem)");
  const dock = Number(/min-height: (\d+)px;/.exec(ruleBody(readCss("agora.css"), ".dungeon-dock-link"))?.[1]);
  assert.ok(avaliaCalc(bottom, {}) >= dock + 1, `sem faixa: ${avaliaCalc(bottom, {})}px passam do dock (${dock}px + borda)`);
  for (const [cenario, clear] of [["celular, faixa de 96 px sobre a barra de 58 px", 58 + 96], ["tablet, faixa de 70 px na base", 70]]) {
    assert.ok(avaliaCalc(bottom, { "--exit-banner-clear": clear }) >= clear, `${cenario}: o aviso começa acima do topo da faixa (${clear}px)`);
  }
});

test("g2) CSS em tela larga: o aviso fica acima da faixa de conta local (altura medida) ou a 1 rem da base sem faixa", () => {
  const bottom = bottomDe(regraBase);
  assert.equal(bottom, "calc(var(--exit-banner-h, 0px) + 1rem)");
  assert.equal(avaliaCalc(bottom, {}), 16, "sem faixa: 1 rem");
  for (const h of [64, 92]) assert.ok(avaliaCalc(bottom, { "--exit-banner-h": h }) >= h + 16, `faixa de ${h}px: o aviso começa 1 rem acima dela`);
});

test("h) CSS: texto e fundo do aviso têm contraste AA nos dois temas, e a borda do erro passa de 3:1 (componente de interface)", () => {
  const cor = /(?:^|[\s;])color: ([^;]+);/.exec(regraBase)?.[1];
  const fundo = /background: ([^;]+);/.exec(regraBase)?.[1];
  assert.ok(cor && fundo, "a regra declara cor e fundo");
  const borda = /border-left-color: ([^;]+);/.exec(ruleBody(css, ".dungeon-notice-erro"))?.[1];
  for (const tema of ["dark", "light"]) {
    const tokens = readSaTokens(tema);
    const razao = contrastRatio(resolveVar(cor, tokens), resolveVar(fundo, tokens));
    assert.ok(razao >= 4.5, `${tema}: contraste ${razao.toFixed(2)} >= 4.5`);
    const razaoBorda = contrastRatio(resolveVar(borda, tokens), resolveVar(fundo, tokens));
    assert.ok(razaoBorda >= 3, `${tema}: borda do erro ${razaoBorda.toFixed(2)} >= 3`);
  }
});

test("l) CSS: o botão Fechar tem alvo de 44 px e recebe toque mesmo com o aviso sem captura; a folha respeita o contrato (sem !important, vars do tema)", () => {
  assertMinTarget(css, ".dungeon-notice-close", 44);
  assert.match(ruleBody(css, ".dungeon-notice-close"), /pointer-events: auto;/);
  assertNoImportant(css, "sv-ficha.css");
  assertVarsDefined(css, "sv-ficha.css");
});
