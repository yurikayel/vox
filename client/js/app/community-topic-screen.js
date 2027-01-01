/**
 * @file Tela de detalhe de tópico, resolução de respostas e ações de moderação do tópico.
 * @module app/community-topic-screen
 */
import * as welcomeProfile from "../vox-welcome-profile.js";
import { sanitizeMediaUrl } from "../shared/html.js";
import * as gql from "../graphql.js";
import * as render from "../render.js";
import { renderTopic } from "../render/topic.js";
import * as mock from "../mock.js";
import * as share from "../share.js";
import * as mod from "../moderation.js";
import * as cacheNode from "../cache-node.js";
import * as peers from "../peers.js";
import { getCachedRouteIdSync } from "../identity/index.js";
import * as postOwnership from "../post-ownership.js";
import { filterChannelTopic } from "../community-channel.js";
import * as profileDirectory from "../profile-directory.js";
import { getCachedBskyPostById } from "../bsky-feed.js";
import { parseRoute } from "./route-parse.js";
import { getActiveUser, makeShellProps, shareTopicUnlessQuarantined } from "./context.js";
import { getRouteScope, route, routeLeft } from "./navigation.js";
import { resolveCommunityMetadata, dispatchCommunityModAction } from "./community-metadata.js";

const MOD_ACTION_LABELS = {
  pin: "Tópico fixado no topo!",
  unpin: "Tópico desafixado.",
  lock: "Tópico trancado para novas respostas.",
  unlock: "Tópico reaberto.",
};

/**
 * Busca o tópico e o corpo nos gateways quando não há cópia local.
 *
 * @param {string} topicId Identificador do tópico.
 * @param {string} commIdParam Comunidade vinda da URL.
 * @returns {Promise<{topic: object|null, topicData: object}>}
 */
async function fetchRemoteTopicFallback(topicId, commIdParam) {
  let topic = null;
  let topicData = { body: "" };
  try { topic = await gql.fetchTopicById(topicId); } catch {}
  try {
    topicData = await gql.fetchTransactionData(topicId, { communityId: topic?.communityId || commIdParam });
  } catch {}
  return { topic: topic || { title: "Tópico", owner: "", communityId: commIdParam }, topicData };
}

/**
 * Carrega conteúdo do tópico para exibição (oficial, cache local, demo ou remoto).
 *
 * @param {string} topicId ID do tópico.
 * @param {string} commIdParam Comunidade de fallback quando o item não traz `communityId`.
 * @param {string} user Rota do usuário atual.
 * @returns {Promise<{ topic: object, topicData: { body?: string }, isOfficial: boolean, isLocal: boolean }>} Tópico e corpo resolvidos.
 */
export async function resolveTopicContent(topicId, commIdParam, user) {
  const isOfficial = topicId === welcomeProfile.OFFICIAL_WELCOME_TOPIC_ID || topicId === "vox-official-manifesto-welcome";
  if (isOfficial) {
    const welcome = welcomeProfile.getOfficialWelcomeTopic();
    return { topic: { ...welcome, isOfficial: true, isLocalP2p: true }, topicData: { body: welcome.body }, isOfficial, isLocal: true };
  }
  const local = (await cacheNode.getLocalPost(topicId)) || getCachedBskyPostById(topicId);
  if (local) {
    return {
      topic: postOwnership.withOwnLocalFlag({ ...local, owner: local.author, isLocalP2p: true }, user),
      topicData: { body: local.body },
      isOfficial: false,
      isLocal: true,
    };
  }
  const demo = mock.MOCK_DEMO_TOPICS.find((t) => t.id === topicId);
  if (demo) {
    return { topic: { ...demo, owner: demo.author, isLocalP2p: true }, topicData: { body: demo.body }, isOfficial: false, isLocal: true };
  }
  const remote = await fetchRemoteTopicFallback(topicId, commIdParam);
  return { topic: remote.topic, topicData: remote.topicData, isOfficial: false, isLocal: false };
}

