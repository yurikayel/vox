/** @file Home feed, communities list, tag feed, and Bluesky external feed orchestration. */

import * as bskyFeed from "../bsky-feed.js";
import * as gql from "../graphql.js";
import * as render from "../render.js";
import * as mock from "../mock.js";
import * as share from "../share.js";
import * as mod from "../moderation.js";
import * as cacheNode from "../cache-node.js";
import * as social from "../social.js";
import * as hashtags from "../hashtags.js";
import * as postOwnership from "../post-ownership.js";
import { attachInlineComposerHandlers } from "./inline-composer.js";
import { attachBskyManagerHandlers } from "./home-bsky-manager.js";
import { splitFeedBySphere } from "../civic-post.js";
import * as localAccount from "../identity/index.js";
import { loadCivicVotes, attachCivicVoteHandlers } from "./civic-actions.js";
import * as welcomeProfile from "../vox-welcome-profile.js";
import { getActiveUser, makeShellProps, attachPostShareHandlers, dropUnusedTextClamps } from "./context.js";
import { attachPostMoreMenuHandlers } from "./post-more-menu.js";
import { ensureOnboardingSideEffects } from "./onboarding-side-effects.js";
import { getCommunityLastSeenTs, computeCommunityUnreadCount } from "../community-unread.js";
import { resolveCommunityMetadata, checkCommunityMembership } from "./screens-community.js";
import { getRouteScope, holdRedraw, routeLeft } from "./navigation.js";

export { attachBskyManagerHandlers };

let quoteExternalBound = false;

/**
 * Insere a citação no compositor da Ágora; devolve se havia compositor.
 *
 * @param {string} quoteText Texto citado.
 * @returns {boolean}
 */
function insertQuoteIntoComposer(quoteText) {
  const textarea = document.getElementById("inline-topic-body");
  const collapsed = document.querySelector("#feed-inline-composer .inline-composer-collapsed");
  const form = document.getElementById("form-inline-topic");

  if (!textarea || !form) return false;
  if (form.classList.contains("hidden") && collapsed) collapsed.click();
  textarea.value = quoteText + (textarea.value || "");
  textarea.focus();
  textarea.selectionStart = textarea.value.length;
  textarea.selectionEnd = textarea.value.length;
  textarea.dispatchEvent(new Event("input", { bubbles: true }));
  document.getElementById("feed-inline-composer")?.scrollIntoView({ behavior: "smooth", block: "center" });
  share.showToast("Citação inserida! Escreva sua análise cívica. ✍️");
  return true;
}

/**
 * Liga compartilhar citação externa.
 *
 * @returns {void}
 */
export function attachQuoteExternalHandlers() {
  if (quoteExternalBound) return;
  quoteExternalBound = true;
  document.addEventListener("click", (e) => {
    const btn = e.target.closest?.(".btn-quote-external");
    if (!btn) return;
    const handle = btn.dataset.handle || btn.dataset.author || "@bluesky";
    const body = btn.dataset.body || "";
    const url = btn.dataset.url || "";
    const quoteText = bskyFeed.quoteExternalPostText({ authorHandle: handle, body, externalUrl: url });
    if (!insertQuoteIntoComposer(quoteText)) {
      try {
        sessionStorage.setItem("vox_quote_prefill", quoteText);
        window.location.hash = "#/compose/topic";
      } catch {}
    }
  });
}

/**
 * Monta o mapa de identificador para título das comunidades.
 *
 * @returns {Promise<Map<string, string>>}
 */
async function buildCommunityTitleMap() {
  const commMap = new Map();
  try {
    const commsRes = await gql.fetchCommunities().catch(() => mock.mockCommunities());
    for (const c of commsRes?.items || []) {
      if (c.id && c.title) commMap.set(c.id, c.title);
    }
    const localComms = await cacheNode.getLocalCommunities();
    for (const c of localComms) {
      if (c.id && c.title) commMap.set(c.id, c.title);
    }
  } catch {}
  return commMap;
}

/**
 * Soma as respostas locais ao contador de cada tópico.
 *
 * @param {object[]} topics Tópicos.
 * @param {Object<string, number>} replyCounts Respostas por tópico.
 * @returns {object[]}
 */
