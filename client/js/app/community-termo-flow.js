/**
 * @file Termo de convivência na tela da comunidade (civic lote 3).
 *
 * Mostra o termo, assina na entrada, oferece reassinar quando o termo muda e, para a moderação, publica o
 * texto. Atrás da flag de laboratório `vox.lab.aviso`. A lógica pura fica em `community-termo.js`.
 *
 * @module app/community-termo-flow
 * @see client/js/community-termo.js
 * @see docs/specs/aviso-assinado-v0.md
 */
import * as cacheNode from "../cache-node.js";
import * as peers from "../peers.js";
import * as localAccount from "../identity/index.js";
import * as share from "../share.js";
import * as termo from "../community-termo.js";
import { escapeHtml } from "../render/util.js";

/**
 * Lê do aparelho os posts de um tipo na comunidade; falha vira lista vazia.
 *
 * @param {string} type Tipo do post.
 * @param {string} communityId
 * @returns {Promise<object[]>}
 */
const localOf = (type, communityId) => cacheNode.getLocalPosts({ type, communityId }).catch(() => []);

/**
 * Carrega o termo de convivência mais recente da comunidade.
 *
 * @param {string} communityId
 * @param {object} meta Metadados da comunidade.
 * @returns {Promise<object|null>}
 */
async function loadTermo(communityId, meta) {
  return termo.latestTermo(await localOf(termo.TERMO_TYPE, communityId), communityId, meta);
}

/**
 * Campos do termo a acrescentar na entrada da comunidade.
 *
 * Chamado por `screens-community.js` ao montar a `membership`.
 *
 * @param {string} communityId Comunidade em que a pessoa entra.
 * @returns {Promise<{termoHash?: string}>} Objeto vazio se não houver termo ou metadados.
 */
export async function joinTermoFields(communityId) {
  const { resolveCommunityMetadata } = await import("./screens-community.js");
  const meta = await resolveCommunityMetadata(communityId).catch(() => null);
  return termo.membershipTermoFields(meta ? await loadTermo(communityId, meta) : null);
}

/**
 * Acha a entrada mais recente da pessoa na comunidade.
 *
 * @param {string} communityId
 * @param {string} routeId
 * @returns {Promise<object|null>}
 */
async function myMembership(communityId, routeId) {
  const mine = (await localOf("membership", communityId)).filter((m) => (m.author || m.owner) === routeId);
  return mine.sort((a, b) => Number(b.joinedAt || 0) - Number(a.joinedAt || 0))[0] || null;
}

const STATUS_NOTE = {
  "nao-assinou": "Ao participar, você assina este termo.",
  assinou: "Você assinou este termo ao entrar.",
  mudou: "O termo mudou desde que você entrou.",
};

/**
 * Monta o cartão do termo: texto, situação de quem vê e, para a moderação, o editor.
 *
 * O texto do termo é escapado; quebras de linha viram `<br>`.
 *
 * @param {object|null} current Termo vigente.
 * @param {string} status Resultado de `termoStatus`.
 * @param {object} [options={}]
 * @param {boolean} [options.isMember=false] Quem vê é membro (pode reassinar).
 * @param {boolean} [options.isMod=false] Quem vê é moderação (vê o editor).
 * @returns {string} HTML do cartão; `""` quando não há termo nem editor a mostrar.
 */
export function renderTermoHtml(current, status, { isMember = false, isMod = false } = {}) {
  const resign = isMember && status === "mudou"
    ? `<button type="button" class="btn btn-primary btn-sm" id="btn-termo-assinar">Assinar o termo atual</button>` : "";
  const body = current
    ? `<p class="termo-text">${escapeHtml(current.termoText).replace(/\n/g, "<br>")}</p><p class="hint">${STATUS_NOTE[status] || ""}</p>${resign}`
    : "";
  const editor = isMod ? `<form id="form-termo">
      <label for="termo-text">${current ? "Atualizar o termo" : "Escrever o termo"} (de ${termo.TERMO_MIN} a ${termo.TERMO_MAX} caracteres)</label>
      <textarea id="termo-text" class="form-control" name="termo" rows="5" maxlength="${termo.TERMO_MAX}">${escapeHtml(current?.termoText || "")}</textarea>
      <p class="hint">Quem já entrou vê que o termo mudou e pode assinar de novo.</p>
      <button type="submit" class="btn btn-outline btn-sm">Assinar e publicar o termo</button>
    </form>` : "";
  if (!body && !editor) return "";
  return `<details class="card community-termo"${status === "mudou" ? " open" : ""}><summary>📜 Termo de convivência</summary>${body}${editor}</details>`;
}

