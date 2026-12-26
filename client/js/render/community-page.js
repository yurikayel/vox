/** @file Página da comunidade: capa, faixa de abas, painéis e lateral.
 * @module render/community-page
 */
import { escapeHtml, getCommunityColor } from "./util.js";
import { renderCommunityCover, renderPendingVote } from "./community-toolbar.js";
import { showsComposeButton } from "./channel-bar.js";
import { resolveCommunityMemberCount, renderCommunityForkBanner, renderCommunityWelcomeRecado } from "./community-shared.js";
import { renderCommunityNeighborPanel, renderCommunitySeedChecklist } from "./community-neighbors.js";
import { renderCommunityMembersTab, renderCommunityPostsTab } from "./community-topics.js";
import { renderManualCasesHtml } from "./review-banner.js";
import { renderCommunityOrkutMembersBox } from "./community-home.js";
import { renderCommunityGovernanceTab, renderCommunityListingsTab } from "./community-governance.js";

/** Abas da página, na ordem da faixa: o valor de `?tab=` e o nome na tela. */
const COMMUNITY_TABS = [["posts", "Tópicos"], ["listings", "Feira"], ["governance", "Governança"], ["members", "Membros"]];

/** Aba conhecida; qualquer outro valor cai em Tópicos. */
const knownTab = (tab) => (COMMUNITY_TABS.some(([key]) => key === tab) ? tab : "posts");

/**
 * Faixa de abas, presa sob a barra do topo ao rolar. São links, para abrir direto e em outra janela; as setas, Home e
 * End são ligadas por `bindCommunityTabs` (`app/screens-community.js`).
 *
 * @param {string} communityId
 * @param {string} activeTab
 * @returns {string}
 */
function renderCommunityNavTabs(communityId, activeTab) {
  const tabs = COMMUNITY_TABS.map(([key, label]) => {
    const on = key === knownTab(activeTab);
    const href = `#/c/${encodeURIComponent(communityId)}${key === "posts" ? "" : `?tab=${key}`}`;
    return `<a class="community-vox-aba" role="tab" id="comm-tab-${key}" data-tab="${key}" href="${href}" aria-controls="comm-panel-${key}" aria-selected="${on}" tabindex="${on ? 0 : -1}">${label}</a>`;
  }).join("");
  return `<div class="community-vox-nav" role="tablist" aria-label="Seções da comunidade">${tabs}</div>`;
}

/** Losango da aba Governança, com o texto para leitor de tela. */
const VOTE_MARK = `<span class="community-vox-falta" aria-hidden="true"></span><span class="sr-only">, uma votação espera o seu voto</span>`;

/**
 * Acrescenta à página já desenhada o aviso "Falta você" e o losango da aba Governança. Quem já rolou continua vendo o
 * mesmo trecho: a rolagem anda o tanto que o aviso ocupou.
 * @param {HTMLElement} page Raiz `.community-vox-page`.
 * @param {string} communityId Comunidade.
 * @param {{id: string, closesAt?: number}} pendingVote Votação que espera a pessoa.
 * @returns {void}
 */
export function insertPendingVote(page, communityId, pendingVote) {
  const root = document.documentElement;
  const content = globalThis.scrollY > 0 ? page.querySelector("#community-tab-content") : null;
  const top = content?.getBoundingClientRect().top;
  if (content) root.style.overflowAnchor = "none"; // senão o navegador compensa também, e a tela anda em dobro
  page.querySelector(".community-vox-toolbar")?.insertAdjacentHTML("afterend", renderPendingVote(communityId, pendingVote));
  page.querySelector('[role="tab"][data-tab="governance"]')?.insertAdjacentHTML("beforeend", VOTE_MARK);
  if (!content) return;
  globalThis.scrollBy({ top: content.getBoundingClientRect().top - top, behavior: "instant" });
  root.style.overflowAnchor = "";
}

/**
 * Os quatro painéis das abas; só o da aba escolhida tem conteúdo e aparece.
 * @param {string} tab Aba ativa.
 * @param {object} ctx Contexto de {@link renderCommunityTabContent}.
 * @returns {string} HTML do slot `#community-tab-content`.
 */
export function renderCommunityPanels(tab, ctx) {
  const active = knownTab(tab);
  return COMMUNITY_TABS.map(([key]) => `<div role="tabpanel" id="comm-panel-${key}" aria-labelledby="comm-tab-${key}"${key === active ? ` tabindex="0">${renderCommunityTabContent(key, ctx)}` : " hidden>"}</div>`).join("");
}

