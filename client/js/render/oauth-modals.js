/**
 * @file Busca de pessoas, prévia de conexão e modais (pacto, zap Pix, edição de post).
 *
 * Reexporta passos de gênese OAuth de `genesis-entry.js`; modais montam HTML no `modal-host` do chamador.
 *
 * @module render/oauth-modals
 */
import { renderPactModalHtml } from "./welcome-pact.js";
export { renderGuardianWaitHtml } from "./welcome-pact.js";
import * as brcode from "../brcode.js";
import { PIX_PAYER_CHECK_NOTICE_PT } from "../pix-key.js";
import * as i18n from "../i18n-pt-br.js";
import * as postOwnership from "../post-ownership.js";
import * as localAccount from "../identity/index.js";
import { hasChosenName } from "../people-index.js";
import { escapeHtml, shortId, renderAvatarHtml, formatTimeAgo, renderInviteFriendsCard } from "./util.js";
import { renderPageHead } from "./shell.js";
import { closeModalHost } from "./modal-host.js";

export { renderOAuthEnrich, renderEmailKitCardHtml, showGenesisStep, closeOAuthEnrich } from "./genesis-entry.js";

/**
 * Selos da pessoa na busca (você, contato, oficial).
 *
 * @param {object} p
 * @param {boolean} isSelf
 * @returns {string}
 */
function resolvePersonStampsHtml(p, isSelf) {
  const stamps = [];
  if (isSelf) stamps.push(`<span class="agora-stamp agora-stamp--bronze">Você</span>`);
  else if (p.source === "contact") stamps.push(`<span class="agora-stamp agora-stamp--teal"><span class="agora-pylon agora-pylon--teal" aria-hidden="true"></span>Contato</span>`);
  else if (p.source === "mesh-card" || p.source === "mesh") stamps.push(`<span class="agora-stamp agora-stamp--consensus" title="Conectado" aria-label="Conectado">🔗🟢</span>`);
  if (p.pronouns) stamps.push(`<span class="agora-stamp" title="Pronomes">${escapeHtml(p.pronouns)}</span>`);
  return stamps.join("");
}

/**
 * Linha do Diretório de Cidadãos (tela 10 do guia de design): avatar, nome, @ e selos, mais as ações.
 * A chave `vx_…` não aparece aqui (não diz nada a quem lê); ela fica no perfil, como dado complementar.
 */
function renderPeopleResultRow(p) {
  const myId = localAccount.getCachedRouteIdSync();
  const isSelf = Boolean(myId && p.routeId === myId);
  // A própria conta ainda sem nome aparece como "Você", com o convite para escolher um, nunca como `vx_…`.
  const selfUnnamed = isSelf && !hasChosenName(p);
  const name = escapeHtml(selfUnnamed ? "Você" : p.name || p.routeId.slice(0, 14));
  const handle = p.handle ? `@${escapeHtml(p.handle)}` : "";
  const av = renderAvatarHtml(p.routeId, name, "", p.avatarUrl);
  const rid = encodeURIComponent(p.routeId);
  const selfAction = selfUnnamed
    ? `<a class="agora-btn agora-btn--solid" href="#/perfil">Escolher nome</a>`
    : `<a class="agora-btn agora-btn--secondary" href="#/u/${rid}">Meu perfil</a>`;
  const actionsHtml = isSelf
    ? selfAction
    : `
        <a class="agora-btn agora-btn--secondary" href="#/connect/${rid}">Conectar</a>
        <a class="agora-btn agora-btn--solid" href="#/dm/${rid}" aria-label="Mensagem direta e cifrada">Mensagem</a>`;
  return `
    <article class="card people-result agora-citizen">
      <div class="agora-citizen-avatar">${av}</div>
      <div class="agora-citizen-body">
        <h3 class="agora-citizen-name"><a href="#/u/${rid}">${name}</a>${handle ? `<span class="agora-citizen-handle">${handle}</span>` : ""}</h3>
        <div class="agora-citizen-stamps">${resolvePersonStampsHtml(p, isSelf)}</div>
      </div>
      <div class="agora-citizen-actions">${actionsHtml}
      </div>
    </article>`;
}

/**
 * Seção de resultados de pessoas com título.
 *
 * @param {string} title
 * @param {object[]} people
 * @returns {string}
 */
function renderPeopleSection(title, people) {
  if (!people?.length) return "";
  const rows = people.map((p) => renderPeopleResultRow(p)).join("");
  return `
    <section class="people-section agora-citizen-section">
      <h3 class="agora-section-label">${escapeHtml(title)}<span class="agora-citizen-count">${people.length}</span></h3>
      ${rows}
    </section>`;
}

