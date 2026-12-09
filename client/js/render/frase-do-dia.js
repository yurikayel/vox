/**
 * @file Cartão-homenagem da Praça: uma citação de domínio público do acervo `data/frases-dominio-publico.js` com o
 * retrato do autor, sem rótulo visível (o nome da região fica só para leitor de tela). A frase muda a cada dia pela data
 * LOCAL do aparelho (sem rede, sem relógio do servidor, sem sorteio): o índice é o número do dia do calendário civil
 * local, módulo o tamanho do acervo. O retrato é um arquivo do próprio app (`images/autores/`, fora do precache); sem
 * ele (autor sem foto livre, ou aparelho offline que ainda não o baixou) o cartão mostra o monograma do autor.
 * @module render/frase-do-dia
 */
import { FRASES, FOTOS_AUTORES } from "../data/frases-dominio-publico.js";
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

const PARTICULAS = new Set(["de", "da", "do", "das", "dos", "e", "em", "von", "van", "la", "le", "di"]);
const AUTOR_OFICIAL = "Texto oficial";

/**
 * Monograma do autor: inicial do primeiro nome e do último sobrenome ("Machado de Assis" vira "MA"); nome simples dá
 * uma letra; texto oficial leva o "§". Só o que vem antes da vírgula conta ("Sócrates, em Platão" vira "S").
 *
 * @param {string} autor Nome como no acervo.
 * @returns {string} Uma ou duas letras maiúsculas, ou "§".
 */
export function monogramaDoAutor(autor) {
  if (autor === AUTOR_OFICIAL) return "§";
  const nomes = autor.split(",")[0].split(/\s+/).filter((n) => n && !PARTICULAS.has(n.toLowerCase()));
  const letras = [nomes[0], nomes.length > 1 ? nomes[nomes.length - 1] : ""].map((n) => Array.from(n || "")[0] || "");
  return letras.join("").toLocaleUpperCase("pt-BR");
}

/**
 * Retrato do cartão: foto em preto e branco com `alt` e dimensões fixas (o cartão não se mexe quando ela chega), com o
 * monograma logo depois. Sem foto, só o monograma. O `data-fallback-next` faz o ouvinte global de erro de imagem
 * (`app/dom-delegates.js`) esconder a foto que não carregou e mostrar o monograma.
 *
 * @param {{autor: string}} f Item do acervo.
 * @returns {string} HTML do retrato.
 */
function htmlRetrato(f) {
  const foto = FOTOS_AUTORES[f.autor];
  const mono = `<span class="sv-frase-monograma" aria-hidden="true">${escapeHtml(monogramaDoAutor(f.autor))}</span>`;
  const img = foto
    ? `<img class="sv-frase-foto" src="images/autores/${escapeHtml(foto)}.webp" alt="Retrato de ${escapeHtml(f.autor)}" width="100" height="125" loading="lazy" decoding="async" data-fallback-next>`
    : "";
  return `<div class="sv-frase-retrato">${img}${mono}</div>`;
}

/**
 * Nome da região para leitor de tela (o cartão não mostra rótulo).
 *
 * @param {{autor: string}} f Item do acervo.
 * @returns {string} Texto, sem HTML.
 */
function nomeDaRegiao(f) {
  return f.autor === AUTOR_OFICIAL ? "Frase do dia: texto oficial" : `Frase do dia, de ${f.autor}`;
}

/**
 * HTML do cartão-homenagem. Texto sempre escapado; a única imagem é o retrato do próprio app, sem rede nem emoji.
 *
 * @param {Date} [data] Momento de referência (padrão: agora).
 * @returns {string} HTML do cartão, ou "" se não há frase.
 */
export function renderFraseDoDia(data = new Date()) {
  const f = fraseDoDia(data);
  if (!f) return "";
  const nota = f.traducao ? " Tradução própria." : "";
  const ano = formatarAno(f.ano, f.aprox);
  return `
    <aside class="sv-frase" aria-labelledby="sv-frase-titulo">
      <h2 id="sv-frase-titulo" class="sr-only">${escapeHtml(nomeDaRegiao(f))}</h2>
      <figure class="sv-frase-figura">
        ${htmlRetrato(f)}
        <blockquote class="sv-frase-texto"><p>${escapeHtml(f.texto)}</p></blockquote>
        <figcaption class="sv-frase-fonte"><span class="sv-frase-autor">${escapeHtml(f.autor)}</span><span class="sr-only">, </span><span class="sv-frase-obra"><cite>${escapeHtml(f.obra)}</cite>, ${escapeHtml(ano)}${ano.endsWith(".") ? "" : "."}${nota}</span></figcaption>
      </figure>
    </aside>`;
}
