/**
 * @file Alvos de toque de 44 px e campos de 16 px no celular (QA ao vivo, achados de toque e legibilidade): parte da régua é
 * textual, sobre `client/css/sv-agora.css`; a de 16 px e a do alvo do autor conferem a cascata (especificidade e ordem das
 * folhas, na ordem de `client/index.html`) e o recorte por `overflow`. A medição no navegador fica no roteiro de QA ao vivo
 * (375 px); aqui só se trava o contrato do CSS.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import * as css from "./helpers/css-contrato.js";

const sv = css.readCss("sv-agora.css");
const agora = css.readCss("agora.css");

const TOQUE = "@media (max-width: 47.99em), (pointer: coarse)";
const ORDEM_FOLHAS = ["style.css", "agora.css", "sv-tokens.css", "sv-agora.css", "sv-estados.css"];
const REM_PX = 16;
/** Altura de linha do nome do autor medida no navegador a 375 px. */
const LINHA_AUTOR_PX = 19.5;

/**
 * Remove comentários de uma folha.
 * @param {string} texto CSS.
 * @returns {string} CSS sem comentários.
 */
function semComentarios(texto) {
  return texto.replace(/\/\*[\s\S]*?\*\//g, "");
}

/**
 * Divide por vírgulas de nível zero (ignora as de dentro de parênteses e colchetes).
 * @param {string} texto Lista de seletores ou de argumentos.
 * @returns {string[]} Itens aparados e não vazios.
 */
function dividirLista(texto) {
  const itens = [];
  let nivel = 0;
  let atual = "";
  for (const c of texto) {
    if (c === "(" || c === "[") nivel++;
    if (c === ")" || c === "]") nivel--;
    if (c === "," && nivel === 0) {
      itens.push(atual);
      atual = "";
    } else atual += c;
  }
  itens.push(atual);
  return itens.map((i) => i.trim()).filter(Boolean);
}

/**
 * Compara duas especificidades.
 * @param {number[]} a Tripla [ids, classes, tipos].
 * @param {number[]} b Tripla [ids, classes, tipos].
 * @returns {number} Negativo se `a` < `b`, 0 se iguais, positivo se `a` > `b`.
 */
function compararEspecificidade(a, b) {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}

/**
 * Especificidade de um seletor simples (sem vírgula): `:not/:is/:has` contam pelo argumento mais específico, `:where` zero,
 * `:root` e demais pseudo-classes contam como classe; `::x` e `:before/:after` contam como tipo.
 * @param {string} seletor Seletor sem vírgula de nível zero.
 * @returns {number[]} [ids, classes/atributos/pseudo-classes, tipos/pseudo-elementos].
 */
export function especificidade(seletor) {
  const r = [0, 0, 0];
  const t = seletor.trim();
  let i = 0;
  while (i < t.length) {
    const c = t[i];
    if (c === "#") {
      r[0]++;
      i += 1 + (t.slice(i + 1).match(/^[\w-]+/)?.[0].length ?? 0);
    } else if (c === ".") {
      r[1]++;
      i += 1 + (t.slice(i + 1).match(/^[\w-]+/)?.[0].length ?? 0);
    } else if (c === "[") {
      r[1]++;
      i = t.indexOf("]", i) + 1 || t.length;
    } else if (c === ":") {
      const duplo = t[i + 1] === ":";
      const nome = t.slice(i + (duplo ? 2 : 1)).match(/^[\w-]+/)?.[0] ?? "";
      i += (duplo ? 2 : 1) + nome.length;
      let arg = null;
      if (t[i] === "(") {
        let nivel = 0;
        let j = i;
        for (; j < t.length; j++) {
          if (t[j] === "(") nivel++;
          if (t[j] === ")" && --nivel === 0) break;
        }
        arg = t.slice(i + 1, j);
        i = j + 1;
      }
      const baixo = nome.toLowerCase();
      if (duplo || ["before", "after", "first-line", "first-letter"].includes(baixo)) r[2]++;
      else if (baixo === "where") continue;
      else if (arg !== null && ["not", "is", "has", "matches"].includes(baixo)) {
        const maior = dividirLista(arg).map(especificidade).sort(compararEspecificidade).pop() ?? [0, 0, 0];
        for (let k = 0; k < 3; k++) r[k] += maior[k];
      } else r[1]++;
    } else if (/[a-zA-Z_]/.test(c)) {
      r[2]++;
      i += t.slice(i).match(/^[\w-]+/)[0].length;
    } else i++;
  }
  return r;
}

/**
 * Último compound de um seletor (depois do último combinador fora de parênteses e colchetes).
 * @param {string} seletor Seletor sem vírgula de nível zero.
 * @returns {string} Compound final.
 */
function ultimoCompound(seletor) {
  let nivel = 0;
  let inicio = 0;
  const t = seletor.trim();
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (c === "(" || c === "[") nivel++;
    else if (c === ")" || c === "]") nivel--;
    else if (nivel === 0 && /[\s>+~]/.test(c)) inicio = i + 1;
  }
  return t.slice(inicio);
}