/**
 * Corpo da lista do diretório: busca ativa, seções agrupadas ou lista plana.
 * @param {object|null} sections Blocos `contacts`, `mesh`, `tour` ou `all`.
 * @param {object[]} results Resultados filtrados quando há query.
 * @param {string} query Texto de busca bruto.
 * @returns {string} HTML das linhas de cidadão ou estado vazio.
 */
export function resolvePeopleSearchBody(sections, results, query) {
  const q = escapeHtml(query);
  const hasQuery = Boolean(String(query || "").trim());
  if (hasQuery) {
    return results.length === 0
      ? `<div class="empty"><p>Nenhuma pessoa encontrada para “${q}”.</p></div>`
      : results.map((p) => renderPeopleResultRow(p)).join("");
  }
  if (sections) {
    if (Array.isArray(sections.all)) {
      const total = sections.all.length;
      if (!total) return `<div class="empty"><p>Ninguém indexado ainda.</p></div>`;
      const summaryHtml = `<p class="agora-citizen-summary"><span>Este aparelho já viu <strong>${total} ${total === 1 ? "pessoa" : "pessoas"}</strong></span></p>`;
      return summaryHtml + sections.all.map((p) => renderPeopleResultRow(p)).join("");
    }
    const cLen = sections.contacts?.length || 0;
    const mLen = sections.mesh?.length || 0;
    const tLen = sections.tour?.length || 0;
    const total = cLen + mLen + tLen;
    if (!total) return `<div class="empty"><p>Ninguém indexado ainda.</p></div>`;
    return (
      renderPeopleSection("Contatos", sections.contacts) +
      renderPeopleSection(i18n.peopleSectionMesh, sections.mesh) +
      renderPeopleSection("Tour (demonstração)", sections.tour)
    );
  }
  return results.map((p) => renderPeopleResultRow(p)).join("");
}

/**
 * Linha de quem adicionou a conta atual.
 *
 * @param {object} n
 * @returns {string}
 */
function renderAddedYouRow(n) {
  const label = n.name || shortId(n.routeId);
  const av = renderAvatarHtml(n.routeId, label, "", n.avatarUrl || "");
  const rid = encodeURIComponent(n.routeId);
  const when = formatTimeAgo(n.ts);
  return `
    <article class="card people-result agora-citizen">
      <div class="agora-citizen-avatar">${av}</div>
      <div class="agora-citizen-body">
        <h3 class="agora-citizen-name"><a href="#/u/${rid}">${escapeHtml(label)}</a></h3>
        <div class="agora-citizen-stamps"><span class="agora-stamp agora-stamp--teal">Adicionou você · ${escapeHtml(when)}</span></div>
      </div>
      <div class="agora-citizen-actions">
        <button type="button" class="agora-btn agora-btn--solid btn-added-you-back" data-route="${escapeHtml(n.routeId)}" data-label="${escapeHtml(label)}">Adicionar de volta</button>
        <button type="button" class="agora-btn agora-btn--secondary btn-added-you-dismiss" data-route="${escapeHtml(n.routeId)}">Dispensar</button>
      </div>
    </article>`;
}

/**
 * Seção "Quem adicionou você" no topo do diretório de pessoas.
 *
 * @param {Array<{routeId: string, name?: string, avatarUrl?: string, ts?: number}>} [notices=[]] Avisos pendentes.
 * @returns {string} HTML da seção, ou `""` se não houver avisos.
 */
export function renderAddedYouSection(notices = []) {
  if (!notices?.length) return "";
  return `
    <section class="people-section agora-citizen-section" id="people-added-you-section">
      <h3 class="agora-section-label">Quem adicionou você<span class="agora-citizen-count">${notices.length}</span></h3>
      ${notices.map(renderAddedYouRow).join("")}
    </section>`;
}

/**
 * Seção de convite quando não há busca.
 *
 * @param {string} query
 * @param {string} routeId
 * @param {string} inviteLink
 * @returns {string}
 */
function renderPeopleInviteSection(query, routeId, inviteLink) {
  if (query.trim() || !routeId) return "";
  return renderInviteFriendsCard({
    routeId,
    inviteLink,
    buttonId: "btn-people-share-connect",
    codeId: "people-invite-connect-url",
    className: "card people-invite-card",
  });
}

