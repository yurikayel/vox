/**
 * @file Cartão de estado de tela, o mesmo para toda a Vox: carregando, vazio, erro e sem conexão. Só renderização
 * (HTML em texto); o CSS fica em `client/css/sv-estados.css`, carregado pela tela que usa o cartão.
 *
 * O botão é opcional e só existe com `action`: ele leva `data-*` para o tratador da tela (sem `data-*` não há como o
 * tratador achar o botão, então o cartão recusa). Assim nenhum estado traz botão morto. O link secundário (`link`) é
 * só navegação interna (`#/…`), sem tratador, e vem depois do botão.
 *
 * Com `title` o cartão é o de página inteira (ornamento, título em serifa, texto e uma ação só); sem `title` é a forma
 * compacta, que segue nas telas ainda não migradas e na falha em linha acima de uma lista.
 * @module shared/state-card
 */
import { escapeHtml } from "./html.js";

/** Os 4 estados de tela. Estados particulares (por exemplo "enviando") são um destes com texto próprio. */
export const STATE_KINDS = Object.freeze(["loading", "empty", "error", "offline"]);

const DEFAULT_ROWS = 3;
const MAX_ROWS = 8;
const DATA_KEY_RE = /^[a-z][a-z0-9-]*$/;
const LINK_HREF_RE = /^#\/[A-Za-z0-9\-._~%/?=&]*$/;

const ICONS = Object.freeze({
  empty: `<circle cx="12" cy="12" r="9"/><path d="M8 12h8"/>`,
  error: `<path d="M12 3 2 20h20L12 3Z"/><path d="M12 10v4M12 17.5v.5"/>`,
  offline: `<path d="M3 3l18 18"/><path d="M5 12a10 10 0 0 1 3-2M10 6.2A10 10 0 0 1 19 12M8.5 15.5a5 5 0 0 1 7 0"/><path d="M12 19v.5"/>`,
});

function iconSvg(kind) {
  return `<svg class="sv-state-icon" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[kind]}</svg>`;
}

function dataAttributes(data) {
  const entries = Object.entries(data || {});
  if (!entries.length) throw new Error("Botão de estado sem data-*: o tratador da tela não acharia o botão.");
  return entries
    .map(([key, value]) => {
      if (!DATA_KEY_RE.test(key)) throw new Error(`Chave data-* inválida no botão de estado: ${key}`);
      return `data-${key}="${escapeHtml(value)}"`;
    })
    .join(" ");
}

function internalHref(href) {
  if (!LINK_HREF_RE.test(String(href || ""))) throw new Error(`Link de estado só aceita rota interna (#/…): ${href}`);
  return escapeHtml(href);
}

function actionButton(action) {
  if (!action) return "";
  const label = String(action.label || "").trim();
  if (!label) throw new Error("Botão de estado sem rótulo.");
  if (action.href) return `<a class="sv-state-action" href="${internalHref(action.href)}">${escapeHtml(label)}</a>`;
  return `<button type="button" class="sv-state-action" ${dataAttributes(action.data)}>${escapeHtml(label)}</button>`;
}

function secondaryActionButton(secondaryAction, action) {
  if (!secondaryAction) return "";
  if (!action) throw new Error("Segundo botão de estado sem o botão principal.");
  return actionButton(secondaryAction);
}

/**
 * Codifica um valor para a rota de um link do cartão: além do `encodeURIComponent`, troca `! ' ( ) *` (que ele deixa
 * passar e que o cartão recusa no `href`) pelos códigos de porcentagem.
 * @param {string} value Valor a pôr na rota (id de comunidade, por exemplo).
 * @returns {string} Valor seguro para o `href` do link do cartão.
 */
export function encodeRouteParam(value) {
  return encodeURIComponent(value).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

function secondaryLink(link) {
  if (!link) return "";
  const label = String(link.label || "").trim();
  if (!label) throw new Error("Link de estado sem rótulo.");
  return `<a class="sv-state-link" href="${internalHref(link.href)}">${escapeHtml(label)}</a>`;
}

function skeletonRows(rows) {
  const count = Math.min(MAX_ROWS, Math.max(1, Math.trunc(Number(rows)) || DEFAULT_ROWS));
  return `<span class="sv-skeleton-row"></span>`.repeat(count);
}

function loadingCard({ text, rows }) {
  const label = String(text || "").trim();
  const message = label ? `<p class="sv-state-text">${escapeHtml(label)}</p>` : `<span class="sr-only">Carregando…</span>`;
  return `<div class="sv-state sv-state--loading" role="status" aria-busy="true">${message}${skeletonRows(rows)}</div>`;
}

function pageCard({ kind, title, text, action, secondaryAction, link }) {
  if (secondaryAction || link) throw new Error("O cartão de página leva uma ação só.");
  const body = text ? `<p class="sv-state-text">${escapeHtml(text)}</p>` : "";
  return `<div class="sv-state sv-state--${kind} sv-state--page" role="${kind === "error" ? "alert" : "status"}"><span class="sv-state-ornament" aria-hidden="true"><i></i></span><h2 class="sv-state-title">${escapeHtml(title)}</h2>${body}${actionButton(action)}</div>`;
}

/**
 * Desenha o cartão de um dos 4 estados de tela.
 * - `loading`: `aria-busy`, `rows` barras de esqueleto (padrão 3) e "Carregando…" só para leitor de tela, ou o `text` visível.
 * - `empty`, `error`, `offline`: ícone decorativo, uma frase, no máximo 2 botões (o principal e um segundo, que só existe
 * com o principal) e no máximo 1 link secundário.
 * @param {object} spec Descrição do cartão.
 * @param {"loading"|"empty"|"error"|"offline"} spec.kind Estado; qualquer outro valor lança erro.
 * @param {string} [spec.title] Título; com ele sai o cartão de página inteira, em que o erro é `role="alert"`.
 * @param {string} [spec.text] Frase do estado (escapada); nos 3 últimos kinds é o corpo do cartão.
 * @param {{label: string, data?: Object<string, string>, href?: string}} [spec.action] Ação principal: com `href` (`#/…`) é
 * um link com cara de botão; sem ele, `data` vira `data-*` escapado e não pode ser vazio. Sem `action` não há `<button>`.
 * @param {{label: string, data: Object<string, string>}} [spec.secondaryAction] Segundo botão, depois do principal (por exemplo
 * "Recarregar a página" ao lado de "Tentar de novo"); mesmas regras de `action`, e sem `action` lança erro.
 * @param {{label: string, href: string}} [spec.link] Link secundário para uma rota interna (`#/…`); outro endereço lança erro.
 * @param {number} [spec.rows=3] Barras do esqueleto (de 1 a 8), só em `loading`.
 * @returns {string} HTML do cartão.
 */
export function renderStateCard({ kind, title = "", text = "", action = null, secondaryAction = null, link = null, rows = DEFAULT_ROWS } = {}) {
  if (!STATE_KINDS.includes(kind)) throw new Error(`Estado de tela desconhecido: ${kind}`);
  if (kind === "loading") return loadingCard({ text, rows });
  if (title) return pageCard({ kind, title, text, action, secondaryAction, link });
  return `<div class="sv-state sv-state--${kind}" role="status">${iconSvg(kind)}<p class="sv-state-text">${escapeHtml(text)}</p>${actionButton(action)}${secondaryActionButton(secondaryAction, action)}${secondaryLink(link)}</div>`;
}