/**
 * Assina o payload, guarda no aparelho e espalha pela rede de vizinhos.
 *
 * @param {object} payload Conteúdo ainda sem assinatura.
 * @returns {Promise<object>}
 */
async function publish(payload) {
  const signed = await localAccount.signPayload(payload);
  await cacheNode.saveLocalPost(signed);
  peers.broadcastGossip(signed);
  return signed;
}

/**
 * Reassina a entrada da comunidade com o hash do termo atual.
 *
 * O registro novo substitui o antigo (mesmo id), então leva junto a data de entrada: é ela que decide quem vota nas
 * propostas já abertas. O instante da concordância fica em `termoAcceptedAt`.
 *
 * @param {string} communityId
 * @param {string} routeId
 * @param {object|null} current Termo vigente.
 */
async function resign(communityId, routeId, current) {
  const fields = await termo.membershipTermoFields(current);
  const previous = await myMembership(communityId, routeId);
  const now = Date.now();
  const joinedAt = Number(previous?.joinedAt || previous?.ts) || now;
  await publish({ id: `mem_${communityId}_${routeId}`, type: "membership", communityId, joinedAt, termoAcceptedAt: now, ...fields });
  share.showToast("Termo assinado.");
}

/**
 * Liga os botões de assinar e de publicar o termo.
 *
 * @param {HTMLElement} main Raiz da tela.
 * @param {{communityId: string, routeId: string, current: object|null}} ctx Contexto da tela.
 * @param {Function} rerender Redesenha a tela depois da ação.
 */
function bindTermo(main, ctx, rerender) {
  main.querySelector("#btn-termo-assinar")?.addEventListener("click", () =>
    resign(ctx.communityId, ctx.routeId, ctx.current).then(rerender).catch((err) => share.showToast(`Erro: ${err.message}`, "error")));
  main.querySelector("#form-termo")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const text = new FormData(e.target).get("termo");
    Promise.resolve()
      .then(() => publish(termo.buildTermo(ctx.communityId, text)))
      .then(() => { share.showToast("Termo publicado."); rerender(); })
      .catch((err) => share.showToast(err.message, "error"));
  });
}

/**
 * Monta o cartão do termo no topo da tela da comunidade e liga os botões. Só com a flag.
 *
 * @param {HTMLElement} main Contêiner da tela.
 * @param {object} ctx
 * @param {string} ctx.communityId Comunidade aberta.
 * @param {object} ctx.meta Metadados da comunidade.
 * @param {boolean} ctx.isMember Quem vê é membro.
 * @param {boolean} ctx.isMod Quem vê é moderação.
 * @returns {Promise<void>}
 */
export async function mountCommunityTermo(main, { communityId, meta, isMember, isMod }) {
  const { avisoLabOn } = await import("./aviso-flow.js");
  if (!main || !avisoLabOn()) return;
  const routeId = await localAccount.getRouteId();
  const current = await loadTermo(communityId, meta);
  const status = await termo.termoStatus(current, isMember ? await myMembership(communityId, routeId) : null);
  const html = renderTermoHtml(current, status, { isMember, isMod });
  if (!html) return;
  main.querySelector(".community-termo")?.remove();
  main.insertAdjacentHTML("afterbegin", html);
  bindTermo(main, { communityId, routeId, current }, () => mountCommunityTermo(main, { communityId, meta, isMember, isMod }));
}