/**
 * Resolve as respostas do tópico: demonstração para o oficial, gateways para os demais.
 *
 * @param {string} topicId Identificador do tópico.
 * @param {boolean} isOfficial Tópico oficial de demonstração.
 * @returns {Promise<{replies: object[], gateway: string, demo: boolean}>}
 */
async function resolveTopicReplies(topicId, isOfficial) {
  if (isOfficial) return { replies: mock.mockReplies(topicId).items || [], gateway: "", demo: true };
  try {
    const res = await gql.fetchReplies(topicId);
    return { replies: res.items, gateway: res.gateway, demo: false };
  } catch {
    return { replies: mock.mockReplies(topicId).items || [], gateway: "", demo: true };
  }
}

/**
 * Mescla as respostas locais com as remotas, sem duplicar por identificador.
 *
 * @param {string} topicId Identificador do tópico.
 * @param {object[]} remoteReplies Respostas vindas dos gateways.
 * @returns {Promise<object[]>}
 */
async function mergeTopicReplies(topicId, remoteReplies) {
  const local = await cacheNode.getLocalPosts({ type: "reply", replyTo: topicId });
  const seen = new Set();
  const merged = [];
  for (const r of local) { seen.add(r.id); merged.push({ ...r, owner: r.author, isLocalP2p: true }); }
  for (const r of remoteReplies) {
    if (!seen.has(r.id)) { seen.add(r.id); merged.push({ ...r, isLocalP2p: false }); }
  }
  if (!merged.length && mock.MOCK_REPLIES[topicId]) {
    for (const r of mock.MOCK_REPLIES[topicId]) merged.push({ ...r, owner: r.author, isLocalP2p: true });
  }
  return { merged, hasLocal: Boolean(local.length) };
}

/**
 * Atualiza nome e foto dos autores na tela quando o perfil deles chega pela rede.
 *
 * @param {string} topicAuthor Rota do autor do tópico.
 * @param {object[]} filteredReplies Respostas exibidas.
 * @returns {Function}
 */
function bindLiveProfileSync(topicAuthor, filteredReplies) {
  const authors = new Set(filteredReplies.map((r) => r.author || r.owner).filter(Boolean));
  if (topicAuthor) authors.add(topicAuthor);
  return peers.onGossipPost((item) => {
    if (!item?.author || !authors.has(item.author)) return;
    const card = profileDirectory.getProfileCard(item.author);
    if (!card?.name && !card?.avatarUrl) return;
    document.querySelectorAll(`a.post-author[href="#/u/${encodeURIComponent(item.author)}"]`).forEach((link) => {
      if (card.name) link.textContent = card.name;
    });
    const safeAvatar = sanitizeMediaUrl(card.avatarUrl);
    document.querySelectorAll(`a.avatar-link[href="#/u/${encodeURIComponent(item.author)}"]`).forEach((alink) => {
      const img = alink.querySelector("img.avatar-img");
      if (safeAvatar && img) img.src = safeAvatar;
    });
  });
}

/**
 * Liga os botões de moderação que alternam estado (fixar, trancar).
 *
 * @param {string} finalCommId Comunidade do tópico.
 * @param {string} topicId Tópico.
 */
function bindTopicModToggleActions(finalCommId, topicId) {
  document.querySelectorAll(".btn-mod-action").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const { id: targetId, action } = btn.dataset;
      if (!targetId || !action) return;
      btn.disabled = true;
      try {
        await dispatchCommunityModAction(finalCommId, action, targetId);
        share.showToast(MOD_ACTION_LABELS[action] || "Ação de moderação aplicada.");
        route(parseRoute(location.hash.slice(1) || `/t/${topicId}`));
      } catch (err) {
        share.showToast(`Erro: ${err.message}`, "error");
        btn.disabled = false;
      }
    });
  });
}

/**
 * Liga os botões de ocultar item da moderação. Ocultar o próprio tópico redesenha a tela, para a faixa de denúncia sair.
 *
 * @param {string} finalCommId Comunidade do tópico.
 * @param {string} topicId Tópico.
 */
