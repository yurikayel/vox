/**
 * @file O JS consulta as fronteiras de largura em `em`, as mesmas do CSS (WCAG 1.4.4/1.4.10). Com a fonte padrão do
 * navegador em 20 px, `matchMedia("(min-width: 768px)")` vale 768 px enquanto a folha muda de layout aos 48em (960 px):
 * entre os dois o CSS mostra o layout estreito e o JS age como no largo. A guarda varre todo literal de texto de
 * `client/js/` (aspas, apóstrofos e template), sem depender de `matchMedia` por perto: concatenação, `${}`, constante
 * usada por variável, maiúsculas e sintaxe de intervalo também reprovam. Cada constante de `client/js/breakpoints.js`
 * fica presa ao seu par de consultas nas folhas.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import * as css from "./helpers/css-contrato.js";

// Import dinâmico: na base o módulo não existe, e um import estático derrubaria o arquivo inteiro (inconclusivo, não vermelho).
// Sem o módulo as constantes ficam `undefined` e cada teste reprova por asserção.
const { DM_SPLIT_QUERY, SHELL_DESKTOP_QUERY } = await import("../client/js/breakpoints.js").catch(() => ({}));

const RAIZ = new URL("../client/js/", import.meta.url);

/** Todos os `.js` de `client/js/`, com o caminho relativo. */
function fontes(dir = "") {
  return readdirSync(new URL(dir, RAIZ), { withFileTypes: true }).flatMap((e) => {
    const rel = join(dir, e.name).replace(/\\/g, "/");
    if (e.isDirectory()) return fontes(`${rel}/`);
    return e.name.endsWith(".js") ? [rel] : [];
  });
}

/** Fim do trecho que começa em `i`: comentário de linha, de bloco ou literal entre aspas, apóstrofos ou crases. */
function fimDoTrecho(texto, i) {
  const c = texto[i];
  if (c === "/" && texto[i + 1] === "/") return texto.indexOf("\n", i) < 0 ? texto.length : texto.indexOf("\n", i);
  if (c === "/" && texto[i + 1] === "*") return texto.indexOf("*/", i + 2) < 0 ? texto.length : texto.indexOf("*/", i + 2) + 2;
  let j = i + 1;
  while (j < texto.length && texto[j] !== c && (c === "`" || texto[j] !== "\n")) j += texto[j] === "\\" ? 2 : 1;
  return j + 1;
}

/** Todo literal de texto do JS (aspas, apóstrofos e template, `${}` incluído), sem os comentários. */
function literais(texto) {
  const saida = [];
  for (let i = 0; i < texto.length; ) {
    const c = texto[i];
    const abre = c === '"' || c === "'" || c === "`" || (c === "/" && (texto[i + 1] === "/" || texto[i + 1] === "*"));
    if (!abre) { i += 1; continue; }
    const fim = fimDoTrecho(texto, i);
    if (c !== "/") saida.push(texto.slice(i + 1, fim - 1));
    i = fim;
  }
  return saida;
}

