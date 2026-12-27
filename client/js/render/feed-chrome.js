/**
 * @file Chrome do feed principal: stories, abas, Bluesky e orquestração `renderFeed`.
 *
 * @module render/feed-chrome
 */
import * as mock from "../mock.js";
import * as profileDirectory from "../profile-directory.js";
import * as gossipRetract from "../gossip-retract-ui.js";
import { isWelcomeRouteId } from "../vox-welcome-profile.js";
import { isElectoralModeActive } from "../electoral-period.js";
import { escapeHtml } from "./util.js";
import { rememberVisible } from "../repost-index.js";
import { renderCivicFeedIntro } from "./civic-block.js";
import { renderInlineComposer } from "./feed-composer.js";
import { renderPostItem } from "./feed-post-item.js";
import { isRecentPost } from "./feed-post-media.js";
import { renderStateCard } from "../shared/state-card.js";

/**
 * Faixa horizontal de stories (perfis demo ou lista customizada).
 * @param {object[]|null} [customProfiles=null] Perfis com `routeId`, `name`, `avatar`.
 * @returns {string} HTML da strip ou placeholder oculto se vazio.
 */
export function renderStoriesStrip(customProfiles = null) {
  const profiles = customProfiles || Object.values(mock.MOCK_DEMO_PROFILES || {});
  if (!profiles.length) return '<div class="stories-strip stories-strip--empty" style="display:none;"></div>';
  const items = profiles
    .map((p) => {
      const avatarSrc = p.avatar || "icons/icon.svg";
      const firstName = (p.name || p.handle || "Autor").split(" ")[0];
      const ringClass = isWelcomeRouteId(p.routeId) ? "story-ring story-ring--official" : "story-ring";
      return `
        <a class="story-item" href="#/u/${encodeURIComponent(p.routeId)}" title="Ver perfil de ${escapeHtml(p.name)}">
          <div class="${ringClass}">
            <img class="story-avatar" src="${escapeHtml(avatarSrc)}" alt="${escapeHtml(p.name)}" loading="lazy" />
          </div>
          <span class="story-name">${escapeHtml(firstName)}</span>
        </a>`;
    })
    .join("");

  return `<div class="stories-strip" aria-label="Stories em destaque">${items}</div>`;
}

const FEED_SEGMENTS = [
  { key: "for-you", href: "#/", label: "Social" },
  { key: "civic", href: "#/?feed=civic", label: "Cívico" },
];

const FEED_FILTERS = [
  { key: "following", href: "#/?feed=following", label: "Seguindo" },
  { key: "external", href: "#/?feed=external", label: "Redes externas" },
  { key: "all", href: "#/?feed=all", label: "Tudo" },
];

const currentAttr = (on) => (on ? ' aria-current="page"' : "");

function renderFeedSegments(activeFeed) {
  const links = FEED_SEGMENTS.map((s) => `<a href="${s.href}" class="sv-seg-btn"${currentAttr(activeFeed === s.key)}>${s.label}</a>`).join("");
  return `<div class="sv-seg">${links}</div>`;
}

function renderFeedFilter(activeFeed) {
  const active = FEED_FILTERS.find((f) => f.key === activeFeed);
  const links = FEED_FILTERS.map((f) => `<a href="${f.href}"${currentAttr(f === active)}>${f.label}</a>`).join("");
  const clear = active
    ? `<a href="#/" class="sv-filtro-chip" aria-label="Tirar o filtro ${active.label}">${active.label} <span aria-hidden="true">✕</span></a>`
    : "";
  return `<details class="sv-filtro"><summary>${active ? `Filtro: ${active.label}` : "Filtro"}</summary><div class="sv-filtro-menu">${links}</div></details>${clear}`;
}

/**
 * Barra de feeds no topo da Ágora (mesmas chaves que a query `?feed=`): 2 segmentos (Social e Cívico) e o menu Filtro
 * com Seguindo, Redes externas e Tudo. É navegação por links, sem JS: o segmento do feed aberto leva
 * `aria-current="page"`; com um filtro ativo nenhum segmento leva, e o chip "✕" volta ao Social.
 * @param {string} [activeFeed="for-you"] Feed selecionado.
 * @returns {string} HTML da barra `nav.sv-feedbar`.
 */
