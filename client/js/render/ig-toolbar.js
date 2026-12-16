/**
 * @file Atalho legado da barra do cartão de imagem: a barra é uma só (`renderPostToolbar`, em `feed-post-toolbar.js`).
 * O cartão de imagem ainda o chama; sai com o esqueleto único do cartão e com a lista de pré-cache no corte de release.
 *
 * @module render/ig-toolbar
 */

import { renderPostToolbar } from "./feed-post-toolbar.js";

/**
 * Barra de ações do cartão de imagem (sem o ⋯, que mora no cabeçalho da mídia).
 *
 * @param {object} t Post (id, contagens, corpo).
 * @param {string} authorDisplay Nome exibido do autor.
 * @returns {string} HTML da barra única.
 */
export function renderIgToolbar(t, authorDisplay) {
  return renderPostToolbar(t, t.author || t.owner || "", authorDisplay, "", { withMore: false, photo: true });
}