function applyReplyCountsToTopics(topics, replyCounts) {
  if (!replyCounts || typeof replyCounts !== "object") return topics;
  for (const t of topics) {
    const extra = replyCounts[t.id] || 0;
    if (extra > 0 || !t.repliesCount) {
      t.repliesCount = (Number(t.repliesCount) || 0) + extra;
    }
  }
  return topics;
}

/**
 * Mescla posts locais e remotos da Ágora sem duplicar.
 *
 * @param {object[]} localPosts Posts do aparelho.
 * @param {object[]} remoteItems Posts dos gateways.
 * @param {Map<string, string>} commMap Títulos das comunidades.
 * @param {string} user Rota de quem vê.
 * @returns {object[]}
 */
function mergeLocalAndRemoteTopics(localPosts, remoteItems, commMap, user) {
  const seen = new Set();
  const merged = [];
  for (const p of localPosts) {
    seen.add(p.id);
    merged.push(
      postOwnership.withOwnLocalFlag(
        { ...p, isLocalP2p: true, communityTitle: commMap.get(p.communityId) || p.communityTitle || "" },
        user,
      ),
    );
  }
  for (const p of remoteItems || []) {
    if (p.type !== "listing" && !seen.has(p.id)) {
      seen.add(p.id);
      merged.push({ ...p, isLocalP2p: false, communityTitle: commMap.get(p.communityId) || p.communityTitle || "" });
    }
  }
  return merged;
}

/**
 * Social (padrão) e Cívico dividem os posts Vox pela esfera — ver `civic-post.js`.
 * "Meu" voto/post usa o ID local (`vx_…`): `signPayload` sempre assina com ele como autor,
 * mesmo quando o usuário ativo é o endereço da carteira.
 */
async function filterTopicsBySphere(merged, activeFeed, user) {
  const votes = await loadCivicVotes();
  const me = (await localAccount.getRouteId().catch(() => "")) || user || "";
  const { social: socialPosts, civic } = splitFeedBySphere(merged, { votes, me });
  return activeFeed === "civic" ? civic : socialPosts;
}

/**
 * Filtra os tópicos conforme o feed ativo (para você, cívico, seguindo).
 *
 * @param {object[]} merged Tópicos mesclados.
 * @param {string} activeFeed Feed ativo.
 * @param {string} [user=""] Rota de quem vê.
 * @returns {Promise<object[]>}
 */
async function filterTopicsForActiveFeed(merged, activeFeed, user = "") {
  if (activeFeed === "for-you" || activeFeed === "civic") {
    return filterTopicsBySphere(merged, activeFeed, user);
  }
  if (activeFeed === "following") {
    const watchedSet = new Set(social.getWatchedProfiles());
    return merged.filter((p) => watchedSet.has(p.author || p.owner));
  }
  if (activeFeed === "external") {
    return await bskyFeed.fetchAggregatedBskyFeed().catch(() => []);
  }
  if (activeFeed === "all") {
    const bsky = await bskyFeed.fetchAggregatedBskyFeed().catch(() => []);
    return [...merged, ...bsky].sort((a, b) => (b.ts || 0) - (a.ts || 0));
  }
  return merged;
}

/**
 * Liga os botões de dispensar o tópico de boas-vindas.
 *
 * @param {Function} onDismiss Chamado depois de dispensar.
 */
function attachWelcomeTopicDismissHandlers(onDismiss) {
  document.querySelectorAll(".btn-dismiss-welcome-topic").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      try {
        localStorage.setItem("vox-welcome-post-dismissed", "1");
      } catch {}
      btn.closest(".post")?.remove();
      share.showToast("Post de boas-vindas dispensado.");
      if (typeof onDismiss === "function") onDismiss();
    });
  });
}

/**
 * Liga os botões do cartão de estado do feed: "Tentar de novo" recarrega o feed e o botão que leva a outra tela
 * (`data-feed-go`) só navega para rota interna (`#/…`).
 *
 * @param {Function} onRetry Recarrega o feed.
 */