/**
 * Tela completa do diretório de cidadãos (busca, convite e quem adicionou você).
 * @param {HTMLElement} main Container principal da rota `#/people`.
 * @param {object} [options={}]
 * @param {object|null} [options.sections=null] Índice agrupado quando não há busca.
 * @param {object[]} [options.results=[]] Resultados da busca.
 * @param {string} [options.query=""] Query atual (campo de busca).
 * @param {object[]} [options.addedBy=[]] Avisos «adicionou você».
 * @param {string} [options.routeId=""] Conta local para card de convite.
 * @param {string} [options.inviteLink=""] URL de conexão pronta para compartilhar.
 * @returns {void}
 */
export function renderPeopleSearch(main, { sections = null, results = [], query = "", addedBy = [], routeId = "", inviteLink = "" } = {}) {
  const q = escapeHtml(query);
  const body = resolvePeopleSearchBody(sections, results, query);
  const addedHtml = query.trim() ? "" : renderAddedYouSection(addedBy);
  const inviteHtml = renderPeopleInviteSection(query, routeId, inviteLink);
  const head = renderPageHead({
    title: "Diretório de Cidadãos",
    subtitle: "Pessoas que este aparelho já viu na rede. Cada perfil é assinado no aparelho de quem o criou, mas as contas não são verificadas.",
    wide: true,
  });

  main.innerHTML = `
    <div class="agora-wide agora-directory">
      ${head}
      <form id="form-people-search" class="card people-search-card agora-directory-search" role="search">
        <svg class="agora-directory-search-icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" aria-hidden="true"><path d="M12 10a2 2 0 0 0-2 2c0 1.02-.1 2.51-.26 4"/><path d="M14 13.12c0 2.38 0 6.38-1 8.88"/><path d="M2 12a10 10 0 0 1 18-6"/><path d="M21.8 16c.2-2 .131-5.354 0-6"/><path d="M5 19.5C5.5 18 6 15 6 12a6 6 0 0 1 .34-2"/><path d="M9 6.8a6 6 0 0 1 9 5.2v2"/></svg>
        <input type="search" id="people-search-input" class="form-control" placeholder="Buscar por nome, @arroba cívica, chave vx_ ou link de convite…" value="${q}" aria-label="Buscar pessoas" />
        <button type="submit" class="agora-btn agora-btn--solid">Buscar</button>
      </form>
      ${inviteHtml}
      <div id="people-added-you-container">${addedHtml}</div>
      <div class="people-results agora-citizen-list" id="people-results-container">${body}</div>
    </div>`;
}

/**
 * Prévia antes de adicionar alguém aos contatos (cartão + ações DM/perfil/compartilhar).
 * @param {HTMLElement} main Container da rota `#/connect/…`.
 * @param {object|null} profile Dados de exibição do par.
 * @param {string} routeId Identificador `vx_…`.
 * @param {object} [options={}]
 * @param {boolean} [options.isContact=false] Desabilita «adicionar» se já for contato.
 * @returns {void}
 */
export function renderConnectPreview(main, profile, routeId, { isContact = false } = {}) {
  const name = escapeHtml(profile?.name || routeId);
  const bio = profile?.bio ? `<p class="desc">${escapeHtml(profile.bio)}</p>` : "";
  const av = renderAvatarHtml(routeId, name, "", profile?.avatarUrl || profile?.avatar || "");
  main.innerHTML = `
    <div class="card">
      <h2 style="margin:0 0 0.5rem;">Conectar</h2>
      <div style="display:flex; gap:0.75rem; align-items:flex-start;">
        ${av}
        <div>
          <h3 style="margin:0;">${name}</h3>
          <p class="meta"><code>${escapeHtml(routeId)}</code></p>
          ${bio}
        </div>
      </div>
      <div style="display:flex; flex-wrap:wrap; gap:0.5rem; margin-top:1rem;">
        <button type="button" id="btn-connect-add" class="btn btn-primary" data-route="${escapeHtml(routeId)}" ${isContact ? "disabled" : ""}>
          ${isContact ? "✓ Já nos contatos" : "Adicionar contato"}
        </button>
        <a class="btn btn-outline" href="#/dm/${encodeURIComponent(routeId)}">Enviar mensagem</a>
        <a class="btn btn-outline" href="#/u/${encodeURIComponent(routeId)}">Ver perfil</a>
        <button type="button" id="btn-connect-share" class="btn btn-outline" data-route="${escapeHtml(routeId)}">Compartilhar link</button>
      </div>
    </div>`;
}

/**
 * Abre o modal do Pacto de Boas-Vindas no host informado.
 * @param {HTMLElement|null} container Elemento que recebe o overlay (ex. modal-host).
 * @returns {void}
 */
export function renderPactModal(container) {
  if (!container) return;
  container.innerHTML = renderPactModalHtml();
}

