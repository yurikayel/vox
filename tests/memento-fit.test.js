/**
 * @file Encaixe da citação do post memento: busca binária do maior tamanho (26 a 15 px) que cabe sem corte, o
 * observador que refaz o encaixe quando o cartão muda de largura, e a guarda do acervo: toda citação cabe no menor
 * cartão real (280 px, com folga sobre os 288 px do perfil a 320 px de tela) com 15 px.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { FRASES } from "../client/js/data/frases-dominio-publico.js";
import { prenderUltimas } from "../client/js/render/frase-do-dia.js";
import { cabeEm, encaixarCitacao, observarMementos } from "../client/js/render/memento-fit.js";

/** Cartão falso: a altura do conteúdo cresce com a letra; só cabe a partir de `cabeAte` px. */
function cartaoFalso(cabeAte) {
  const card = { attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, removeAttribute(k) { delete this.attrs[k]; } };
  const meio = { clientHeight: 100, get scrollHeight() { return parseFloat(texto.style.fontSize) <= cabeAte ? 100 : 101; }, closest: () => card };
  const texto = { style: { fontSize: "" }, closest: (sel) => (sel === ".sv-memento-meio" ? meio : card) };
  return { card, meio, texto };
}

test("encaixarCitacao acha o maior tamanho que cabe e marca o cartão", () => {
  const { card, texto } = cartaoFalso(19);
  assert.equal(encaixarCitacao(texto), 19);
  assert.equal(texto.style.fontSize, "19px");
  assert.ok("data-fit" in card.attrs);
  assert.equal(encaixarCitacao(cartaoFalso(40).texto), 26, "teto de 26 px");
  const nada = cartaoFalso(0);
  assert.equal(encaixarCitacao(nada.texto), 15, "nada cabe: fica no piso");
  assert.equal(nada.texto.style.fontSize, "15px");
  assert.ok(!("data-fit" in nada.card.attrs), "nada cabe: tira a marca e o cartão cresce em vez de cortar");
  assert.equal(encaixarCitacao({ style: {}, closest: () => null }), 0, "fora de um cartão não mexe");
});

test("observarMementos encaixa cada citação, observa os cartões e desliga ao chamar o retorno", () => {
  const original = globalThis.ResizeObserver;
  const vistos = [];
  let desligado = false;
  let callback = null;
  globalThis.ResizeObserver = class {
    constructor(cb) { callback = cb; }
    observe(el) { vistos.push(el); }
    disconnect() { desligado = true; }
  };
  try {
    const a = cartaoFalso(20);
    const b = cartaoFalso(17);
    const raiz = { querySelectorAll: () => [a.texto, b.texto] };
    const parar = observarMementos(raiz);
    assert.equal(a.texto.style.fontSize, "20px");
    assert.equal(b.texto.style.fontSize, "17px");
    assert.deepEqual(vistos, [a.card, b.card]);
    a.texto.style.fontSize = "";
    a.card.querySelector = () => a.texto;
    a.card.isConnected = true;
    callback([{ target: a.card }]);
    assert.equal(a.texto.style.fontSize, "20px", "refaz o encaixe quando o cartão muda de largura");
    parar();
    assert.ok(desligado);
  } finally {
    globalThis.ResizeObserver = original;
  }
  const semObservador = cartaoFalso(18);
  const parar = observarMementos({ querySelectorAll: () => [semObservador.texto] });
  assert.equal(semObservador.texto.style.fontSize, "18px", "sem ResizeObserver, encaixa uma vez");
  assert.doesNotThrow(parar);
});

test("cabeEm: quebra por palavra, as três últimas presas contam como uma", () => {
  const medir = (px) => px * 0.5;
  assert.equal(cabeEm("a b c", 100, medir, 21), true);
  assert.equal(cabeEm("palavra ".repeat(40).trim(), 100, medir, 21), false);
  assert.equal(cabeEm("palavra ".repeat(40).trim(), 100, medir, 21 * 40), true, "uma palavra por linha: 40 linhas");
  assert.equal(cabeEm("ab cd\u00a0ef", 30, medir, 42), true, "o grupo preso vai inteiro para a linha de baixo: 2 linhas");
  assert.equal(cabeEm("ab cd ef", 30, medir, 42), false, "solto, quebra em 3 linhas");
});

// Guarda do acervo (spec do post memento, "Regras de texto"): o menor cartão real é o do perfil a 320 px de tela
// (288 px, com o padding da página); a guarda usa 280 px para sobrar folga às serifas de cada aparelho. CSS de `sv-agora.css`:
// largura útil = 280 − 40 (padding lateral de 20 px) − 22 (coluna de 30 px da aspa pendurada, menos os 8 px que o miolo
// entra no padding) = 218 px; altura útil = 280 − 24
// (padding de cima) − 12 (de baixo) − 18 (fonte, 13/18 px) − 32 (ornamento, 12 px e margens de 10 px) − 44 (rodapé) = 150 px.
// Largura média de caractere: 0,5 em, calibrada no navegador com o CSS real (`e2e/test_memento_e2e.py`, teste 04): com ela,
// esta guarda reprova as mesmas citações que o navegador corta.
const MENOR_CARTAO = 280;
const LARGURA_UTIL = MENOR_CARTAO - 40 - 22;
const ALTURA_UTIL = MENOR_CARTAO - 24 - 12 - 18 - 32 - 44;
const medidor = (px) => px * 0.5;

test("toda citação do acervo cabe no menor cartão (280 px) com a letra de 15 px, sem corte", () => {
  const fora = FRASES.filter((f) => !cabeEm(prenderUltimas(f.texto), LARGURA_UTIL, medidor, ALTURA_UTIL)).map((f) => f.id);
  assert.deepEqual(fora, [], `não cabem: ${fora.join(", ")}`);
});

test("a Praça desliga o observador do desenho anterior a cada renderFeed (sem acumular ResizeObserver)", async () => {
  const { renderFeed } = await import("../client/js/render/feed-chrome.js");
  const { waitUntil } = await import("./helpers/wait-until.js");
  const original = globalThis.ResizeObserver;
  const vivos = new Set();
  let criados = 0;
  globalThis.ResizeObserver = class {
    constructor() { criados += 1; vivos.add(this); }
    observe() {}
    disconnect() { vivos.delete(this); }
  };
  try {
    const main = { innerHTML: "", querySelectorAll: () => [] };
    for (let i = 1; i <= 3; i += 1) {
      renderFeed(main, [], { activeFeed: "for-you" });
      await waitUntil(() => criados === i);
    }
    assert.equal(vivos.size, 1, `observadores vivos depois de 3 desenhos: ${vivos.size}`);
  } finally {
    globalThis.ResizeObserver = original;
  }
});

test("ao trocar a Praça por outro feed, o observador do desenho anterior é desligado", async () => {
  const { renderFeed } = await import("../client/js/render/feed-chrome.js");
  const { waitUntil } = await import("./helpers/wait-until.js");
  const original = globalThis.ResizeObserver;
  const vivos = new Set();
  globalThis.ResizeObserver = class {
    constructor() { vivos.add(this); }
    observe() {}
    disconnect() { vivos.delete(this); }
  };
  try {
    const main = { innerHTML: "", querySelectorAll: () => [] };
    renderFeed(main, [], { activeFeed: "for-you" });
    await waitUntil(() => vivos.size === 1);
    renderFeed(main, [], { activeFeed: "civic" });
    assert.equal(vivos.size, 0, "o feed Cívico não tem memento: nenhum observador vivo");
  } finally {
    globalThis.ResizeObserver = original;
  }
});