function attachFeedStateActions(onRetry) {
  document.querySelector(".feed-chrome ~ .sv-state")?.addEventListener("click", (e) => {
    if (e.target.closest("[data-feed-retry]")) return onRetry();
    const go = e.target.closest("[data-feed-go]")?.dataset.feedGo;
    if (go?.startsWith("#/")) window.location.hash = go;
  });
}

/**
 * Falha de rede que torna a lista vazia suspeita: aparelho sem conexão. "Seguindo" sem ninguém acompanhado não depende
 * da rede (a lista é local), então ali o vazio continua sendo o vazio; vale o mesmo para "Redes externas" sem perfis.
 *
 * @param {string} activeFeed Feed ativo.
 * @returns {"offline"|""}
 */
function offlineFailure(activeFeed) {
  if (globalThis.navigator?.onLine !== false) return "";
  if (activeFeed === "following" && !social.getWatchedProfiles().length) return "";
  if (activeFeed === "external" && !bskyFeed.loadBskySubscriptions().length) return "";
  return "offline";
}

/**
 * Liga os tratadores interativos da Ágora.
 *
 * @param {string} activeFeed Feed ativo.
 */
function wireHomeInteractiveHandlers(activeFeed) {
  attachFeedStateActions(() => showHome(activeFeed));
  attachPostShareHandlers();
  attachPostMoreMenuHandlers();
  attachInlineComposerHandlers(() => showHome(activeFeed));
  attachWelcomeTopicDismissHandlers(() => showHome(activeFeed));
  attachBskyManagerHandlers(() => showHome(activeFeed));
  attachQuoteExternalHandlers();
}

/**
 * Busca nos gateways os itens remotos do feed ativo.
 *
 * @param {string} activeFeed Feed ativo.
 * @returns {Promise<{items: object[], gateway: string, failed: boolean}>} `failed`: os gateways não responderam. Em
 * "Seguindo" com alguém acompanhado a lista vem vazia (não quer dizer que ninguém publicou); nos outros feeds vem o plano
 * B (conteúdo de demonstração), que a tela avisa que não é o feed de verdade.
 */
async function fetchRemoteHomeItems(activeFeed) {
  if (activeFeed === "following") {
    const watched = social.getWatchedProfiles();
    if (watched.length === 0) return { items: [], gateway: "", failed: false };
    try {
      const res = await gql.fetchTopicsByOwners(watched);
      return { items: res.items || [], gateway: res.gateway || "", failed: false };
    } catch {
      return { items: [], gateway: "", failed: true };
    }
  }
  try {
    const res = await gql.fetchRecentTopics();
    return { items: res.items || [], gateway: res.gateway || "", failed: false };
  } catch {
    const res = await mock.mockRecentTopics();
    return { items: res.items || [], gateway: res.gateway || "", failed: true };
  }
}

/**
 * Diz se o tópico da comunidade pode aparecer (comunidade fechada exige ser membro).
 *
 * @param {string} cId Comunidade.
 * @param {string} user Rota de quem vê.
 * @param {Map<string, object|null>} commClosedCache Cache de metadados das comunidades.
 * @param {Map<string, boolean>} membershipCache Cache de participação.
 * @returns {Promise<boolean>}
 */
async function isCommunityTopicPermitted(cId, user, commClosedCache, membershipCache) {
  if (!cId || cId === "vox") return true;
  let meta = commClosedCache.get(cId);
  if (meta === undefined) {
    try {
      meta = await resolveCommunityMetadata(cId);
    } catch {
      meta = null;
    }
    commClosedCache.set(cId, meta);
  }
  if (!meta || (meta.visibility !== "closed" && meta.type !== "closed")) return true;
  if (!user) return false;
  let isMember = membershipCache.get(cId);
  if (isMember === undefined) {
    isMember = await checkCommunityMembership(cId, user, meta);
    membershipCache.set(cId, isMember);
  }
  return Boolean(isMember);
}

/**
 * Filtra tópicos de comunidades fechadas.
 *
 * @param {unknown} topics
 * @param {string} user
 * @returns {Promise<unknown>}
 */