/**
 * Remove o HTML do pacto do host (fecha sem animação).
 * @param {HTMLElement|null} container Mesmo host usado em {@link renderPactModal}.
 * @returns {void}
 */
export function closePactModal(container) {
  if (container) container.innerHTML = "";
}

/**
 * Monta o código Pix inicial do valor; vazio se a chave é inválida.
 *
 * @param {string} pixKey
 * @param {string} authorName
 * @param {number} amount
 * @returns {string}
 */
function buildInitialPixPayload(pixKey, authorName, amount) {
  try {
    return brcode.buildPixPayload({
      key: pixKey,
      name: authorName,
      amount,
      description: "Apoio Vox",
    });
  } catch {
    return pixKey;
  }
}

/**
 * Cabeçalho do modal de Pix.
 *
 * @param {string} authorName
 * @param {string} title
 * @returns {string}
 */
function renderZapModalHeaderHtml(authorName, title) {
  const titleHtml = title
    ? `<p class="desc" style="font-size:0.82rem; margin:0 0 0.75rem; color:var(--muted);">${escapeHtml(title.slice(0, 60))}${title.length > 60 ? "…" : ""}</p>`
    : "";
  return `<div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:0.75rem;">
    <h3 id="zap-modal-title" style="margin:0; font-size:1.15rem; display:flex; align-items:center; gap:6px;">
      <span>⚡</span> Pix Zap para ${escapeHtml(authorName)}
    </h3>
    <button class="btn btn-sm btn-outline btn-close-zap" style="border:none; padding:4px 8px; font-size:1.1rem; cursor:pointer;" aria-label="Fechar">✕</button>
  </div>
  ${titleHtml}`;
}

/**
 * Botões de valores do Pix, com o inicial em destaque.
 *
 * @param {number} initialAmount
 * @returns {string}
 */
function renderZapAmountButtonsHtml(initialAmount) {
  const isCustom = ![2, 5, 10].includes(initialAmount);
  /**
   * Botão de valor do Pix.
   *
   * @param {number} val
   * @param {string} label
   * @returns {string}
   */
  const btn = (val, label) =>
    `<button class="btn btn-sm btn-zap-val ${initialAmount === val ? "btn-primary" : "btn-outline"}" data-val="${val}">${label}</button>`;
  const customBtn = `<button class="btn btn-sm btn-zap-val ${isCustom ? "btn-primary" : "btn-outline"}" data-val="custom">Outro</button>`;
  return `<label style="font-size:0.82rem; font-weight:600; display:block; margin-bottom:6px;">Escolha o valor do apoio:</label>
    <div class="zap-amount-buttons" style="display:flex; gap:6px; margin-bottom:0.75rem;">
      ${btn(2, "R$ 2")}${btn(5, "R$ 5")}${btn(10, "R$ 10")}${customBtn}
    </div>
    <div class="zap-custom-container" style="display:${isCustom ? "block" : "none"}; margin-bottom:0.75rem;">
      <input type="text" id="zap-custom-input" aria-label="Valor do Pix em reais" class="form-control" placeholder="Ex: 15 ou R$ 20,00" value="${isCustom ? initialAmount : ""}" style="font-size:0.9rem;" />
    </div>`;
}

/**
 * Modal de apoio Pix (BR Code gerado offline) para um post ou autor.
 * @param {HTMLElement|null} container Host do overlay.
 * @param {object} [options={}]
 * @param {string} [options.author=""] Rota do autor (metadado; não exposto na UI).
 * @param {string} [options.authorName="Autor"] Nome exibido no título.
 * @param {string} [options.pixKey=""] Chave Pix declarada no perfil.
 * @param {string} [options.title=""] Trecho do post citado no cabeçalho.
 * @param {number} [options.defaultAmount=5] Valor inicial em reais.
 * @returns {void}
 */
