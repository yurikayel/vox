/**
 * @file Post memento: citação do acervo de domínio público num cartão quadrado com o retrato de fundo. Na Praça sai a
 * do dia, pela data LOCAL do aparelho; o cartão leva ao perfil memento, menos os dois botões. Retrato fora do
 * precache (sem ele, fundo liso e monograma); o encaixe da citação vem por `import()` (`render/memento-fit.js`).
 * @module render/frase-do-dia
 */
import { FRASES, FOTOS_AUTORES, slugDoAutor } from "../data/frases-dominio-publico.js";
import { escapeHtml } from "./util.js";
import { iconBookmark, iconShare } from "./ig-toolbar.js";

const MS_POR_DIA = 86_400_000;

/**
 * Número do dia do calendário civil LOCAL de `data` (só ano, mês e dia locais).
 *
 * @param {Date} data Momento de referência.
 * @returns {number} Dias desde 1970-01-01 no calendário local.
 */
export function numeroDoDiaLocal(data) {
  return Math.floor(Date.UTC(data.getFullYear(), data.getMonth(), data.getDate()) / MS_POR_DIA);
}

/**
 * Citação do dia: determinística pela data local.
 *
 * @param {Date} [data] Momento de referência (padrão: agora).
 * @param {readonly object[]} [acervo] Acervo (padrão: o do app).
 * @returns {object|null} Item do acervo, ou `null` se o acervo está vazio ou a data é inválida.
 */
export function fraseDoDia(data = new Date(), acervo = FRASES) {
  if (!acervo.length || Number.isNaN(data.getTime())) return null;
  const n = acervo.length;
  return acervo[((numeroDoDiaLocal(data) % n) + n) % n];
}

/**
 * Ano para leitura: "1881", "c. 1548", "330 a.C." ou "c. 330 a.C.".
 *
 * @param {number} ano Ano (negativo antes da era comum).
 * @param {boolean} [aprox] Ano aproximado.
 * @returns {string}
 */
export function formatarAno(ano, aprox = false) {
  const base = ano < 0 ? `${-ano} a.C.` : String(ano);
  return aprox ? `c. ${base}` : base;
}

const PARTICULAS = new Set(["de", "da", "do", "das", "dos", "e", "em", "von", "van", "la", "le", "di"]);

/**
 * Monograma: inicial do primeiro nome e do último sobrenome ("Machado de Assis" vira "MA"), só antes da vírgula; texto
 * oficial leva "§".
 *
 * @param {string} autor Nome como no acervo.
 * @returns {string} Uma ou duas letras maiúsculas, ou "§".
 */
export function monogramaDoAutor(autor) {
  if (autor === "Texto oficial") return "§";
  const nomes = autor.split(",")[0].split(/\s+/).filter((n) => n && !PARTICULAS.has(n.toLowerCase()));
  const letras = [nomes[0], nomes.length > 1 ? nomes[nomes.length - 1] : ""].map((n) => Array.from(n || "")[0] || "");
  return letras.join("").toLocaleUpperCase("pt-BR");
}

/**
 * Une as `n` últimas palavras com U+00A0 (a última linha nunca fica com uma ou duas). Até 5 palavras, volta igual.
 *
 * @param {string} texto Citação.
 * @param {number} [n=3] Quantas palavras prender.
 * @returns {string}
 */
export function prenderUltimas(texto, n = 3) {
  const p = texto.split(" ");
  return p.length > 5 ? `${p.slice(0, -n).join(" ")} ${p.slice(-n).join(" ")}` : texto;
}

/**
 * Id do memento na lista de guardados (a dos posts), com prefixo para não colidir com post.
 *
 * @param {string} fraseId Id da frase no acervo.
 * @returns {string} `memento:<id>`.
 */
export function mementoSaveId(fraseId) {
  return `memento:${fraseId}`;
}

/** Imagem do retrato; `data-fallback-next` esconde a que não carregou (`app/dom-delegates.js`). */
const img = (classe, foto, extra = "") => `<img class="${classe}" src="images/autores/${foto}.webp" alt=""${extra} loading="lazy" decoding="async" data-fallback-next>`;

const ORNAMENTO = '<svg class="sv-memento-orn" viewBox="0 0 120 12" aria-hidden="true"><path d="M0 6h52m16 0h52M60 1l5 5-5 5-5-5z" fill="none" stroke="currentColor" stroke-width=".8"/><circle cx="60" cy="6" r="1.3" fill="currentColor"/></svg>';

/**
 * HTML do post memento (texto escapado; sem datas de vida nem nota de tradução).
 *
 * @param {import("../data/frases-dominio-publico.js").FraseDominioPublico} f Item do acervo.
 * @param {object} [options={}] Estado.
 * @param {boolean} [options.saved] Já está guardado (`aria-pressed` do botão).
 * @returns {string} HTML do `article.sv-memento`.
 */
export function renderMementoPost(f, { saved = false } = {}) {
  const foto = FOTOS_AUTORES[f.autor];
  const autor = escapeHtml(f.autor);
  return `<article class="sv-memento" data-memento-id="${escapeHtml(f.id)}">${foto ? img("sv-memento-fundo", foto) : ""}<div class="sv-memento-veu"></div>`
    + `<a class="sv-memento-link" href="#/memento/${slugDoAutor(f.autor)}" aria-label="${autor}, abrir perfil"></a>`
    + `<div class="sv-memento-meio"><blockquote class="sv-memento-texto"><p>${escapeHtml(prenderUltimas(f.texto))}</p></blockquote></div>`
    + `<p class="sv-memento-fonte"><cite>${escapeHtml(f.obra)}</cite>, ${formatarAno(f.ano, f.aprox)}</p>${ORNAMENTO}`
    + `<div class="sv-memento-rodape"><button type="button" class="sv-memento-acao" data-memento-share aria-label="Compartilhar">${iconShare()}</button>`
    + `<button type="button" class="sv-memento-acao" data-memento-save aria-label="Guardar" aria-pressed="${saved}">${iconBookmark(saved)}</button>`
    + `<span class="sv-memento-nome">${autor}</span><span class="sv-memento-avatar">${foto ? img("sv-memento-foto", foto, ' width="32" height="32"') : ""}`
    + `<span class="sv-memento-mono" aria-hidden="true">${escapeHtml(monogramaDoAutor(f.autor))}</span></span></div></article>`;
}

/**
 * Post memento da citação do dia, para a Praça.
 *
 * @param {Date} [data] Momento de referência (padrão: agora).
 * @param {(id: string) => boolean} [isSaved] Diz se o id guardado (`memento:<id>`) está na lista.
 * @returns {string} HTML do cartão, ou "" se não há citação.
 */
export function renderFraseDoDia(data = new Date(), isSaved = () => false) {
  const f = fraseDoDia(data);
  return f ? renderMementoPost(f, { saved: isSaved(mementoSaveId(f.id)) }) : "";
}