export async function filterClosedCommunityTopics(topics, user) {
  const commClosedCache = new Map();
  const membershipCache = new Map();
  const allowed = [];

  for (const t of topics) {
    const ok = await isCommunityTopicPermitted(t.communityId, user, commClosedCache, membershipCache);
    if (ok) allowed.push(t);
  }
  return allowed;
}

/**
 * Monta a lista de tópicos da Ágora com posts locais e remotos.
 *
 * @param {object[]} remoteItems Posts dos gateways.
 * @param {Map<string, string>} commMap Títulos das comunidades.
 * @param {string} user Rota de quem vê.
 * @param {string} activeFeed Feed ativo.
 * @returns {Promise<object[]>}
 */
async function assembleHomeFeedTopics(remoteItems, commMap, user, activeFeed) {
  const localPosts = (await cacheNode.getLocalPosts({ type: "topic" })).filter((p) => p.type !== "listing");
  const replyCounts = await cacheNode.getReplyCountsMap().catch(() => ({}));
  const merged = applyReplyCountsToTopics(
    mergeLocalAndRemoteTopics(localPosts, remoteItems, commMap, user),
    replyCounts,
  );
  const privacyFiltered = await filterClosedCommunityTopics(merged, user);
  const filtered = await filterTopicsForActiveFeed(privacyFiltered, activeFeed, user);
  const isWelcomeDismissed = localStorage.getItem("vox-welcome-post-dismissed") === "1";
  const welcomeTopic = welcomeProfile.getOfficialWelcomeTopic();
  const shouldIncludeWelcome = activeFeed !== "civic" && !isWelcomeDismissed && !filtered.some((p) => p.id === welcomeTopic.id);
  const withWelcome = shouldIncludeWelcome ? [welcomeTopic, ...filtered] : filtered;
  return mod.filterFeedPosts(withWelcome);
}

/** Feeds que a home sabe montar; qualquer outro nome cai em "for-you". */
const VALID_FEEDS = ["for-you", "civic", "following", "external", "all"];

/**
 * Desenho de emergência do feed (conteúdo de demonstração com o cartão de erro) quando montar o feed de verdade falhou.
 * Não desenha se a pessoa já foi para outra rota.
 *
 * @param {HTMLElement} main Miolo da home.
 * @param {{activeFeed: string, user: string, externalSubs: string[], failure: string, routeScope: {signal?: AbortSignal}|null}} ctx Contexto da montagem.
 * @returns {Promise<object[]|null>} Tópicos desenhados, ou `null` se a rota mudou e nada foi desenhado.
 */
async function renderFallbackHome(main, { activeFeed, user, externalSubs, failure, routeScope }) {
  const fallbackItems = mock.mockRecentTopics()?.items || [];
  const topics = await assembleHomeFeedTopics(fallbackItems, new Map(), user, activeFeed);
  if (routeLeft(routeScope)) return null;
  main.innerHTML = "";
  render.renderFeed(main, topics, { activeFeed, userRouteId: user || "", externalSubs, failure });
  return topics;
}

/**
 * Prepara o cartão de boas-vindas da Praça (só para quem ainda não entrou). Carregado por `import()` para não crescer o
 * grafo de boot; se o módulo não carregar (offline sem cache), a Praça segue sem o cartão.
 *
 * @param {string} activeFeed Feed ativo.
 * @returns {Promise<{html: string, bind: () => void}|null>} Cartão pronto, ou `null`.
 */
async function loadHomeVitrine(activeFeed) {
  try {
    return await (await import("./home-vitrine.js")).prepareHomeVitrine({ activeFeed });
  } catch {
    return null;
  }
}

/**
 * Prepara a faixa "Agora" (só para quem já entrou). Carregada por `import()` como o cartão de boas-vindas; sem ela a
 * Praça segue igual.
 *
 * @param {string} activeFeed Feed ativo.
 * @param {string} user Rota de quem vê.
 * @returns {Promise<{html: string}|null>} Faixa pronta, ou `null`.
 */
async function loadHomeAgora(activeFeed, user) {
  try {
    return await (await import("./home-agora.js")).prepareHomeAgora({ activeFeed, user });
  } catch {
    return null;
  }
}