function bindTopicModHideActions(finalCommId, topicId) {
  document.querySelectorAll(".btn-mod-hide").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const targetId = btn.dataset.id;
      if (!confirm(`Ocultar o item ${targetId}?`)) return;
      btn.disabled = true;
      try {
        await dispatchCommunityModAction(finalCommId, "hide", targetId);
        share.showToast("Item ocultado.");
        if (targetId === topicId) route(parseRoute(location.hash.slice(1) || `/t/${topicId}`));
        else btn.closest(".reply-item, .card")?.remove();
      } catch (err) {
        share.showToast(`Erro: ${err.message}`, "error");
        btn.disabled = false;
      }
    });
  });
}

/**
 * Liga os eventos da tela de tópico: compartilhar e moderação.
 *
 * @param {string} topicId Tópico.
 * @param {object} topic Tópico exibido.
 * @param {string} finalCommId Comunidade do tópico.
 */
function bindTopicScreenEvents(topicId, topic, finalCommId) {
  const shareBtn = document.getElementById("btn-share-topic");
  shareBtn?.addEventListener("click", () => {
    const { author, body } = shareBtn.dataset;
    shareTopicUnlessQuarantined({ title: topic.title, author, body, topicId, communityId: finalCommId });
  });
  bindTopicModToggleActions(finalCommId, topicId);
  bindTopicModHideActions(finalCommId, topicId);
}

/**
 * Busca em segundo plano o corpo das respostas remotas que chegaram sem texto.
 *
 * @param {object[]} filteredReplies Respostas exibidas.
 * @param {string} finalCommId Comunidade do tópico.
 */
function hydrateMissingReplyBodies(filteredReplies, finalCommId) {
  filteredReplies.forEach(async (r) => {
    if (!r.isLocalP2p && (!r.body || String(r.body).startsWith("("))) {
      const d = await gql.fetchTransactionData(r.id, { communityId: finalCommId });
      if (d?.body) {
        const p = document.getElementById(`reply-${r.id}`)?.querySelector(".reply-body");
        if (p) p.textContent = d.body;
      }
    }
  });
}

/**
 * Aplica as ações de moderação à lista de respostas e ao tópico.
 *
 * @param {string} communityId Comunidade (vazia não filtra).
 * @param {string} user Rota de quem vê.
 * @param {object[]} replies Respostas a filtrar.
 * @param {object|null} [topic=null] Tópico a filtrar.
 * @returns {Promise<{filteredReplies: object[], filteredTopic: object|null, isUserMod: boolean}>}
 */
async function resolveTopicModeration(communityId, user, replies, topic = null) {
  if (!communityId) return { filteredReplies: replies, filteredTopic: topic, isUserMod: false };
  const meta = await resolveCommunityMetadata(communityId).catch(() => ({ owner: "" }));
  let modActions = [];
  try { modActions = await mod.fetchModActions(communityId); } catch {}
  const filteredReplies = mod.applyFilters(replies, modActions, meta.owner, meta.moderators, user);
  const filteredTopic = filterChannelTopic(mod.filterTopicForViewer(topic, modActions, meta.owner, meta.moderators, user), meta, user);
  return {
    filteredReplies,
    filteredTopic,
    isUserMod: mod.isModerator(user, meta.owner, meta.moderators),
    communityTitle: meta.title || "",
  };
}

/**
 * Junta tudo o que a tela do tópico precisa (conteúdo, respostas, mescla local e moderação). Cada passo espera a rede ou o
 * aparelho; se a pessoa já foi para outra rota quando um deles volta, para e devolve `null`: nada mais é lido nem desenhado.
 *
 * @param {string} topicId Identificador do tópico.
 * @param {string} commIdParam Comunidade vinda da URL.
 * @param {string} user Rota de quem vê.
 * @param {{ signal?: AbortSignal }|null} scope Escopo da rota capturado antes do 1º `await`.
 * @returns {Promise<object|null>} Dados da tela, ou `null` se a rota mudou.
 */