/**
 * Regras da folha com blocos `@media` achatados, na ordem do arquivo.
 * @param {string} texto CSS.
 * @returns {{seletor: string, corpo: Map<string, string>}[]} Uma entrada por seletor da lista.
 */
function regrasAchatadas(texto) {
  const out = [];
  for (const m of semComentarios(texto).matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (m[1].trim().startsWith("@")) continue;
    const corpo = new Map();
    for (const parte of m[2].split(";")) {
      const at = parte.indexOf(":");
      if (at > 0) corpo.set(parte.slice(0, at).trim().toLowerCase(), parte.slice(at + 1).trim());
    }
    for (const seletor of dividirLista(m[1])) out.push({ seletor, corpo });
  }
  return out;
}

/**
 * Texto interno do bloco `@media` de toque (com chaves balanceadas).
 * @param {string} texto CSS.
 * @returns {string} Conteúdo do bloco, ou vazio se não existir.
 */
function blocoToque(texto) {
  const limpo = semComentarios(texto);
  const ini = limpo.indexOf(TOQUE);
  if (ini < 0) return "";
  const abre = limpo.indexOf("{", ini);
  let nivel = 0;
  for (let i = abre; i < limpo.length; i++) {
    if (limpo[i] === "{") nivel++;
    if (limpo[i] === "}" && --nivel === 0) return limpo.slice(abre + 1, i);
  }
  return "";
}

/**
 * Indica se o último compound mira um campo de formulário.
 * @param {string} seletor Seletor sem vírgula de nível zero.
 * @returns {boolean} Verdadeiro para input/select/textarea, `.form-control` ou classe terminada em `-input`.
 */
function miraCampo(seletor) {
  const c = ultimoCompound(seletor);
  return /^(?:input|select|textarea)(?![\w-])/i.test(c) || /\.form-control(?![\w-])/.test(c) || /\.[\w-]*-input(?![\w-])/.test(c);
}

/**
 * Confere a cascata do tamanho de fonte dos campos: cada regra concorrente com `font-size` diferente de 1rem tem de perder
 * para o bloco de toque de `sv-agora.css` (especificidade menor, ou igual com folha anterior).
 * @param {Record<string, string>} folhas Texto de cada folha, por nome.
 * @returns {{minima: number[], concorrentes: string[], violacoes: string[]}} Mínima do bloco de toque, seletores coletados e falhas.
 */