export function renderZapModal(container, { author: _author = "", authorName = "Autor", pixKey = "", title = "", defaultAmount = 5 } = {}) {
  if (!container) return;
  const initialAmount = defaultAmount || 5;
  const initialPayload = buildInitialPixPayload(pixKey, authorName, initialAmount);

  container.innerHTML = `
    <div class="modal-overlay modal-sheet" id="zap-modal-overlay" role="dialog" aria-modal="true" aria-labelledby="zap-modal-title">
      <div class="modal-dialog modal-card zap-modal-dialog">
        ${renderZapModalHeaderHtml(authorName, title)}
        ${renderZapAmountButtonsHtml(initialAmount)}
        <div class="form-group" style="margin-bottom:0.75rem;">
          <label style="font-size:0.82rem; font-weight:600; display:block; margin-bottom:4px;">Pix Copia e Cola (BR Code EMV):</label>
          <textarea id="zap-payload-area" aria-label="Pix Copia e Cola" class="form-control" rows="3" readonly style="font-family:monospace; font-size:0.75rem; resize:none; word-break:break-all; background:var(--surface-soft);">${escapeHtml(initialPayload)}</textarea>
        </div>
        <button id="btn-copy-zap-payload" class="btn btn-primary" style="width:100%; margin-bottom:0.75rem; font-weight:600;">
          ⚡ Copiar Pix Copia e Cola
        </button>
        <p class="zap-payer-check" role="note" style="font-size:0.78rem; line-height:1.4; margin:0 0 0.5rem;">🔎 ${escapeHtml(PIX_PAYER_CHECK_NOTICE_PT)}</p>
        <div class="zap-disclaimer banner-info" style="font-size:0.74rem; line-height:1.4; margin:0; padding:0.5rem 0.75rem;">
          🛡️ <strong>A Vox não é PSP:</strong> Código gerado 100% offline no seu navegador. A Vox não custodia valores nem cobra taxas. A liquidação é feita diretamente no seu banco pelo Banco Central.
        </div>
      </div>
    </div>`;
}

/**
 * Fecha o modal Zap limpando o host.
 * @param {HTMLElement|null} container Host do overlay Zap.
 * @returns {void}
 */
export function closeZapModal(container) {
  closeModalHost(container);
}

/**
 * Texto inicial do textarea de edição conforme o modo de exibição do post (título+corpo ou legenda).
 * @param {object} [post={}]
 * @param {string} [post.title=""] Título salvo.
 * @param {string} [post.body=""] Corpo salvo.
 * @returns {string} Texto único para o campo de edição.
 */
export function postEditInitialText({ title = "", body = "" } = {}) {
  const disp = postOwnership.formatPostDisplay({ title, body });
  if (disp.mode === "caption") return disp.text || "";
  if (disp.mode === "title-body" && body.trim()) return body.trim();
  return [title, body].filter(Boolean).join("\n").trim();
}

/**
 * Modal de edição local de publicação (mutação só neste aparelho).
 * @param {HTMLElement|null} container Host do overlay.
 * @param {object} [options={}]
 * @param {string} [options.id=""] ID do post editado.
 * @param {string} [options.title=""] Título atual.
 * @param {string} [options.body=""] Corpo atual.
 * @param {boolean} [options.hasImage=false] Exibe opção de remover imagem.
 * @returns {void}
 */
export function renderPostEditModal(container, { id = "", title = "", body = "", hasImage = false } = {}) {
  if (!container) return;
  const initialText = postEditInitialText({ title, body });
  const imageRow = hasImage
    ? `<label class="post-edit-remove-image">
        <input type="checkbox" id="post-edit-remove-image" /> Remover imagem anexada
      </label>`
    : "";
  container.innerHTML = `
    <div class="modal-overlay modal-sheet post-edit-overlay" id="post-edit-modal-overlay" role="dialog" aria-modal="true" aria-label="Editar publicação">
      <div class="modal-dialog modal-card modal-dialog-solid post-edit-dialog">
        <div class="post-edit-head">
          <h3 class="post-edit-title">Editar publicação</h3>
          <button type="button" class="btn btn-sm btn-outline btn-close-post-edit post-edit-close" aria-label="Fechar">✕</button>
        </div>
        <form id="form-post-edit" data-id="${escapeHtml(id)}">
          <label class="post-edit-label" for="post-edit-text">Texto da publicação</label>
          <textarea id="post-edit-text" class="form-control inline-composer-textarea post-edit-textarea" rows="6" maxlength="5000" required placeholder="O que você quer dizer?">${escapeHtml(initialText)}</textarea>
          <p class="post-edit-char meta" id="post-edit-char" aria-live="polite">${initialText.length} / 5000</p>
          <p class="post-edit-local-hint meta" title="${escapeHtml(i18n.localMutateEditDeleteTooltip)}">${escapeHtml(i18n.localMutateEditDeleteHint)}</p>
          ${imageRow}
          <div class="post-edit-actions">
            <button type="button" class="btn btn-outline btn-cancel-post-edit">Cancelar</button>
            <button type="submit" class="btn btn-primary" id="btn-post-edit-save">Salvar</button>
          </div>
        </form>
      </div>
    </div>`;
}

/**
 * Fecha o modal de edição de post.
 * @param {HTMLElement|null} container Host usado em {@link renderPostEditModal}.
 * @returns {void}
 */
export function closePostEditModal(container) {
  if (container) container.innerHTML = "";
}