/**
 * Desenha o feed da home: faixa do gateway (se houver), cartão de boas-vindas e a lista.
 *
 * @param {HTMLElement} main Miolo da home.
 * @param {object[]} topics Tópicos a desenhar.
 * @param {object} options Gateway, cartão de boas-vindas e as opções de `renderFeed`.
 * @param {string} [options.gateway] Gateway em uso, para a faixa de aviso.
 * @param {{html: string}|null} [options.vitrine] Cartão de boas-vindas pronto, ou `null`.
 * @param {{html: string}|null} [options.agora] Faixa "Agora" pronta, ou `null`.
 * @returns {void}
 */
function paintHomeFeed(main, topics, { gateway, vitrine, agora, ...feedOpts }) {
  main.innerHTML = "";
  if (gateway) render.renderGatewayBanner(main, gateway);
  render.renderFeed(main, topics, { ...feedOpts, vitrineHtml: vitrine?.html, agoraHtml: agora?.html });
}

/** Ágora à vista: endereço e miolo. @type {{hash: string, main: HTMLElement|null}} */
let shown = { hash: "", main: null };

/**
 * Troca a tela pelo casco da Ágora com o "carregando", a menos que ela já esteja à vista com alguém digitando nela.
 *
 * @param {string} user Conta que vê.
 * @param {string} activeFeed Feed ativo.
 * @returns {HTMLElement|null} Miolo da tela, ou `null` se o redesenho ficou para depois.
 */
function openHomeShell(user, activeFeed) {
  const hash = globalThis.location?.hash;
  if (shown.hash === hash && shown.main?.isConnected && holdRedraw(() => showHome(activeFeed), "#form-inline-topic, .post-comment-composer")) return null;
  shown = { hash, main: render.renderShell({ ...makeShellProps(user, "home"), activeFeed, showFeedNav: true }) };
  render.renderLoading(shown.main);
  return shown.main;
}

/**
 * Liga os botões da Ágora desenhada. Se outro desenho já trocou a tela, não liga: repetiria os do compositor dele.
 *
 * @param {HTMLElement} main Miolo desenhado.
 * @param {{activeFeed: string, vitrine: object|null, user: string, topics: object[]}} view O que foi desenhado.
 * @returns {void}
 */
function bindHome(main, { activeFeed, vitrine, user, topics }) {
  if (main.isConnected === false) return;
  wireHomeInteractiveHandlers(activeFeed);
  vitrine?.bind();
  attachCivicVoteHandlers((id) => topics.find((t) => t.id === id), user, () => showHome(activeFeed));
}

/**
 * Monta feed principal. Cada `await` abaixo pode durar mais que a permanência na rota: se a pessoa já foi para outra
 * (o escopo da rota foi descartado), a home não desenha mais nada, nem o casco, nem o feed, nem o cartão de erro, que
 * cobririam a tela nova ou o aviso dela (como o de uma tela que falhou ao carregar, que escreve no mesmo `#app-main`).
 *
 * Redesenhar a Ágora que já está à vista espera quem digita nela. A pergunta vem depois dos dados, porque a pessoa pode ter
 * começado a digitar enquanto eles chegavam.
 *
 * @param {string} feed [optional]
 * @returns {Promise<false|void>} `false` se o redesenho ficou para depois.
 */
export async function showHome(feed = "for-you") {
  const routeScope = getRouteScope(); // antes do 1º await: depois dele já pode ser a rota seguinte
  const activeFeed = VALID_FEEDS.includes(feed) ? feed : "for-you";
  const user = await getActiveUser();
  if (user) await ensureOnboardingSideEffects(user);
  if (routeLeft(routeScope)) return;
  const main = openHomeShell(user, activeFeed);
  if (!main) return false;
  const externalSubs = bskyFeed.loadBskySubscriptions();
  let finalTopics = [];
  let failure = offlineFailure(activeFeed);
  const watching = social.getWatchedProfiles().length > 0;
  const [vitrine, agora] = await Promise.all([loadHomeVitrine(activeFeed), loadHomeAgora(activeFeed, user)]);

  try {
    const { items: remoteItems, gateway, failed } = await fetchRemoteHomeItems(activeFeed);
    // "Redes externas" vem direto do Bluesky, não dos gateways: gateway fora do ar não é falha desse feed.
    if (failed && activeFeed !== "external") failure ||= "error";
    const commMap = await buildCommunityTitleMap();
    finalTopics = await assembleHomeFeedTopics(remoteItems, commMap, user, activeFeed);
    if (routeLeft(routeScope)) return;
    paintHomeFeed(main, finalTopics, { gateway, vitrine, agora, activeFeed, userRouteId: user || "", externalSubs, failure, watching });
  } catch {
    failure ||= "error";
    finalTopics = await renderFallbackHome(main, { activeFeed, user, externalSubs, failure, routeScope });
    if (!finalTopics) return;
  }

  bindHome(main, { activeFeed, vitrine, user, topics: finalTopics });
}

