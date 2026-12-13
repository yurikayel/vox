/**
 * @file Faixa "Agora" da Ágora para quem já entrou: uma lista curta do que pede atenção (votações abertas em que ainda
 * não votou, mensagens não lidas, novidades nas comunidades) e, para quem não está em nenhuma comunidade, um convite
 * para entrar em uma. Só monta HTML a partir de números; quem lê o aparelho é `app/home-agora.js`.
 *
 * Sem nada para dizer, não desenha nada (nunca mostra "0 pendências"). Texto estático, sem rede.
 *
 * @module render/home-agora
 * @see app/home-agora.js
 */

/**
 * Id da faixa no DOM.
 * @type {string}
 */
export const HOME_AGORA_ID = "home-agora";

/**
 * Máximo de itens na faixa, para ela nunca virar lista longa na primeira tela.
 * @type {number}
 */
export const HOME_AGORA_MAX_ITEMS = 3;

/**
 * Escolhe a palavra no singular ou no plural.
 *
 * @param {number} n Quantidade.
 * @param {string} um Texto com 1.
 * @param {string} varios Texto com 2 ou mais, com `{n}` no lugar do número.
 * @returns {string} Frase pronta.
 */
function plural(n, um, varios) {
  return n === 1 ? um : varios.replace("{n}", String(n));
}

/**
 * Transforma os números do aparelho nos itens da faixa, do mais urgente (votar) ao convite.
 *
 * @param {object} [counts={}] Números lidos do aparelho.
 * @param {number} [counts.openVotes=0] Votações abertas em que a pessoa pode votar e ainda não votou.
 * @param {number} [counts.unreadDms=0] Mensagens recebidas e não lidas.
 * @param {number} [counts.communityNews=0] Novidades nas comunidades desde a última visita.
 * @param {number} [counts.communities=0] Comunidades que o aparelho conhece.
 * @returns {{key: string, text: string, href: string}[]} Itens, no máximo {@link HOME_AGORA_MAX_ITEMS}.
 */
export function buildAgoraItems({ openVotes = 0, unreadDms = 0, communityNews = 0, communities = 0 } = {}) {
  const items = [];
  if (openVotes > 0) items.push({ key: "vote", href: "#/vote", text: plural(openVotes, "1 votação aberta esperando seu voto", "{n} votações abertas esperando seu voto") });
  if (unreadDms > 0) items.push({ key: "dm", href: "#/dm", text: plural(unreadDms, "1 mensagem nova", "{n} mensagens novas") });
  if (communityNews > 0) items.push({ key: "news", href: "#/communities", text: plural(communityNews, "1 novidade nas suas comunidades", "{n} novidades nas suas comunidades") });
  if (communities === 0) items.push({ key: "join", href: "#/communities", text: "Você ainda não está em nenhuma comunidade. Veja as que existem." });
  return items.slice(0, HOME_AGORA_MAX_ITEMS);
}

/**
 * HTML da faixa; vazio quando não há item.
 *
 * @param {{key: string, text: string, href: string}[]} items Itens de {@link buildAgoraItems}.
 * @returns {string} Marcação da faixa, ou string vazia.
 */
export function renderAgoraHtml(items) {
  if (!Array.isArray(items) || !items.length) return "";
  const rows = items.map((i) => `<li><a class="home-agora__item" href="${i.href}" data-agora="${i.key}">${i.text}</a></li>`).join("");
  return `<nav class="home-agora" id="${HOME_AGORA_ID}" aria-label="O que pede sua atenção agora"><h2 class="home-agora__titulo">Agora</h2><ul class="home-agora__lista">${rows}</ul></nav>`;
}
