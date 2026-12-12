/**
 * @file Leitura estática de CSS para testes de contrato: regras com @media achatado, especificidade, último compound e o bloco
 * de toque. Não resolve cascata de verdade; serve para travar contratos de seletor e ordem de folha.
 */

/** Consulta de mídia do bloco de celular e toque de `sv-agora.css`. */
export const TOQUE = "@media (max-width: 47.99em), (pointer: coarse)";

/**
 * Remove comentários de uma folha.
 * @param {string} texto CSS.
 * @returns {string} CSS sem comentários.
 */
export function semComentarios(texto) {
  return texto.replace(/\/\*[\s\S]*?\*\//g, "");
}

/**
 * Divide por vírgulas de nível zero (ignora as de dentro de parênteses e colchetes).
 * @param {string} texto Lista de seletores ou de argumentos.
 * @returns {string[]} Itens aparados e não vazios.
 */
export function dividirLista(texto) {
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
export function compararEspecificidade(a, b) {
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
export function ultimoCompound(seletor) {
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
export function regrasAchatadas(texto) {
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
export function blocoToque(texto) {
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