export function renderFeedTabsBar(activeFeed = "for-you") {
  return `
    <nav class="sv-feedbar" aria-label="Feeds">
      ${renderFeedSegments(activeFeed)}
      ${renderFeedFilter(activeFeed)}
    </nav>`;
}

/**
 * Barra do escudo cidadão no topo do feed.
 *
 * @returns {string}
 */
function renderCitizenShieldBarHtml() {
  return `
    <div class="vox-citizen-shield-bar" style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px; padding:6px 10px; margin-bottom:0.65rem; border-radius:var(--radius-sm); background:rgba(22,163,74,0.1); border:1px solid rgba(22,163,74,0.35); font-size:0.75rem;">
      <span>🛡️ <strong>Escudo Cidadão Vox:</strong> sem rastreadores de terceiros no app · feed por horário de assinatura (sem leilão de boost)</span>
      <a href="#/settings/linked-accounts" style="font-weight:700; color:var(--accent); text-decoration:none;">🔗 Configurar Redes →</a>
    </div>`;
}

/**
 * Aviso do período eleitoral no gerenciador de perfis externos; fora do período, nada.
 *
 * @returns {string}
 */
function renderElectoralNotice() {
  if (!isElectoralModeActive()) return "";
  return '<p class="meta bsky-electoral-note" role="note">Período eleitoral: a Vox não sugere perfis nem ranqueia conteúdo político (Res. TSE 23.755/2026).</p>';
}

/**
 * Formulário para adicionar perfil do Bluesky e importar.
 *
 * @returns {string}
 */
function renderBskyFormAndImport() {
  return `
    <form id="form-add-bsky" class="bsky-add-form" aria-label="Adicionar perfil do Bluesky">
      <div class="bsky-input-group">
        <input type="text" id="input-bsky-handle" class="bsky-input" placeholder="Digite @handle.bsky.social..." required aria-label="Handle do Bluesky" />
        <button type="submit" class="btn btn-primary btn-sm btn-submit-bsky">+ Acompanhar na Vox</button>
      </div>
    </form>
    <div class="bsky-import-section">
      <div class="bsky-import-follows-row">
        <input type="text" id="input-bsky-import-me" class="bsky-input" placeholder="Seu @handle para importar quem você segue..." aria-label="Seu perfil do Bluesky" />
        <button type="button" id="btn-import-bsky-follows" class="btn btn-outline btn-sm">📥 Puxar quem eu sigo</button>
      </div>
      ${renderElectoralNotice()}
    </div>`;
}

/**
 * Painel de gestão de perfis Bluesky seguidos via ingestão AT Protocol.
 * @param {string[]} [subscriptions=[]] Handles já inscritos.
 * @returns {string} HTML do gerenciador `.bsky-feed-manager`.
 */
export function renderExternalFeedManagerHtml(subscriptions = []) {
  const list = Array.isArray(subscriptions) ? subscriptions : [];
  const chips = list
    .map((h) => `<span class="bsky-sub-chip"><span class="bsky-sub-name">@${escapeHtml(h)}</span><button type="button" class="btn-remove-bsky-sub" data-handle="${escapeHtml(h)}" aria-label="Remover @${escapeHtml(h)}" title="Deixar de acompanhar">×</button></span>`)
    .join("");

  return `
    <div class="bsky-feed-manager" role="region" aria-label="Gerenciador de feeds externos">
      ${renderCitizenShieldBarHtml()}
      <div class="bsky-manager-head">
        <span class="bsky-badge">🌐 INGESTÃO PREDATÓRIA · AT PROTOCOL</span>
        <h3 class="bsky-manager-title">Feeds Externos sob Proteção Cívica</h3>
        <p class="bsky-manager-desc">Consuma e interaja (curta, salve, comente, cite e exploda) com perfis externos dentro da soberania da Vox.</p>
      </div>
      ${renderBskyFormAndImport()}
      <div class="bsky-subs-list">
        <span class="bsky-subs-label">Perfis integrados:</span>
        <div class="bsky-subs-chips">${chips || '<span class="meta">Nenhum perfil cadastrado.</span>'}</div>
      </div>
    </div>`;
}