/**
 * Monta a página em duas faixas: conteúdo (abas e painéis) e lateral (vizinhos, primeiros passos).
 * No celular a lateral desce para depois do conteúdo; em telas largas fica ao lado (CSS).
 * @param {{communityId: string, isMember: boolean, accent: string, top: string, main: string, aside: string}} parts Pedaços já renderizados.
 * @returns {string} HTML da `.community-vox-page`.
 */
function renderCommunityPageHtml({ communityId, isMember, accent, top, main, aside }) {
  return `
    <div class="community-vox-page agora-wide" data-community-id="${escapeHtml(communityId)}" data-member="${isMember}" style="--community-accent:${accent};">
      ${top}
      <div class="community-vox-layout">
        <div class="community-vox-main">${main}</div>
        ${aside ? `<aside class="community-vox-aside" aria-label="Rede e primeiros passos">${aside}</aside>` : ""}
      </div>
    </div>`;
}

/**
 * Página completa da comunidade (capa, abas e lateral).
 * @param {HTMLElement} main Container da rota `#/c/…`.
 * @param {string} communityId Slug.
 * @param {object[]} topics Tópicos carregados.
 * @param {object} [meta={}] Metadados da comunidade.
 * @param {object} [opts={}] Aba, quem vê, propostas, checklist e stats de vizinhos.
 * @returns {void}
 */
export function renderCommunity(main, communityId, topics, meta = {}, opts = {}) {
  const neighborHtml = renderCommunityNeighborPanel(opts.neighborStats, opts);
  const seedHtml = opts.seedChecklist ? renderCommunitySeedChecklist(communityId, opts.seedChecklist.state, opts.seedChecklist.ctx) : "";
  const panels = renderCommunityPanels(opts.activeTab, {
    communityId,
    commTitle: meta.title || communityId,
    meta,
    topics,
    listings: opts.listings,
    proposals: opts.proposals,
    recentPeople: opts.recentPeople,
    isMember: opts.isMember, isMod: opts.isMod, manualCases: opts.manualCases,
    memberCount: resolveCommunityMemberCount(meta, communityId),
  });

  main.innerHTML += renderCommunityPageHtml({
    communityId,
    isMember: Boolean(opts.isMember),
    accent: getCommunityColor(communityId),
    top: `${renderCommunityCover(meta, communityId, opts)}${renderCommunityForkBanner(meta)}`,
    main: `${renderCommunityNavTabs(communityId, opts.activeTab)}
      <div class="community-tab-content-slot" id="community-tab-content">${panels}</div>`,
    aside: `${neighborHtml}${seedHtml}`,
  });
}

const TAB_RENDERERS = {
  listings: (c) => renderCommunityListingsTab(c.communityId, c.commTitle, c.meta, c.listings),
  governance: (c) => renderCommunityGovernanceTab(c.communityId, c.commTitle, c.meta, c.proposals),
  members: (c) => renderCommunityMembersTab(c.meta, c.communityId, c.recentPeople, c.isMember),
};

/**
 * Conteúdo de uma aba da comunidade (posts, membros, classificados, governança).
 * @param {string} [tab="posts"] Aba ativa.
 * @param {object} [ctx={}] Contexto montado por {@link renderCommunity}.
 * @returns {string} HTML do slot da aba.
 */
export function renderCommunityTabContent(tab = "posts", ctx = {}) {
  const activeTab = tab || "posts";
  const renderer = Object.hasOwn(TAB_RENDERERS, activeTab) ? TAB_RENDERERS[activeTab] : null;
  if (renderer) return renderer(ctx);
  return `<div class="community-vox-posts-wrap">
    ${ctx.isMod ? renderManualCasesHtml(ctx.communityId, ctx.manualCases) : ""}
    ${renderCommunityWelcomeRecado(ctx.meta?.welcomeRecado)}
    ${renderCommunityOrkutMembersBox(ctx.meta, ctx.communityId, ctx.recentPeople, ctx.memberCount)}
    ${renderCommunityPostsTab(ctx.communityId, ctx.commTitle, ctx.topics || [], { sortMode: ctx.sortMode || "active", canCompose: showsComposeButton(ctx.meta, ctx.isMod) })}
  </div>`;
}