/**
 * Acrescenta a cada comunidade a contagem de itens novos desde a última visita.
 *
 * @param {object[]} [communities=[]] Comunidades.
 * @returns {Promise<{enriched: object[], totalUnread: number}>}
 */
async function enrichCommunitiesWithUnread(communities = []) {
  let totalUnread = 0;
  const enriched = await Promise.all(
    communities.map(async (c) => {
      const lastSeen = getCommunityLastSeenTs(c.id);
      if (!lastSeen) return { ...c, unreadCount: 0 };
      const topics = await cacheNode.getLocalPosts({ type: "topic", communityId: c.id }).catch(() => []);
      const unreadCount = computeCommunityUnreadCount(topics, lastSeen);
      totalUnread += unreadCount;
      return { ...c, unreadCount };
    }),
  );
  return { enriched, totalUnread };
}

/**
 * Monta listagem de comunidades.
 *
 * @returns {void}
 */
export async function showCommunities() {
  const user = await getActiveUser();
  const main = render.renderShell(makeShellProps(user, "communities", "Comunidades"));
  render.renderLoading(main);

  try {
    const { items: remoteItems, gateway } = await gql.fetchCommunities().catch(async () => mock.mockCommunities());
    const localComms = await cacheNode.getLocalCommunities();
    const seen = new Set(localComms.map((c) => c.id));
    const officialVox = mock.MOCK_OFFICIAL_COMMUNITY_VOX;
    const hasVox = localComms.some((c) => c.id === "vox") || (remoteItems || []).some((c) => c.id === "vox");
    const merged = [
      ...(hasVox ? [] : [officialVox]),
      ...localComms,
      ...(remoteItems || []).filter((c) => !seen.has(c.id)).map((c) => ({ ...c, isLocalP2p: false })),
    ].sort((a, b) => (a.id === "vox" ? -1 : b.id === "vox" ? 1 : 0));
    const { enriched, totalUnread } = await enrichCommunitiesWithUnread(merged);
    main.innerHTML = "";
    if (gateway) render.renderGatewayBanner(main, gateway);
    render.renderHome(main, enriched, { totalUnread });
  } catch {
    main.innerHTML = "";
    const localComms = await cacheNode.getLocalCommunities();
    const fb = mock.mockCommunities();
    const list = [...localComms, ...fb.items].sort((a, b) => (a.id === "vox" ? -1 : b.id === "vox" ? 1 : 0));
    const { enriched, totalUnread } = await enrichCommunitiesWithUnread(list);
    render.renderHome(main, enriched, { totalUnread });
  }
}

/**
 * Monta feed por tag.
 *
 * @param {string} slug
 * @returns {void}
 */
export async function showTagFeed(slug) {
  const cleanSlug = hashtags.slugifyTag(slug) || slug;
  const user = await getActiveUser();
  const main = render.renderShell(makeShellProps(user, "home", `#${cleanSlug}`));
  render.renderLoading(main);
  try {
    const posts = mod.filterFeedPosts(
      postOwnership.mapOwnLocalFlags(await cacheNode.getPostsByTag(cleanSlug), user),
    );
    render.renderTagFeed(main, cleanSlug, posts);
    dropUnusedTextClamps();
  } catch {
    render.renderTagFeed(main, cleanSlug, []);
  }
}