const COMPOSER_TARGET = "#feed-inline-composer .inline-composer-collapsed";
const ADD_PROFILE_ACTION = { label: "Adicionar perfil", data: { "focus-target": "#input-bsky-handle" } };

/** Estado vazio de cada feed: título, texto e uma ação. */
const EMPTY_STATES = Object.freeze({
  civic: {
    title: "Nenhum post cívico ainda",
    text: "Publique uma pauta, ideia, debate ou enquete com título e argumento: ela aparece aqui para a comunidade se posicionar.",
    action: { label: "Escrever post cívico", href: "#/compose/topic" },
  },
  external: {
    title: "Nenhum post de redes externas ainda",
    text: "Os perfis que você acompanha ainda não trouxeram nada. Você pode adicionar outro ou conferir sua conexão.",
    action: ADD_PROFILE_ACTION,
  },
  externalNone: {
    title: "Nenhum perfil de outras redes",
    text: "Você ainda não acompanha nenhum perfil de outras redes. Adicione o primeiro e os posts dele aparecem aqui.",
    action: ADD_PROFILE_ACTION,
  },
  following: {
    title: "Você ainda não acompanha ninguém",
    text: "Toque em Acompanhar no perfil de uma pessoa para ver as publicações dela aqui.",
    action: { label: "Encontrar pessoas", data: { "feed-go": "#/pessoas" } },
  },
  followingQuiet: {
    title: "Nada novo por enquanto",
    text: "As pessoas que você acompanha ainda não publicaram nada por aqui.",
    action: { label: "Encontrar pessoas", data: { "feed-go": "#/pessoas" } },
  },
  default: {
    title: "Ainda é cedo por aqui",
    text: "Seja a primeira pessoa a compartilhar uma ideia, foto, áudio ou vídeo.",
    action: { label: "Criar publicação", data: { "click-target": COMPOSER_TARGET } },
  },
});

/** Falhas do feed: "sem rede" (aparelho offline) e "erro" (a busca falhou); as duas oferecem tentar de novo. `inline` é a frase da linha acima da lista. */
const FAILURE_STATES = Object.freeze({
  offline: {
    title: "Sem internet agora",
    text: "O feed mostra só o que já está neste aparelho, e ainda não há nada aqui.",
    inline: "Você está sem conexão. O feed mostra só o que já está neste aparelho.",
  },
  error: {
    title: "Não deu para carregar o feed",
    text: "Seus posts e votos continuam guardados neste aparelho.",
    inline: "Não deu para carregar o feed agora.",
  },
});
const RETRY_ACTION = { label: "Tentar de novo", data: { "feed-retry": "1" } };

/**
 * Cartão do feed sem posts: a falha (`offline` ou `error`) vem antes do vazio, porque lista vazia sem rede ou depois de
 * erro não quer dizer que ninguém publicou.
 * @param {string} activeFeed Feed ativo.
 * @param {object} [opts={}] Opções de `renderFeed`.
 * @param {"offline"|"error"|""} [opts.failure] Falha da carga do feed, se houve.
 * @param {boolean} [opts.watching] Há alguém acompanhado: em "Seguindo", o vazio não é "você não acompanha ninguém".
 * @param {string[]} [opts.externalSubs] Perfis externos: em "Redes externas", lista vazia pede para adicionar o primeiro.
 * @returns {string} HTML de `renderStateCard`.
 */
function renderFeedEmptyState(activeFeed, { failure = "", watching = false, externalSubs } = {}) {
  if (FAILURE_STATES[failure]) {
    const { title, text } = FAILURE_STATES[failure];
    return renderStateCard({ kind: failure, title, text, action: RETRY_ACTION });
  }
  let key = activeFeed;
  if (activeFeed === "following" && watching) key = "followingQuiet";
  if (activeFeed === "external" && externalSubs?.length === 0) key = "externalNone";
  return renderStateCard({ kind: "empty", ...(EMPTY_STATES[key] || EMPTY_STATES.default) });
}

