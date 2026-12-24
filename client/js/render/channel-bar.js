/** @file PM-81 — aviso e botão do canal na página da comunidade, selo do tópico retido e aviso da página do tópico. */

import { escapeHtml } from "./util.js";
import { isChannel, POSTING_MODE_MODS, POSTING_MODE_OPEN } from "../community-channel.js";

/**
 * Botão que liga ou desliga o canal, para a folha "Mais" de quem modera (o clique é tratado por `community-channel-flow`).
 * @param {object} meta Metadados da comunidade (postingMode).
 * @param {string} communityId Id da comunidade.
 * @returns {string} HTML do botão.
 */
export function renderChannelModeButtonHtml(meta, communityId) {
  const [mode, label] = isChannel(meta) ? [POSTING_MODE_OPEN, "Abrir para todos publicarem"] : [POSTING_MODE_MODS, "Transformar em canal"];
  return `<button type="button" class="community-vox-mais-item btn-channel-mode" data-comm="${escapeHtml(communityId)}" data-mode="${mode}" data-requires-entry>${label}</button>`;
}

/**
 * Aviso de canal na capa da comunidade (PM-81).
 * @param {object} meta Metadados da comunidade (postingMode).
 * @returns {string} HTML do aviso ou `""` quando a comunidade não é canal.
 */
export function renderChannelBarHtml(meta) {
  if (!isChannel(meta)) return "";
  return `<div class="banner-info community-channel-bar" role="note"><strong>📣 Canal:</strong> só a moderação publica posts; todo mundo pode comentar.</div>`;
}

/**
 * Se o botão "Novo post" deve aparecer no topo da comunidade.
 * @param {object} meta Metadados da comunidade.
 * @param {boolean} [isMod=false] Se o visitante é moderador.
 * @returns {boolean} Falso em canal para quem não modera.
 */
export function showsComposeButton(meta, isMod = false) {
  return Boolean(isMod) || !isChannel(meta);
}

/**
 * Selo "Fora do canal" em post retido por modo canal.
 * @returns {string}
 */
export function renderChannelHeldPillHtml() {
  return `<span class="badge-pill community-channel-held-pill" title="Neste canal só a moderação publica: este post só aparece para quem publicou e para a moderação">📣 Fora do canal</span>`;
}

/**
 * Card vazio quando o visitante não pode ver o tópico fora do canal.
 * @returns {string}
 */
export function renderChannelHiddenTopicShellHtml() {
  return `
    <div class="card empty community-channel-hidden" role="status">
      <h2 style="margin-top:0;">Publicação fora do canal</h2>
      <p class="desc">Esta comunidade é um canal: só a moderação publica posts. Esta publicação só aparece para quem a escreveu e para a moderação.</p>
    </div>`;
}
