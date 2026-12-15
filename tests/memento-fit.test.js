/**
 * @file Encaixe da citação do post memento: busca binária do maior tamanho (26 a 15 px) que cabe sem corte, o
 * observador que refaz o encaixe quando o cartão muda de largura, e a guarda do acervo: toda citação cabe num cartão
 * de 320 px com 15 px.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { FRASES } from "../client/js/data/frases-dominio-publico.js";
import { prenderUltimas } from "../client/js/render/frase-do-dia.js";
import { cabeEm, encaixarCitacao, observarMementos } from "../client/js/render/memento-fit.js";

/** Cartão falso: a altura do conteúdo cresce com a letra; só cabe a partir de `cabeAte` px. */
function cartaoFalso(cabeAte) {
  const card = { attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } };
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
  const nada = cartaoFalso(0).texto;
  assert.equal(encaixarCitacao(nada), 15, "nada cabe: fica no piso, sem cortar");
  assert.equal(nada.style.fontSize, "15px");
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

// Guarda do acervo (spec do post memento, "Regras de texto"): cartão de 320 px com o CSS de `sv-agora.css`.
// Largura útil: 320 − 40 (padding lateral de 20 px) − 22 (margem da aspa pendurada) = 258 px.
// Altura útil: 320 − 24 (padding de cima) − 12 (de baixo) − 18 (fonte, 13/18 px) − 32 (ornamento, 12 px e margens de
// 10 px) − 44 (rodapé) = 190 px. Largura média de caractere da serifa: 0,52 em (estimativa conservadora).
const LARGURA_UTIL = 320 - 40 - 22;
const ALTURA_UTIL = 320 - 24 - 12 - 18 - 32 - 44;
const medidor = (px) => px * 0.52;

test("toda citação do acervo cabe no cartão de 320 px com a letra de 15 px, sem corte", () => {
  const fora = FRASES.filter((f) => !cabeEm(prenderUltimas(f.texto), LARGURA_UTIL, medidor, ALTURA_UTIL)).map((f) => f.id);
  assert.deepEqual(fora, [], `não cabem: ${fora.join(", ")}`);
});
