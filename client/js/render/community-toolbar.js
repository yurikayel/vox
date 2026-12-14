/** @file Barra de ações do topo da comunidade (extraída de render/community.js). */

import { escapeHtml } from "./util.js";

/**
 * Barra de ações do topo da comunidade (entrar, compartilhar, gênesis, novo post).
 * @param {string} communityId ID da comunidade.
 * @param {string} commTitle Título para compartilhar.
 * @param {boolean} isMember Se o visitante já é membro.
 * @param {boolean} [canCompose=true] Falso esconde "Novo post" (canal PM-81).
 * @returns {string}
 */
export function renderCommunityHeaderToolbar(communityId, commTitle, isMember, canCompose = true) {
  return `
    <div class="community-vox-toolbar" role="toolbar" aria-label="Ações da comunidade">
      <button id="btn-join-comm" type="button" class="community-vox-join-pill${isMember ? " is-member" : ""}" data-id="${escapeHtml(communityId)}" aria-pressed="${isMember ? "true" : "false"}">
        ${isMember ? "✓ Membro" : "Entrar"}
      </button>
      <button id="btn-share-comm" type="button" class="btn btn-sm btn-outline community-vox-btn-share" data-id="${escapeHtml(communityId)}" data-title="${escapeHtml(commTitle)}">Compartilhar</button>
      <button id="btn-whatsapp-comm" type="button" class="btn btn-sm btn-outline community-vox-btn-share btn-whatsapp" data-id="${escapeHtml(communityId)}" data-title="${escapeHtml(commTitle)}">Mandar no WhatsApp</button>
      <button id="btn-export-comm-genesis" type="button" class="btn btn-sm btn-outline community-vox-btn-export" data-id="${escapeHtml(communityId)}" title="Baixar uma cópia desta comunidade para guardar ou usar sem internet">💾 Baixar cópia</button>
      ${canCompose ? `<a class="btn btn-sm btn-primary community-vox-btn-compose" href="#/compose/topic?c=${encodeURIComponent(communityId)}">Novo post</a>` : ""}
    </div>`;
}
