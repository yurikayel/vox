/**
 * @file Tela de composição de resposta a tópico. Assinar e guardar a resposta fica em `compose-shared.js`, que o comentário da Praça também usa.
 *
 * @module app/compose-reply
 */

import * as gql from "../graphql.js";
import * as render from "../render.js";
import { renderComposeReply } from "../render/profile-compose-topic.js";
import * as share from "../share.js";
import * as cacheNode from "../cache-node.js";
import { getActiveUser, makeShellProps } from "./context.js";
import { leaveComposeAfterPublish, persistLocalReply, resolveTopicLockState } from "./compose-shared.js";

/**
 * Acha autor e trecho da resposta pai para citar.
 *
 * @param {string} parentId Resposta pai (vazia se não há).
 * @param {string} communityId Comunidade.
 * @returns {Promise<{parentAuthor: string, parentExcerpt: string}>}
 */
async function resolveParentReplyContext(parentId, communityId) {
  if (!parentId) return { parentAuthor: "", parentExcerpt: "" };
  try {
    const parentPost = (await cacheNode.getLocalPost(parentId)) || (await gql.fetchTransactionData(parentId, { communityId }).catch(() => null));
    if (!parentPost) return { parentAuthor: "", parentExcerpt: "" };
    const parentAuthor = parentPost.authorDisplay || parentPost.author || parentPost.owner || "";
    let parentExcerpt = (parentPost.body || "").slice(0, 100);
    if (parentPost.body && parentPost.body.length > 100) parentExcerpt += "…";
    return { parentAuthor, parentExcerpt };
  } catch {
    return { parentAuthor: "", parentExcerpt: "" };
  }
}

/**
 * Liga o envio do formulário de resposta.
 *
 * @param {HTMLFormElement} form Formulário.
 * @param {string} topicId Tópico.
 * @param {string} communityId Comunidade.
 * @param {string} parentId Resposta pai (vazia se não há).
 */
function bindComposeReplySubmit(form, topicId, communityId, parentId) {
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = document.getElementById("btn-submit-reply");
    const body = document.getElementById("reply-body")?.value.trim();

    btn.disabled = true;
    btn.textContent = "Enviando…";
    try {
      await persistLocalReply(topicId, communityId, body, { parentId });
      leaveComposeAfterPublish(
        "Resposta enviada.",
        "A resposta ficou guardada",
        `#/t/${encodeURIComponent(topicId)}?c=${encodeURIComponent(communityId)}`,
      );
    } catch (err) {
      share.showToast(`Erro: ${err.message}`, "error");
      btn.disabled = false;
      btn.textContent = "Enviar Resposta";
    }
  });
}

/**
 * Mostra o aviso de tópico trancado no lugar do formulário.
 *
 * @param {HTMLElement} main Raiz da tela.
 * @param {string} topicId Tópico.
 * @param {string} communityId Comunidade.
 */
function renderLockedTopicNotice(main, topicId, communityId) {
  main.innerHTML = `
    <div class="card compose-card" style="text-align:center; padding: 2rem 1rem;">
      <h3 style="margin-top:0;">🔒 Discussão Encerrada</h3>
      <p class="meta" style="margin-bottom: 1.5rem;">Este debate foi trancado pela moderação da comunidade e não aceita novas respostas.</p>
      <a href="#/t/${encodeURIComponent(topicId)}?c=${encodeURIComponent(communityId)}" class="btn btn-primary">Voltar ao Tópico</a>
    </div>`;
}

/**
 * Compositor de resposta a tópico.
 *
 * @param {string} topicId ID do tópico alvo.
 * @param {string} communityId ID da comunidade.
 * @param {string} [parentId] ID do comentário pai, se resposta aninhada.
 * @returns {Promise<void>}
 */
export async function showComposeReply(topicId, communityId, parentId = "") {
  const user = await getActiveUser();
  const main = render.renderShell(makeShellProps(user, "home", "Responder"));

  const isLocked = await resolveTopicLockState(topicId, communityId, user);
  if (isLocked) {
    renderLockedTopicNotice(main, topicId, communityId);
    return;
  }

  const { parentAuthor, parentExcerpt } = await resolveParentReplyContext(parentId, communityId);
  renderComposeReply(main, topicId, communityId, { parentId, parentAuthor, parentExcerpt });

  const form = document.getElementById("form-compose-reply");
  if (form) bindComposeReplySubmit(form, topicId, communityId, parentId);
}
