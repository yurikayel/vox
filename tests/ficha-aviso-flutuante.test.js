/**
 * @file Aviso da Ficha visível em qualquer rolagem. O aviso das operações (`campaignNotice`: item adicionado, removido,
 * "Mochila atualizada.", erros) era o primeiro filho da Ficha, centenas de pixels acima da tela de quem agiu no fim da
 * mochila (a 390 px: 1298 px acima). Agora o aviso NOVO (o que a região viva fixa do F54 ainda não anunciou,
 * `noticePending`) sai flutuante e fixo na viewport, acima do dock no mobile, some sozinho sem movimento e não captura
 * toque; o mesmo `<p>` volta ao lugar normal no redesenho seguinte sem aviso novo. Só na Ficha, e sem `role` (quem anuncia
 * é a região fixa, então a operação anuncia uma vez só).
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { renderDungeonView, wireDungeonView } from "../client/js/dungeon/dungeon-controller.js";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";
import { drainMicrotasks } from "./helpers/wait-until.js";
import { installFakeDom } from "./helpers/cov-t6-dom.mjs";
import { contrastRatio, readCss, readSaTokens, resolveVar, ruleBody } from "./helpers/css-contrato.js";

const doc = installFakeDom();
const FLUTUANTE = "dungeon-notice-float";
const aviso = (html) => /<p class="dungeon-inline-status[^"]*"[^>]*>([^<]*)<\/p>/.exec(html);

/** Ficha real num contêiner falso (strings), com a mochila ligada. */
async function fichaMontada() {
  const store = createVttStore(createMemoryVttBackend());
  const state = createDungeonSessionState({ viewerRole: "gm", campaignId: "", syncPeer: null });
  const handlers = {};
  const container = {
    dataset: {}, innerHTML: "",
    addEventListener: (type, fn) => { handlers[type] = fn; },
    querySelector: () => null,
    querySelectorAll: () => [],
  };
  wireDungeonView(container, { screen: "ficha", state, store });
  await drainMicrotasks(300);
  return { container, state, handlers, store };
}

const incluirItem = (handlers, nome) => handlers.submit({
  target: { dataset: { dungeon: "add-item-form" }, querySelector: (sel) => (sel === "[name=itemLabel]" ? { value: nome } : null) },
  preventDefault() {},
});

test("a) aviso novo sai flutuante; no redesenho seguinte sem aviso novo o mesmo <p> volta ao lugar normal; nunca vira região viva", () => {
  const state = createDungeonSessionState({ viewerRole: "gm", campaignId: "", syncPeer: null });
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

test("c) erro de operação também sai flutuante: nunca some em silêncio fora da tela", () => {
  const state = createDungeonSessionState({ viewerRole: "gm", campaignId: "", syncPeer: null });
  state.campaignNotice = "Erro na operação local.";
  assert.match(renderDungeonView({ screen: "ficha", state }), new RegExp(`<p class="dungeon-inline-status ${FLUTUANTE}">Erro na operação local\\.</p>`));
});

test("d) só na Ficha: acampamento, Mesa e Mestre desenham o aviso como antes", () => {
  for (const screen of ["acampamento", "mesa", "mestre"]) {
    const state = createDungeonSessionState({ viewerRole: "gm", campaignId: "", syncPeer: null });
    state.campaignNotice = "Campanha salva neste aparelho.";
    const html = renderDungeonView({ screen, state });
    assert.match(html, /Campanha salva neste aparelho\./, screen);
    assert.equal(html.includes(FLUTUANTE), false, `${screen}: sem a classe flutuante`);
  }
});

test("e) sem aviso, nada flutua; o estado do erro do campo de item (#813) segue sob o campo, não no aviso", () => {
  const state = createDungeonSessionState({ viewerRole: "gm", campaignId: "", syncPeer: null });
  state.itemFormError = "Digite o nome do item.";
  const html = renderDungeonView({ screen: "ficha", state });
  assert.equal(html.includes(FLUTUANTE), false, "sem campaignNotice não há aviso flutuante");
  assert.equal(/<p class="dungeon-inline-status[^"]*"[^>]*><\/p>/.test(html), false, "sem aviso não sobra um <p> vazio");
  assert.match(html, /id="dungeon-item-label-error"[^>]*>Digite o nome do item\.<\/p>/, "o erro do campo continua sob o campo");
});

const css = readCss("agora.css");
const mediaMobile = /@media \(max-width: 1023\.98px\) \{([\s\S]*?)\n\}/.exec(css)?.[1] ?? "";

test("f) CSS: o aviso flutuante é fixo na viewport, não captura toque, fica abaixo do dock (z-index) e some sozinho sem movimento", () => {
  const regra = ruleBody(css, `.${FLUTUANTE}`);
  assert.match(regra, /position: fixed;/);
  assert.match(regra, /pointer-events: none;/, "não bloqueia o toque no que está embaixo");
  const z = Number(/z-index: (\d+);/.exec(regra)?.[1]);
  const zDock = Number(/z-index: (\d+);/.exec(ruleBody(css, ".dungeon-mobile-dock"))?.[1]);
  assert.ok(z > 0 && z < zDock, `z-index ${z} fica abaixo do dock (${zDock}) e acima do conteúdo`);
  assert.match(regra, /bottom: calc\(1rem \+ env\(safe-area-inset-bottom, 0px\)\);/, "em tela larga: perto da base, respeitando a área segura");
  assert.match(regra, /animation: dungeon-notice-float-out 0s linear 8s forwards;/, "some depois de 8 s, duração 0 (sem movimento)");
  assert.match(css, /@keyframes dungeon-notice-float-out \{\s*to \{ opacity: 0; visibility: hidden; \}\s*\}/, "no fim, sai da tela e da árvore de acessibilidade");
});

test("g) CSS: no mobile o aviso fica acima do dock (altura mínima 56 px + borda)", () => {
  const dock = Number(/min-height: (\d+)px;/.exec(ruleBody(css, ".dungeon-dock-link"))?.[1]);
  const bottom = /\.dungeon-notice-float \{ bottom: calc\((\d+(?:\.\d+)?)rem \+ env\(safe-area-inset-bottom, 0px\)\); \}/.exec(mediaMobile);
  assert.ok(bottom, "há um bottom próprio no bloco mobile (a fronteira do Subversus, onde o dock aparece)");
  assert.ok(Number(bottom[1]) * 16 >= dock + 1 + 4, `bottom ${bottom[1]}rem passa do dock (${dock}px + borda) com folga`);
});

test("h) CSS: texto e fundo do aviso flutuante têm contraste AA nos dois temas", () => {
  const regra = ruleBody(css, `.${FLUTUANTE}`);
  const cor = /(?:^|[\s;])color: ([^;]+);/.exec(regra)?.[1];
  const fundo = /background: ([^;]+);/.exec(regra)?.[1];
  assert.ok(cor && fundo, "a regra declara cor e fundo");
  for (const tema of ["dark", "light"]) {
    const tokens = readSaTokens(tema);
    const razao = contrastRatio(resolveVar(cor, tokens), resolveVar(fundo, tokens));
    assert.ok(razao >= 4.5, `${tema}: contraste ${razao.toFixed(2)} >= 4.5`);
  }
});