function avaliarFonteDosCampos(folhas) {
  const alvos = regrasAchatadas(blocoToque(folhas["sv-agora.css"])).filter((r) => r.corpo.get("font-size") === "1rem" && miraCampo(r.seletor));
  const minima = alvos.map((r) => especificidade(r.seletor)).sort(compararEspecificidade)[0] ?? [0, 0, 0];
  const concorrentes = [];
  const violacoes = [];
  const posToque = ORDEM_FOLHAS.indexOf("sv-agora.css");
  ORDEM_FOLHAS.forEach((nome, pos) => {
    for (const r of regrasAchatadas(folhas[nome])) {
      const tamanho = r.corpo.get("font-size");
      if (tamanho === undefined || !miraCampo(r.seletor)) continue;
      if (nome === "sv-agora.css" && tamanho === "1rem") continue;
      concorrentes.push(r.seletor);
      if (tamanho === "1rem") continue;
      const cmp = compararEspecificidade(especificidade(r.seletor), minima);
      if (cmp < 0 || (cmp === 0 && pos < posToque)) continue;
      violacoes.push(`${nome}: ${r.seletor} { font-size: ${tamanho} } (${especificidade(r.seletor)}) vence ou empata com ${minima}`);
    }
  });
  return { minima, concorrentes, violacoes };
}

/**
 * Indica se a regra declara `overflow` que recorta um filho posicionado.
 * @param {Map<string, string>} corpo Declarações da regra.
 * @returns {boolean} Verdadeiro se algum `overflow*` for hidden, clip, auto ou scroll.
 */
function recorta(corpo) {
  return ["overflow", "overflow-x", "overflow-y"].some((p) => /\b(?:hidden|clip|auto|scroll)\b/.test(corpo.get(p) ?? ""));
}

test("ícones do topo e botão de ícone têm 44 px (a regra base de agora.css vinha depois da de toque)", () => {
  for (const seletor of [".agora-topbar-icon", ".agora-icon-btn"]) {
    css.assertMinTarget(sv, seletor, 44);
    assert.match(css.ruleBody(sv, seletor), /(?:^|;)\s*width:\s*2\.75rem/);
    assert.match(css.ruleBody(sv, seletor), /(?:^|;)\s*height:\s*2\.75rem/);
  }
});

test("logo, tema, botões de perfil e nota crescem a 44 px de altura", () => {
  for (const seletor of [".agora-wordmark", ".theme-mode-toggle", ".agora-ui .profile-grid-btn", ".agora-ui .profile-note-bubble"]) {
    assert.match(css.ruleBody(sv, seletor), /min-height:\s*2\.75rem/, `${seletor}: min-height de 44 px`);
  }
  assert.match(css.ruleBody(sv, ".agora-wordmark"), /min-width:\s*2\.75rem/);
});

test("avatar, nome e links de texto ganham área de 44 px por ::after invisível, sem mudar o desenho", () => {
  const alvo = css.ruleBody(sv, ".avatar-link::after");
  assert.match(alvo, /content:\s*""/);
  assert.match(alvo, /height:\s*max\(100%,\s*2\.75rem\)/);
  assert.match(css.ruleBody(sv, ".avatar-link::after"), /position:\s*absolute/);
  assert.match(css.ruleBody(sv, ".voxpedia-section .desc a"), /position:\s*relative/);
  assert.equal(css.ruleBody(sv, ".post-author::after"), "", ".post-author::after foi removido de propósito (o nome recorta o filho)");
});

test("especificidade(): ids, classes, tipos, :not/:is/:has, :where e :root", () => {
  assert.deepEqual(especificidade(":root:root:root select"), [0, 3, 1]);
  assert.deepEqual(especificidade(".agora-ui .agora-composer .form-control"), [0, 3, 0]);
  assert.deepEqual(especificidade('input:not([type="checkbox"]):not(.a.b)'), [0, 3, 1]);
  assert.deepEqual(especificidade("#a .b:is(.c, #d) > li::after"), [2, 1, 2]);
  assert.deepEqual(especificidade(":where(#x .y) a:has(> img.z)"), [0, 1, 2]);
});

