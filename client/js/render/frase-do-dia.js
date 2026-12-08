/**
 * @file "Frase do dia" da Praça: cartão estático, offline, com uma citação de domínio público do acervo
 * `data/frases-dominio-publico.js`. A frase muda a cada dia pela data LOCAL do aparelho (sem rede, sem relógio do
 * servidor, sem sorteio): o índice é o número do dia do calendário civil local, módulo o tamanho do acervo.
 * @module render/frase-do-dia
 */
import { FRASES } from "../data/frases-dominio-publico.js";
import { escapeHtml } from "./util.js";

const MS_POR_DIA = 86_400_000;

/**
 * Número do dia do calendário civil LOCAL de `data` (a mesma data local dá o mesmo número, em qualquer fuso e em
 * horário de verão, porque usa só ano, mês e dia locais).
 *
 * @param {Date} data Momento de referência.
 * @returns {number} Dias desde 1970-01-01 no calendário local.
 */
export function numeroDoDiaLocal(data) {
  return Math.floor(Date.UTC(data.getFullYear(), data.getMonth(), data.getDate()) / MS_POR_DIA);
}

/**
 * Frase do dia: determinística pela data local.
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

/**
 * HTML do cartão da Frase do dia. Texto sempre escapado; sem imagem, sem emoji, sem rede.
 *
 * @param {Date} [data] Momento de referência (padrão: agora).
 * @returns {string} HTML do cartão, ou "" se não há frase.
 */
export function renderFraseDoDia(data = new Date()) {
  const f = fraseDoDia(data);
  if (!f) return "";
  const nota = f.traducao ? " Tradução própria." : "";
  return `
    <aside class="sv-frase" aria-labelledby="sv-frase-titulo">
      <h2 id="sv-frase-titulo" class="sv-frase-titulo">Frase do dia</h2>
      <figure class="sv-frase-figura">
        <blockquote class="sv-frase-texto"><p>${escapeHtml(f.texto)}</p></blockquote>
        <figcaption class="sv-frase-fonte"><span class="sv-frase-autor">${escapeHtml(f.autor)}</span>, <cite>${escapeHtml(f.obra)}</cite>, ${escapeHtml(formatarAno(f.ano, f.aprox))}.${nota}</figcaption>
      </figure>
    </aside>`;
}
