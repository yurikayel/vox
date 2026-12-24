/**
 * @file Capa da comunidade: emblema, nome, descrição, uma ação principal, a linha de ações, a ficha "Sobre" e a folha
 * "Mais". Só HTML; os botões são ligados por `app/community-controls.js` e `app/screens-community.js`.
 *
 * @module render/community-toolbar
 */
import * as communityUpdates from "../community-updates.js";
import { COMPOSER_IMAGE_ACCEPT_ATTR } from "../composer-media.js";
import { formatAbsoluteDate } from "../shared/date-format.js";
import { escapeHtml, resolvePostAuthorLabels } from "./util.js";
import { formatCountdown } from "./vote.js";
import { renderChannelBarHtml, renderChannelModeButtonHtml, showsComposeButton } from "./channel-bar.js";
import { renderCommunityAvatarHtml } from "./community-home.js";
import { renderCommunityMirrorHint } from "./community-neighbors.js";
import { formatCommunityPeople, resolveCommunityMemberCount } from "./community-shared.js";

const ICON_PATHS = {
  edit: "M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4",
  send: "M21 3 10 14M21 3l-7 18-4-7-7-4z",
  down: "M12 3v12M7 10l5 5 5-5M4 20h16",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  clock: "M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18zM12 7v5l3 2",
  close: "M6 6l12 12M18 6 6 18",
};

/** Ícone de traço da capa; o texto ao lado é que dá o nome. */
const icon = (name) => `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ICON_PATHS[name]}"/></svg>`;

/** Conta que assina: a local (`vx_…`) ou, sem ela, a que está aberta. */
const viewer = (opts) => opts.routeId || opts.walletAddress || "";

/** O endereço é o de quem é dono da comunidade? */
const isOwner = (meta, who) => Boolean(who && meta.owner) && meta.owner.toLowerCase() === who.toLowerCase();

/**
 * Linha sob o nome: pessoas conhecidas, tipo, demonstração e a situação de quem vê.
 *
 * @param {object} meta
 * @param {string} communityId
 * @param {object} opts
 * @returns {string}
 */
function coverMetaText(meta, communityId, opts) {
  const role = opts.isMod ? "Você modera" : opts.isMember ? "Você é membro" : "";
  return [
    formatCommunityPeople(resolveCommunityMemberCount(meta, communityId)),
    meta.visibility === "closed" ? "Fechada" : "Aberta",
    meta.demo ? "Demonstração" : "",
    role,
  ].filter(Boolean).join(" · ");
}

/**
 * Ação principal: entrar ou, para quem já participa e pode publicar, escrever um post.
 *
 * @param {object} meta
 * @param {string} communityId
 * @param {object} opts
 * @returns {string}
 */
function renderPrimaryAction(meta, communityId, opts) {
  if (!opts.isMember) return `<button id="btn-join-comm" type="button" class="community-vox-join-pill" data-id="${escapeHtml(communityId)}">Entrar</button>`;
  if (!showsComposeButton(meta, opts.isMod)) return "";
  return `<a class="community-vox-join-pill" href="#/compose/topic?c=${encodeURIComponent(communityId)}">${icon("edit")}Novo post</a>`;
}

/**
 * Ficha que abre sob a descrição: dono, categoria, idioma, data e a cópia de segurança.
 *
 * @param {object} meta
 * @param {object} opts
 * @returns {string}
 */
function renderAbout(meta, opts) {
  const created = meta.createdAt || meta.ts;
  const owner = meta.owner ? `<a href="#/u/${encodeURIComponent(meta.owner)}">${escapeHtml(resolvePostAuthorLabels(meta.owner).authorDisplay)}</a>` : "";
  const rows = [
    ["Dono", owner],
    ["Categoria", escapeHtml(meta.category || "")],
    ["Idioma", escapeHtml(meta.language || "Português")],
    ["Criada em", created ? escapeHtml(formatAbsoluteDate(created)) : ""],
  ].filter(([, value]) => value).map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join("");
  return `<details class="community-vox-sobre"><summary>Sobre</summary><dl>${rows}</dl>${renderCommunityMirrorHint(opts.mirrorStatus)}</details>`;
}

/**
 * Aviso de votação aberta em que a pessoa pode votar e ainda não votou.
 *
 * @param {string} communityId
 * @param {{id: string, closesAt?: number}|null|undefined} pendingVote
 * @returns {string}
 */