/**
 * Cartões da lista, com a posição de cada um e o aro de quem tem post das últimas 24 h entre os visíveis.
 * @param {object[]} visible Posts já filtrados.
 * @returns {string} HTML dos cartões.
 */
function renderFeedItems(visible) {
  const author = (t) => t.author || t.owner;
  const recent = new Set(visible.filter((t) => isRecentPost(t)).map(author));
  return visible.map((t, i) => renderPostItem(t, { recent: recent.has(author(t)), pos: i + 1, size: visible.length })).join("");
}

/**
 * Falha da carga com posts na tela: uma linha acima da lista.
 * @param {"offline"|"error"|""} [failure] Falha, se houve.
 * @returns {string} HTML da linha, ou texto vazio sem falha.
 */
function renderFeedFailureLine(failure) {
  const failed = FAILURE_STATES[failure];
  return failed ? renderStateCard({ kind: failure, text: failed.inline, action: RETRY_ACTION }) : "";
}

/**
 * Página do feed principal: stories, abas, composer e lista de posts.
 * @param {HTMLElement} main Container da Ágora.
 * @param {object[]} [topics=[]] Posts a renderizar.
 * @param {object} [opts={}]
 * @param {string} [opts.activeFeed] Filtro ativo (`civic`, `external`, etc.).
 * @param {string} [opts.userRouteId] Conta para o composer.
 * @param {string[]} [opts.externalSubs] Handles Bluesky quando `activeFeed === "external"`.
 * @param {"offline"|"error"} [opts.failure] Falha da carga: sem posts, mostra o cartão "sem rede" ou "erro" no lugar do
 * vazio; com posts (os que já estão no aparelho), a falha vira uma linha acima da lista, sem escondê-la.
 * @param {boolean} [opts.watching] Há alguém acompanhado (muda o texto do vazio em "Seguindo").
 * @param {string} [opts.vitrineHtml] Cartão de boas-vindas para quem ainda não entrou (vem pronto de `app/home-vitrine.js`).
 * @param {string} [opts.agoraHtml] Faixa "Agora" para quem já entrou (vem pronta de `app/home-agora.js`).
 * @param {string} [opts.fraseHtml] Cartão-homenagem da Frase do dia (carregado sob demanda em `app/screens-home.js`).
 * @returns {void}
 */
export function renderFeed(main, topics = [], opts = {}) {
  const activeFeed = opts.activeFeed || "for-you";
  const userRouteId = opts.userRouteId || "";
  const isCivic = activeFeed === "civic";
  const displayName = userRouteId ? profileDirectory.getAuthorDisplaySync(userRouteId) || mock.getAuthorDisplay(userRouteId) : "";
  const tabsBar = renderFeedTabsBar(activeFeed);
  const managerHtml = activeFeed === "external" ? renderExternalFeedManagerHtml(opts.externalSubs) : "";

  let html = `
    <div class="feed-chrome">
      <h1 class="sr-only">Ágora</h1>
      ${opts.vitrineHtml || ""}
      ${opts.agoraHtml || ""}
      ${isCivic ? "" : renderStoriesStrip()}
      ${tabsBar}
      ${managerHtml}
      ${isCivic ? renderCivicFeedIntro() : `<div class="feed-composer-section">
        ${renderInlineComposer({ userRouteId, displayName })}
      </div>`}
      ${activeFeed === "for-you" ? opts.fraseHtml || "" : ""}
    </div>`;

  if (!topics.length) {
    main.innerHTML += html + renderFeedEmptyState(activeFeed, opts);
    return;
  }

  const visible = gossipRetract.filterFeedTopicsForGossipRetract(topics);
  rememberVisible(visible, userRouteId);
  main.innerHTML += `${html}${renderFeedFailureLine(opts.failure)}<div class="feed-container" role="feed" aria-label="Publicações">${renderFeedItems(visible)}</div>`;
}