async function loadTopicScreenData(topicId, commIdParam, user, scope) {
  const { topic, topicData, isOfficial, isLocal } = await resolveTopicContent(topicId, commIdParam, user);
  if (routeLeft(scope)) return null;
  const { replies: rawReplies, gateway, demo } = await resolveTopicReplies(topicId, isOfficial);
  if (routeLeft(scope)) return null;
  const { merged: mergedReplies, hasLocal: hasLocalReplies } = await mergeTopicReplies(topicId, rawReplies);
  if (routeLeft(scope)) return null;
  const finalCommId = topic.communityId || commIdParam;
  const moderation = await resolveTopicModeration(finalCommId, user, mergedReplies, topic);
  if (routeLeft(scope)) return null;
  return { topic, topicData, isLocal, gateway, demo, hasLocalReplies, finalCommId, ...moderation };
}

/** Conta e tópico da última tela desenhada: só ela pode ser atualizada em volta do campo. */
let drawnTopic = "";

/**
 * Atualiza publicação e respostas em volta do campo aberto, sem tocar nele: texto, cursor e acento em composição ficam.
 *
 * @param {(box: HTMLElement) => void} draw Desenha a tela nova do tópico numa caixa solta.
 * @returns {boolean} `false` se não dá (campo fechado, ou tópico encerrado ou fora do ar): a tela precisa ser desenhada inteira.
 */
export function swapTopicAroundComposer(draw) {
  if (!document.querySelector(".topic-composer .post-comment-composer:not([hidden])")) return false;
  const box = document.createElement("div");
  draw(box);
  if (!box.querySelector(".topic-composer")) return false;
  for (const sel of ["article.topic-root", ".topic-replies"]) document.querySelector(sel)?.replaceWith(box.querySelector(sel));
  return true;
}

/** Casco da tela do tópico com o "carregando". */
function openTopicShell(user) {
  const main = render.renderShell(makeShellProps(user, "home", "Tópico"));
  render.renderLoading(main);
  return main;
}

/** Desenha a tela inteira do tópico, com a faixa de origem quando cabe. */
function paintTopicScreen(main, { demo, isLocal, hasLocalReplies, gateway }, draw) {
  main.innerHTML = "";
  if (demo && !isLocal && !hasLocalReplies) render.renderDemoBanner(main);
  else if (gateway) render.renderGatewayBanner(main, gateway);
  draw(main);
}

/**
 * Monta a tela de visualização e respostas de um tópico. O escopo da rota é capturado antes do 1º `await` e conferido
 * depois de cada espera: quem já foi para outra tela não tem o casco, o "carregando" nem o tópico desenhados por cima dela.
 * Com o campo de resposta aberto neste mesmo tópico, só o que está em volta dele é trocado.
 *
 * @param {string} topicId Identificador do tópico.
 * @param {string} [commIdParam=""] Identificador opcional da comunidade.
 * @returns {Promise<false|void>} `false` se o campo ficou: título, foco e rolagem ficam com quem digita.
 */
export async function showTopic(topicId, commIdParam = "") {
  const scope = getRouteScope();
  const user = await getActiveUser();
  if (routeLeft(scope)) return;
  const key = `${getCachedRouteIdSync()}|${topicId}`; // `user` pode ser a carteira, que não muda com a conta
  const writing = drawnTopic === key && Boolean(document.querySelector(".topic-composer .post-comment-composer:not([hidden])"));
  const main = writing ? null : openTopicShell(user);
  const data = await loadTopicScreenData(topicId, commIdParam, user, scope);
  if (!data) return;
  const { topic, topicData, finalCommId, filteredReplies, filteredTopic, isUserMod, communityTitle } = data;
  const currentTopic = filteredTopic || topic;
  /** Desenha o tópico numa caixa. */
  const draw = (box) => renderTopic(box, topicId, currentTopic, filteredReplies, { topicData, isMod: isUserMod, communityId: finalCommId, communityTitle });
  const kept = writing && swapTopicAroundComposer(draw);
  if (!kept) paintTopicScreen(main || openTopicShell(user), data, draw);
  drawnTopic = key;
  hydrateMissingReplyBodies(filteredReplies, finalCommId);
  bindLiveProfileSync(currentTopic.author || currentTopic.owner, filteredReplies);
  bindTopicScreenEvents(topicId, currentTopic, finalCommId);
  return kept ? false : undefined;
}