function renderPendingVote(communityId, pendingVote) {
  if (!pendingVote) return "";
  const when = formatCountdown(pendingVote.closesAt).replace("Encerra", "encerra") || "espera o seu voto";
  return `<div class="community-vox-voto">${icon("clock")}<p><strong>Falta você.</strong> Uma votação ${escapeHtml(when)}.</p>
      <a class="community-vox-acao" href="#/c/${encodeURIComponent(communityId)}/proposal/${encodeURIComponent(pendingVote.id)}">Votar</a></div>`;
}

/**
 * Linha que segura os posts de quem acabou de chegar, com o estado de agora.
 *
 * @param {object} meta
 * @param {string} id Id da comunidade já escapado.
 * @returns {string}
 */
function renderQuarantineItem(meta, id) {
  const on = Boolean(meta.newKeyQuarantine);
  return `<div class="community-vox-mais-item community-quarantine-control"><span>Segurar posts de quem chegou: <span class="community-quarantine-state">${on ? "ligado" : "desligado"}</span></span>
    <button type="button" class="community-vox-acao" id="btn-toggle-comm-quarantine" data-comm="${id}" data-next="${!on}" title="${on ? "Desligar" : "Ligar"} quarentena de chaves novas">${on ? "Desligar" : "Ligar"}</button></div>`;
}

/**
 * Folha "Mais": cada linha só aparece para quem pode usá-la. O dono não vê "Sair" porque o app sempre o conta como membro.
 *
 * @param {object} meta
 * @param {string} communityId
 * @param {object} opts
 * @returns {string}
 */
function renderMoreSheet(meta, communityId, opts) {
  const id = escapeHtml(communityId);
  const canManage = communityUpdates.canUpdateCommunity(meta, viewer(opts));
  const canHold = viewer(opts) ? canManage : Boolean(opts.isMod);
  const item = (attrs, label) => `<button type="button" class="community-vox-mais-item" ${attrs}>${label}</button>`;
  return `<dialog class="community-vox-mais" id="comm-mais" aria-labelledby="comm-mais-title">
      <div class="community-vox-mais-head"><h2 id="comm-mais-title">Mais ações</h2><button type="button" class="community-vox-acao" aria-label="Fechar">${icon("close")}</button></div>
      ${item(`id="btn-whatsapp-comm" data-id="${id}"`, "Mandar no WhatsApp")}
      ${canManage ? `<label class="community-vox-mais-item">Trocar a foto<input type="file" id="input-comm-photo-file" class="sr-only" accept="${COMPOSER_IMAGE_ACCEPT_ATTR}" /></label>` : ""}
      ${opts.isMod ? renderChannelModeButtonHtml(meta, communityId) : ""}
      ${canHold ? renderQuarantineItem(meta, id) : ""}
      ${opts.isMember && !isOwner(meta, viewer(opts)) ? item(`id="btn-leave-comm" data-sair`, "Sair da comunidade") : ""}
    </dialog>`;
}

/**
 * Capa da comunidade, com a folha "Mais" logo depois dela.
 * @param {object} meta Metadados da comunidade.
 * @param {string} communityId Id da comunidade.
 * @param {{isMember?: boolean, isMod?: boolean, routeId?: string, walletAddress?: string, mirrorStatus?: object|null, pendingVote?: {id: string, closesAt?: number}|null}} [opts={}] Quem vê e o que espera por ela.
 * @returns {string} HTML do `<header>` e do `<dialog>`.
 */
export function renderCommunityCover(meta, communityId, opts = {}) {
  const id = escapeHtml(communityId);
  const title = escapeHtml(meta.title || communityId);
  return `
    <header class="community-vox-header">
      ${renderCommunityAvatarHtml(meta, communityId, "community-avatar-lg")}
      <h1 class="community-vox-name">${title}</h1>
      <p class="community-vox-meta">${escapeHtml(coverMetaText(meta, communityId, opts))}</p>
      ${meta.description ? `<p class="community-vox-desc">${escapeHtml(meta.description)}</p>` : ""}
      ${renderAbout(meta, opts)}
      <div class="community-vox-toolbar" role="group" aria-label="Ações da comunidade">
        ${renderPrimaryAction(meta, communityId, opts)}
        <button id="btn-share-comm" type="button" class="community-vox-acao" data-id="${id}">${icon("send")}Enviar</button>
        <button id="btn-export-comm-genesis" type="button" class="community-vox-acao" data-id="${id}">${icon("down")}Guardar uma cópia</button>
        <button id="btn-comm-mais" type="button" class="community-vox-acao" aria-haspopup="dialog" aria-label="Mais ações">${icon("more")}Mais</button>
      </div>
      ${renderPendingVote(communityId, opts.pendingVote)}
      ${renderChannelBarHtml(meta)}
    </header>
    ${renderMoreSheet(meta, communityId, opts)}`;
}
