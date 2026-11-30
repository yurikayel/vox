/**
 * @file Pontos de quebra de largura em `em`, não em px (WCAG 1.4.4/1.4.10), com a mesma unidade em todas as folhas.
 * A query em px olha a largura da janela e ignora a fonte padrão do navegador; em `em` ela acompanha (1em = fonte
 * padrão, 16 px por omissão). Se duas folhas aplicam metades do mesmo layout, uma em px e outra em `em`, com a fonte maior
 * as metades deixam de coincidir e o shell quebra. Também não pode sobrar buraco entre o par estreito e o largo: com
 * `max-width: 47.9375em` e `min-width: 48em`, a 959 px (fonte de 20 px) nenhuma das duas casa. O par é
 * `(max-width: 47.99em)` com `(min-width: 48em)` (folga de 0,01em, 0,2 px a 20 px, só para larguras fracionárias). A
 * sintaxe de intervalo (`(width < 48em)`) não entra: antes do Safari 16.4 a query inteira vira `not all` e o celular perde o
 * layout estreito.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import * as css from "./helpers/css-contrato.js";

const FOLHAS = readdirSync(new URL("../client/css/", import.meta.url)).filter((f) => f.endsWith(".css"));

/** Pontos de quebra (px) que existiam antes da conversão; todo `em` tem de ser um deles dividido por 16. */
const PX_CONHECIDOS = new Set([360, 480, 520, 600, 640, 680, 768, 820, 1024, 1100]);

const LEGADO = /\(\s*(min|max)-(width|height)\s*:\s*([\d.]+)(px|em|rem)\s*\)/g;
const INTERVALO = /\(\s*width\s*(<=|>=|<|>)\s*([\d.]+)(px|em|rem)\s*\)/g;

/** Condições de largura/altura de cada `@media` de uma folha. */
function condicoes(folha) {
  const texto = css.readCss(folha).replace(/\/\*[\s\S]*?\*\//g, "");
  const out = [];
  for (const m of texto.matchAll(/@media([^{]*)\{/g)) {
    for (const c of m[1].matchAll(LEGADO)) out.push({ folha, texto: `${c[1]}-${c[2]}: ${c[3]}${c[4]}`, kind: c[1], value: Number(c[3]), unit: c[4] });
    for (const c of m[1].matchAll(INTERVALO)) out.push({ folha, texto: `width ${c[1]} ${c[2]}${c[3]}`, kind: c[1].startsWith("<") ? "max" : "min", value: Number(c[2]), unit: c[3], range: true });
  }
  return out.map((c) => ({ ...c, px: c.value * (c.unit === "px" ? 1 : 16) }));
}

const TODAS = FOLHAS.flatMap(condicoes);

test("nenhuma query de largura em px, em folha nenhuma", () => {
  assert.ok(TODAS.length > 40, "a leitura das folhas acha as queries");
  const sobra = TODAS.filter((c) => c.unit === "px");
  assert.deepEqual(sobra.map((c) => `${c.folha}: ${c.texto}`), [], "cada ponto de quebra em px vira em (px/16)");
});

/** Pares max/min em `em` com o mesmo valor que já se sobrepunham na base (520 px dos dois lados), em regras sem par de layout. */
const SOBREPOSTOS_NA_BASE = new Map([[32.5, "o 520 px de max-width e o de min-width da base já valiam juntos a 520 px; são regras de elementos diferentes, sem par"]]);

test("o par estreito/largo não deixa buraco nem se sobrepõe: min − max fica entre 0,0099em e 0,0101em", () => {
  const em = TODAS.filter((c) => c.unit === "em");
  const mins = em.filter((c) => c.kind === "min").map((c) => c.value);
  const folgaMaior = (c) => mins.some((m) => m > c.value && m - c.value > 0.0101 && m - c.value < 0.5);
  const sobrepoe = (c) => !SOBREPOSTOS_NA_BASE.has(c.value) && mins.some((m) => m >= c.value && m - c.value < 0.0099);
  const maxes = em.filter((c) => c.kind === "max");
  assert.deepEqual(maxes.filter(folgaMaior).map((c) => `${c.folha}: ${c.texto} (buraco)`), [], "o par é max-width: (N − 0.01)em com min-width: Nem");
  assert.deepEqual(maxes.filter(sobrepoe).map((c) => `${c.folha}: ${c.texto} (sobreposição)`), [], "com max-width: Nem e min-width: Nem os dois valem juntos a N");
  for (const [valor, motivo] of SOBREPOSTOS_NA_BASE) {
    assert.ok(motivo.length > 20, "a exceção diz o motivo");
    assert.ok(maxes.some((c) => c.value === valor) && mins.includes(valor), `${valor}em já não se sobrepõe: tire-o de SOBREPOSTOS_NA_BASE`);
  }
});

test("nenhuma folha usa sintaxe de intervalo de mídia (width < Nem, width >= Nem, Npx <= width)", () => {
  const usos = FOLHAS.flatMap((folha) => {
    const texto = css.readCss(folha).replace(/\/\*[\s\S]*?\*\//g, "");
    return [...texto.matchAll(/@media([^{]*)\{/g)].filter((m) => /[<>]/.test(m[1])).map((m) => `${folha}: @media${m[1].trimEnd()}`);
  });
  assert.deepEqual(usos, [], "antes do Safari 16.4 o intervalo vira not all e o celular perde o layout estreito");
  assert.ok(TODAS.some((c) => c.unit === "em" && c.kind === "max" && c.value === 47.99), "o par estreito do shell é max-width: 47.99em");
});

test("toda query em em vale um ponto de quebra que já existia (px/16, ou menos 0,01em no lado estreito), nenhuma conta errada", () => {
  const legado = (c) => PX_CONHECIDOS.has(c.px) || (c.kind === "max" && PX_CONHECIDOS.has(Math.round((c.value + 0.01) * 16)));
  const errados = TODAS.filter((c) => c.unit === "em" && !legado(c)).map((c) => `${c.folha}: ${c.texto} = ${c.px}px`);
  assert.deepEqual(errados, [], "o em vale px/16 de um ponto de quebra da base");
});