test("campos de 16 px vencem a cascata em tela estreita ou toque (especificidade e ordem das folhas)", () => {
  assert.ok(sv.includes(TOQUE), "bloco de toque presente");
  const folhas = Object.fromEntries(ORDEM_FOLHAS.map((nome) => [nome, css.readCss(nome)]));
  const { minima, concorrentes, violacoes } = avaliarFonteDosCampos(folhas);
  assert.ok(minima[1] >= 3, `seletores de campo do bloco de toque: especificidade mínima ${minima}`);
  for (const esperado of [
    ".form-control",
    ".agora-ui .agora-composer .form-control",
    ".agora-ui .agora-composer .agora-diff-input",
    ".agora-ui .agora-wallet .wallet-import textarea"
  ]) assert.ok(concorrentes.includes(esperado), `concorrente não coletado: ${esperado}`);
  assert.deepEqual(violacoes, []);
  // Mutação em memória: voltar a `select, textarea` simples tem de reprovar.
  const mutada = sv.replace(":root:root:root select,", "select,").replace(":root:root:root textarea,", "textarea,");
  assert.notEqual(mutada, sv, "a mutação alterou a folha");
  assert.ok(avaliarFonteDosCampos({ ...folhas, "sv-agora.css": mutada }).violacoes.length > 0, "select/textarea simples deveria reprovar");
});

test("alvo do autor não é recortado: nenhum host de ::after tem overflow que corta, e o nome ganha 44 px por padding", () => {
  const bloco = regrasAchatadas(blocoToque(sv));
  const hosts = bloco
    .filter((r) => r.seletor.endsWith("::after") && r.corpo.get("content") === '""' && r.corpo.get("position") === "absolute")
    .map((r) => r.seletor.slice(0, -"::after".length));
  assert.ok(hosts.includes(".avatar-link") && hosts.includes(".voxpedia-section .desc a"), `hosts coletados: ${hosts}`);
  const base = [...regrasAchatadas(css.readCss("style.css")), ...regrasAchatadas(agora)];
  for (const host of hosts) {
    const ultimo = ultimoCompound(host);
    const mesmoHost = (sel) => ultimoCompound(sel) === ultimo && (ultimo === host || sel === host || sel.endsWith(` ${host}`));
    for (const r of base.filter((x) => mesmoHost(x.seletor))) assert.equal(recorta(r.corpo), false, `${r.seletor}: overflow recorta o ::after de ${host}`);
  }
  const recorteAutor = base.some((r) => r.seletor === ".post-header-meta .post-author" && /\bhidden\b/.test(r.corpo.get("overflow") ?? ""));
  assert.ok(recorteAutor, "style.css ainda tem overflow: hidden em .post-header-meta .post-author (motivo do padding)");
  const autor = bloco.find((r) => r.seletor === ".post-author")?.corpo;
  assert.ok(autor, ".post-author no bloco de toque");
  const padding = Number.parseFloat(autor.get("padding-block")) * REM_PX;
  assert.match(autor.get("padding-block"), /rem$/);
  assert.ok(padding >= 0.8125 * REM_PX, `padding-block ${autor.get("padding-block")} < 0.8125rem`);
  assert.equal(Number.parseFloat(autor.get("margin-block")) * REM_PX, -padding, "margin-block é o negativo do padding");
  // 19,5 px: altura de linha do nome do autor medida no navegador a 375 px.
  assert.ok(padding * 2 + LINHA_AUTOR_PX >= 44, `${padding * 2 + LINHA_AUTOR_PX} px < 44 px`);
});

test("Pessoas e Voxpedia: a aba aberta aparece na barra do celular; as outras seguem na gaveta", () => {
  const corpo = css.ruleBody(agora, ".agora-ui .tab-item--secondary:not(.active)");
  assert.match(corpo, /display:\s*none/);
  assert.equal(css.ruleBody(agora, ".agora-ui .tab-item--secondary").includes("display: none"), false);
});

test("a folha continua sem !important", () => {
  css.assertNoImportant(sv, "sv-agora.css");
});