const ABRE_CARACTERISTICA = /\(\s*(?:(?:min|max)-)?(?:device-)?(?:width|height)\s*(?::|[<>]=?|=)\s*/gi;
const INTERVALO_INVERTIDO = /\(\s*[\d.]+\s*[a-z%]*\s*[<>]=?\s*(?:width|height)/i;
const EM_COMPLETO = /^[\d.]+em\s*\)/i;
const PX_EM_QUALQUER_LUGAR = /\(\s*(?:min|max)-(?:device-)?(?:width|height)\s*:\s*[\d.]+\s*px/i;

/** Consultas de largura ou altura que não são `(min|max-width: Nem)` completas dentro do literal. */
function consultasFora(literal) {
  const achados = [];
  for (const m of literal.matchAll(ABRE_CARACTERISTICA)) {
    const resto = literal.slice(m.index + m[0].length);
    const dosDoisPontos = /^\(\s*(?:min|max)-(?:width|height)\s*:\s*$/i.test(m[0]);
    if (!dosDoisPontos || !EM_COMPLETO.test(resto)) achados.push(m[0] + resto.slice(0, 12));
  }
  if (INTERVALO_INVERTIDO.test(literal)) achados.push(literal.slice(0, 40));
  return achados;
}

/** Violações de um módulo: cada consulta de largura em literal que não seja `em` completa, e qualquer px em consulta. */
function violacoes(texto) {
  const dosLiterais = literais(texto).flatMap(consultasFora);
  const px = [...texto.matchAll(new RegExp(PX_EM_QUALQUER_LUGAR, "gi"))].map((m) => m[0]);
  return [...new Set([...dosLiterais, ...px])];
}

const TEXTOS = new Map(fontes().map((f) => [f, readFileSync(new URL(f, RAIZ), "utf8")]));

const FUGAS = {
  "px direto": 'window.matchMedia("(min-width: 1100px)").matches',
  "concatenação": 'window.matchMedia("(min-width: " + 1100 + "px)")',
  "concatenação com variável": 'matchMedia("(min-width: " + largura + "px)")',
  "template com ${}": "matchMedia(`(min-width: ${largura}px)`)",
  "constante por variável": 'const Q = "screen and (min-width: 1100px)"; return matchMedia(Q).matches;',
  "px maiúsculo": 'matchMedia("(MIN-WIDTH: 1100PX)")',
  "sintaxe de intervalo": 'matchMedia("(width >= 1100px)")',
  "intervalo invertido": 'matchMedia("(1100px <= width)")',
  "intervalo em em": 'matchMedia("(width >= 48em)")',
  "px depois de outro matchMedia": 'matchMedia("(prefers-reduced-motion: reduce)") && matchMedia("(min-width: 1100px)")',
  "max-width em px": "matchMedia('(max-width: 1023.98px)')",
  "altura em px": 'matchMedia("(min-height: 700px)")',
  "largura do aparelho em px": 'matchMedia("(min-device-width: 768px)")',
  "largura do aparelho em em": 'matchMedia("(max-device-width: 48em)")',
  "largura do aparelho por concatenação": 'matchMedia("(min-device-width: " + 768 + "px)")',
  "comentário com a consulta": '// matchMedia("(min-width: 768px)")\nconst x = 1;',
};

const LIMPOS = {
  "em completo": 'matchMedia("(min-width: 48em)")',
  "outra característica": 'matchMedia("(prefers-color-scheme: dark)")',
  "estilo em linha": '`<div style="flex:1; min-width:12rem; max-width:400px;">`',
  "código com width": "if (box.width > 0 && (width > 0)) return size.width;",
  "texto sem consulta": '"a largura é 1100px, mas isto não é uma consulta"',
};

test("a varredura reprova cada fuga e aceita o texto limpo", () => {
  for (const [nome, texto] of Object.entries(FUGAS)) assert.notEqual(violacoes(texto).length, 0, `escapou: ${nome}`);
  for (const [nome, texto] of Object.entries(LIMPOS)) assert.deepEqual(violacoes(texto), [], `falso positivo: ${nome}`);
});

test("nenhuma consulta de largura em px em client/js, em qualquer literal", () => {
  assert.ok(TEXTOS.size > 100, "a leitura dos módulos acha os arquivos");
  const usos = [...TEXTOS].flatMap(([arquivo, texto]) => violacoes(texto).map((v) => `${arquivo}: ${v}`));
  assert.deepEqual(usos, [], "a fronteira de largura no JS é em `em`, uma constante de client/js/breakpoints.js");
});

/** Cada constante e o par de consultas das folhas: o `min-width` da constante e o `max-width` 0,01em abaixo dele. */
const PARES = [
  ["SHELL_DESKTOP_QUERY", SHELL_DESKTOP_QUERY, "48em", "47.99em"],
  ["DM_SPLIT_QUERY", DM_SPLIT_QUERY, "68.75em", "68.74em"],
];

test("cada constante é a fronteira do seu par: o valor exato e as duas pontas do par nas folhas", () => {
  const folhas = readdirSync(new URL("../client/css/", import.meta.url)).filter((f) => f.endsWith(".css")).map((f) => css.readCss(f));
  const nasFolhas = (consulta) => folhas.some((c) => c.includes(`(${consulta})`));
  for (const [nome, consulta, min, max] of PARES) {
    assert.equal(consulta, `(min-width: ${min})`, `${nome} é a fronteira de ${min}`);
    assert.ok(nasFolhas(`min-width: ${min}`), `${nome}: falta (min-width: ${min}) nas folhas`);
    assert.ok(nasFolhas(`max-width: ${max}`), `${nome}: falta o par (max-width: ${max}) nas folhas`);
  }
});

test("o shell e a DM usam as constantes, não um texto próprio", () => {
  const shell = TEXTOS.get("render/shell-drawer.js");
  const dm = TEXTOS.get("app/screens-dm-thread.js");
  assert.match(shell, /matchMedia\(SHELL_DESKTOP_QUERY\)/);
  assert.match(dm, /matchMedia\(DM_SPLIT_QUERY\)/);
  assert.match(shell, /import \{ SHELL_DESKTOP_QUERY \} from "\.\.\/breakpoints\.js"/);
  assert.match(dm, /import \{ DM_SPLIT_QUERY \} from "\.\.\/breakpoints\.js"/);
});
