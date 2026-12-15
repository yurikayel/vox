/**
 * @file Perfil memento (`#/memento/<slug>`, spec do post memento): o perfil de uma personalidade do acervo de domínio
 * público, que só tem memórias. O cabeçalho repete o tratamento do cartão (retrato de fundo com véu) e é o único lugar
 * com os anos de nascimento e de morte; abaixo vem um post memento por citação do autor. `?c=<id>` marca e rola até a
 * citação vinda de um link compartilhado. Slug que não existe mostra "Perfil não encontrado" com o caminho de volta.
 *
 * Carrega por `import()` (`app/route.js`, `lazyModule`), fora do boot e fora do precache até o corte: sem rede na
 * primeira vez, a rota mostra o aviso com "Tentar de novo". A folha `css/sv-memento-perfil.css` entra junto.
 * @module app/screens-memento
 */
import { renderShell } from "../render/shell.js";
import { escapeHtml } from "../shared/html.js";
import { isSaved } from "../social.js";
import { autorDoSlug, mementosDoAutor } from "../data/mementos.js";
import { formatarAno, mementoSaveId, monogramaDoAutor, renderMementoPost } from "../render/frase-do-dia.js";
import { observarMementos } from "../render/memento-fit.js";
import { getActiveUser, makeShellProps } from "./context.js";

const FOLHA_ID = "sv-memento-perfil-stylesheet";

/**
 * Linka a folha do perfil memento uma vez (idempotente); a aba Salvos também a usa (`render/memento-salvos.js`).
 *
 * @param {Document} [doc] Documento (padrão: o global).
 * @returns {void}
 */
export function garantirFolha(doc = globalThis.document) {
  if (!doc?.head || doc.getElementById(FOLHA_ID)) return;
  const link = doc.createElement("link");
  link.id = FOLHA_ID;
  link.rel = "stylesheet";
  link.href = "css/sv-memento-perfil.css";
  doc.head.appendChild(link);
}

/** Anos de vida para o cabeçalho ("1759–1797"); texto oficial não tem. */
function anosDeVida(a) {
  if (a.morte === null || a.nascimento === undefined) return "";
  return `${formatarAno(a.nascimento)}–${formatarAno(a.morte)}`;
}

/** Cabeçalho do perfil: retrato de fundo com véu, avatar, nome e anos de vida. */
function cabecalho(a) {
  const foto = a.foto ? `images/autores/${a.foto}.webp` : "";
  const fundo = foto ? `<img class="sv-mp-fundo" src="${escapeHtml(foto)}" alt="" decoding="async">` : "";
  const avatar = foto
    ? `<img src="${escapeHtml(foto)}" alt="" width="72" height="72" decoding="async" data-fallback-next><span aria-hidden="true">${escapeHtml(monogramaDoAutor(a.autor))}</span>`
    : `<span aria-hidden="true">${escapeHtml(monogramaDoAutor(a.autor))}</span>`;
  const anos = anosDeVida(a);
  return `<header class="sv-mp-cabeca">${fundo}<div class="sv-mp-veu"></div><span class="sv-mp-avatar">${avatar}</span>`
    + `<h1>${escapeHtml(a.autor)}</h1>${anos ? `<p class="sv-mp-vida">${anos}</p>` : ""}</header>`;
}

/** Post memento da lista, com a marca de destaque quando é a citação pedida em `?c=`. */
function cartao(f, c) {
  const html = renderMementoPost(f, { saved: isSaved(mementoSaveId(f.id)) });
  if (f.id !== c) return html;
  return html.replace('<article class="sv-memento" ', '<article class="sv-memento is-destaque" ').replace(/(data-memento-id="[^"]*")>/, '$1 tabindex="-1">');
}

/**
 * HTML do perfil memento: cabeçalho e um post memento por citação do autor, ou o aviso de perfil não encontrado.
 *
 * @param {string} slug Slug do autor (`data/mementos.js`).
 * @param {string} [c=""] Id da citação a marcar.
 * @returns {string} HTML do miolo da tela.
 */
export function renderMementoProfileHtml(slug, c = "") {
  const a = autorDoSlug(slug);
  if (!a) {
    return `<section class="card empty not-found"><h1>Perfil não encontrado</h1><p class="desc">Não há memórias com este endereço.</p><p><a class="btn btn-primary" href="#/">Ir para a Praça</a></p></section>`;
  }
  const lista = mementosDoAutor(slug).map((f) => cartao(f, c)).join("");
  return `<section class="sv-mp" aria-label="Memórias de ${escapeHtml(a.autor)}">${cabecalho(a)}<div class="sv-mp-lista">${lista}</div></section>`;
}

/** Monta o shell da tela e devolve o miolo. */
async function montarNoShell(user, titulo) {
  const u = user ?? (await getActiveUser());
  return renderShell(makeShellProps(u, "", titulo));
}

/**
 * Mostra o perfil memento dentro do shell. Põe o nome do autor (ou "Perfil não encontrado") em `route.titulo`, que
 * `routeTitle` usa no título do documento; encaixa as citações e, com `?c=`, rola até a citação marcada e põe o foco nela.
 *
 * @param {string|null} user Identidade ativa; `null` busca a atual.
 * @param {{slug: string, c?: string, titulo?: string}} route Descritor da rota (`app/route-parse.js`).
 * @param {object} [deps={}] Dependências injetáveis (testes).
 * @param {(user: string|null, titulo: string) => Promise<HTMLElement|null>|HTMLElement|null} [deps.montar] Monta o shell.
 * @param {(fn: () => void) => void} [deps.depois] Agenda a rolagem para depois da restauração de rolagem da rota.
 * @returns {Promise<void>}
 */
export async function showMemento(user, route, { montar = montarNoShell, depois = (fn) => setTimeout(fn, 0) } = {}) {
  const a = autorDoSlug(route.slug);
  route.titulo = a ? a.autor : "Perfil não encontrado";
  const main = await montar(user, route.titulo);
  if (!main) return;
  garantirFolha();
  main.innerHTML = renderMementoProfileHtml(route.slug, route.c);
  observarMementos(main);
  const alvo = route.c && main.querySelector(".is-destaque");
  if (alvo) {
    depois(() => {
      alvo.scrollIntoView({ block: "center" });
      alvo.focus({ preventScroll: true });
    });
  }
}
