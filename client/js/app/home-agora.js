/**
 * @file Prepara a faixa "Agora" da Ágora: lê, só neste aparelho (sem rede), votações abertas, mensagens não lidas e
 * novidades das comunidades, e devolve o HTML pronto. Aparece só para quem já entrou, na aba "Para você".
 *
 * Carregado por `import()` a partir de `screens-home.js`, para não crescer o grafo de boot. Qualquer falha ao ler vira
 * "sem faixa", nunca erro na tela.
 *
 * @module app/home-agora
 * @see render/home-agora.js
 */

import { buildAgoraItems, renderAgoraHtml } from "../render/home-agora.js";

/**
 * Lê os números reais do aparelho. Import tardio de cada fonte, para a faixa não pesar no boot.
 *
 * @param {string} user Rota de quem vê.
 * @returns {Promise<{openVotes: number, unreadDms: number, communityNews: number, communities: number}>} Contagens.
 */
async function readDeviceCounts(user) {
  const [votes, cacheNode, shell, unread] = await Promise.all([
    import("./screens-vote.js"),
    import("../cache-node.js"),
    import("../render/shell.js"),
    import("../community-unread.js"),
  ]);
  const [items, convs, comms] = await Promise.all([
    votes.loadVoteItems(user).catch(() => []),
    cacheNode.getDmConversations().catch(() => []),
    cacheNode.getLocalCommunities().catch(() => []),
  ]);
  const openVotes = items.filter((i) => i.state === "open" && i.isEligible && !i.userVote).length;
  let communityNews = 0;
  for (const c of comms) {
    const lastSeen = unread.getCommunityLastSeenTs(c.id);
    if (!lastSeen) continue;
    const topics = await cacheNode.getLocalPosts({ type: "topic", communityId: c.id }).catch(() => []);
    communityNews += unread.computeCommunityUnreadCount(topics, lastSeen);
  }
  return { openVotes, unreadDms: shell.sumUnreadDms(convs), communityNews, communities: comms.length };
}

/**
 * Prepara a faixa: devolve `{ html }`, ou `null` quando ela não deve aparecer.
 *
 * @param {object} [options={}] Opções.
 * @param {string} [options.activeFeed="for-you"] Aba ativa; só "for-you" mostra a faixa.
 * @param {string} [options.user=""] Rota de quem vê; sem ela, não há faixa.
 * @param {() => boolean} [options.hasEntered] Diz se a pessoa já entrou; padrão lê a entrada real.
 * @param {(user: string) => Promise<object>} [options.readCounts] Leitor das contagens; padrão lê o aparelho.
 * @returns {Promise<{html: string}|null>} Faixa pronta, ou `null`.
 */
export async function prepareHomeAgora({ activeFeed = "for-you", user = "", hasEntered = null, readCounts = readDeviceCounts } = {}) {
  if (activeFeed !== "for-you" || !user) return null;
  try {
    const entered = hasEntered || (await import("./onboarding.js")).hasFullEntry;
    if (!entered()) return null;
    const html = renderAgoraHtml(buildAgoraItems(await readCounts(user)));
    return html ? { html } : null;
  } catch {
    return null;
  }
}
