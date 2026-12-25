/**
 * @file Caixa de entrada e thread de mensagens diretas (DM v2).
 *
 * Monta HTML para lista de conversas e tela de thread; persistência e criptografia ficam fora deste módulo.
 *
 * @module render/dm
 */
import * as profileDirectory from "../profile-directory.js";
import { getWelcomeProfile, WELCOME_ROUTE_ID } from "../vox-welcome-profile.js";
import {
  DM_REACTION_EMOJIS,
  MAX_DM_TEXT_CHARS,
  extractInlineVoxCard,
  isPeerPinned,
  normalizeContextCard,
  normalizeMediaDataUrl,
  normalizeReplyMeta,
  sortAndFilterConversations,
} from "../dm-messenger.js";
import { escapeHtml, shortId, renderAvatarHtml } from "./util.js";
import { renderStateCard } from "../shared/state-card.js";
import { COMPOSER_IMAGE_ACCEPT_ATTR } from "../composer-media.js";
import { MEDIA_DENIED_MESSAGE, mediaAllowed } from "../age-gate.js";

/**
 * Nome de exibição do interlocutor.
 *
 * @param {string} peer
 * @returns {string}
 */
function resolvePeerLabel(peer) {
  if (!peer) return "";
  if (peer === WELCOME_ROUTE_ID) return getWelcomeProfile().name;
  return profileDirectory.getAuthorDisplaySync(peer) || shortId(peer);
}

/**
 * Botão de fixar conversa, ausente na conversa de boas-vindas.
 *
 * @param {string} peer
 * @param {boolean} isWelcome
 * @param {boolean} pinned
 * @returns {string}
 */
function renderInboxPinButton(peer, isWelcome, pinned) {
  if (isWelcome) return "";
  const cls = `btn-dm-pin${pinned ? " active is-pinned" : ""}`;
  const label = pinned ? "Desafixar conversa" : "Fixar conversa";
  return `<button type="button" class="${cls}" data-peer="${escapeHtml(peer)}" title="${label}" aria-label="${label}">📌</button>`;
}

/**
 * Classes CSS da linha da caixa de entrada.
 *
 * @param {object} options
 * @returns {string}
 */
function buildInboxRowClass({ unread, pinned, active }) {
  const parts = ["dm-inbox-row"];
  if (unread > 0) parts.push("is-unread");
  if (pinned) parts.push("is-pinned");
  if (active) parts.push("is-active");
  return parts.join(" ");
}

/**
 * Linha da caixa de entrada para uma conversa.
 *
 * @param {object} c
 * @param {string} [activePeer=""]
 * @returns {string}
 */
function renderDmInboxItem(c, activePeer = "") {
  const peer = c.peerAddress || "";
  const label = resolvePeerLabel(peer);
  const timeStr = c.lastTs ? new Date(c.lastTs).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
  const isWelcome = peer === WELCOME_ROUTE_ID;
  const pinned = !isWelcome && isPeerPinned(peer);
  const unread = Number(c.unreadCount) || 0;
  const welcomeBadge = isWelcome ? `<span class="badge-pill" style="font-size:0.65rem;">Boas-vindas</span> ` : "";
  const pinBadge = pinned ? `<span class="badge-pill dm-pin-pill" title="Fixada">📌</span> ` : "";
  const unreadBadge = unread > 0 ? `<span class="dm-unread-badge" aria-label="${unread} não lidas">${unread}</span>` : "";
  const rowCls = buildInboxRowClass({ unread, pinned, active: Boolean(activePeer) && activePeer === peer });

  return `
    <div class="${rowCls}">
      <a class="dm-inbox-item" href="#/dm/${encodeURIComponent(peer)}">
        <div class="dm-inbox-avatar">${renderAvatarHtml(peer, label)}</div>
        <div class="dm-inbox-body">
          <div class="dm-inbox-header">
            <span class="dm-inbox-peer">${welcomeBadge}${pinBadge}${escapeHtml(label)}</span>
            <span class="dm-inbox-meta-right">${unreadBadge}<span class="meta" style="font-size:0.75rem;">${timeStr}</span></span>
          </div>
          <p class="dm-inbox-preview">${escapeHtml(c.lastText || c.lastMessage?.text || "")}</p>
        </div>
      </a>
      ${renderInboxPinButton(peer, isWelcome, pinned)}
    </div>`;
}

/**
 * Atalhos de contatos para iniciar uma conversa.
 *
 * @param {object[]} [contactList=[]]
 * @returns {string}
 */
function renderContactQuickHtml(contactList = []) {
  if (!contactList.length) return "";
  const chips = contactList
    .slice(0, 12)
    .map((c) => {
      const label = c.label || resolvePeerLabel(c.routeId);
      return `<a class="btn btn-sm btn-outline" href="#/dm/${encodeURIComponent(c.routeId)}">${escapeHtml(label)}</a>`;
    })
    .join("");
  return `<div class="dm-contact-quick">
    <span class="section-title">Contatos salvos</span>
    <div class="dm-contact-chips">${chips}</div>
  </div>`;
}

/**
 * Seção avançada para iniciar conversa por endereço.
 *
 * @param {object[]} [contactList=[]]
 * @returns {string}
 */
function renderDmAdvancedSection(contactList = []) {
  const datalistOptions = contactList
    .map((c) => `<option value="${escapeHtml(c.routeId)}">${escapeHtml(c.label || resolvePeerLabel(c.routeId))}</option>`)
    .join("");
  return `
    <details class="dm-advanced">
      <summary class="dm-advanced-summary">Opções avançadas</summary>
      <div class="dm-advanced-body">
        <p class="desc dm-advanced-blurb"><strong>Copiar meu link</strong> — manda para alguém te achar nas mensagens.</p>
        <p class="desc dm-advanced-blurb"><strong>Colar código ou link</strong> — use se a pessoa te enviou um convite da Vox.</p>
        <form id="form-new-dm" class="dm-advanced-form">
          <label for="dm-peer-input" class="field-label">Convite ou contato</label>
          <input type="text" id="dm-peer-input" class="form-control" aria-label="Convite ou contato" list="dm-contact-suggestions" placeholder="Cole o convite ou busque um contato" autocomplete="off" />
          <datalist id="dm-contact-suggestions">${datalistOptions}</datalist>
          <button type="submit" class="btn btn-primary">Abrir conversa</button>
        </form>
        <p class="meta dm-advanced-privacy">Suas mensagens ficam só neste navegador. Sem servidor lendo o texto.</p>
      </div>
    </details>`;
}

/**
 * Cartão de abertura da página de mensagens.
 *
 * @param {object[]} [contactList=[]]
 * @returns {string}
 */
function renderDmHeroCard(contactList = []) {
  return `
    <header class="agora-page-head dm-hero-simple">
      <div class="agora-page-head-text">
        <h1 class="agora-page-title dm-hero-title">Mensagens</h1>
        <p class="agora-page-sub dm-hero-lead">Conversas privadas, guardadas só neste aparelho.</p>
      </div>
      <div class="agora-page-actions dm-hero-actions">
        <a href="#/people" class="agora-btn agora-btn--primary dm-hero-primary">Nova conversa</a>
        <button type="button" id="btn-copy-my-dm-link" class="agora-btn agora-btn--ghost">Copiar meu link</button>
      </div>
    </header>
    ${renderContactQuickHtml(contactList)}`;
}

/**
 * Caixa sem conversas, ou busca sem resultado.
 * @param {string} searchQuery Busca em uso; vazia quando a caixa é que está vazia.
 * @returns {string} HTML do cartão de estado.
 */
function renderDmEmpty(searchQuery) {
  if (searchQuery) return renderStateCard({ kind: "empty", title: "Nenhuma conversa encontrada", text: `Nada combina com “${searchQuery}”. Tente outro nome.` });
  return renderStateCard({
    kind: "empty",
    title: "Nenhuma conversa ainda",
    text: "Escolha uma pessoa para começar, ou mande seu link para alguém falar com você.",
    action: { label: "Nova conversa", href: "#/people" },
  });
}

/**
 * Renderiza a lista de conversas (inbox completa ou compacta na coluna DM).
 * @param {HTMLElement} main Container `#app-main` onde o HTML é injetado.
 * @param {object[]} [conversations=[]] Conversas do cache local, já ordenadas pelo chamador ou por {@link sortAndFilterConversations}.
 * @param {string} [_myAddress=""] Endereço da conta ativa (reservado para badges futuros).
 * @param {object} [options={}] Opções de layout e filtro.
 * @param {object[]} [options.contactList=[]] Contatos salvos para atalhos e datalist.
 * @param {string} [options.searchQuery=""] Filtro de busca aplicado ao inbox.
 * @param {boolean} [options.compact=false] Se verdadeiro, só o painel lateral de conversas.
 * @param {string} [options.activePeer=""] Par selecionado no layout dividido (destaque visual).
 * @returns {void}
 */
export function renderDmList(main, conversations = [], _myAddress = "", { contactList = [], searchQuery = "", compact = false, activePeer = "" } = {}) {
  const sorted = sortAndFilterConversations(conversations, { query: searchQuery, welcomeId: WELCOME_ROUTE_ID, resolveLabel: resolvePeerLabel });
  const listHtml = !sorted.length ? renderDmEmpty(searchQuery) : `<div class="dm-inbox-list" id="dm-inbox-list">${sorted.map((c) => renderDmInboxItem(c, activePeer)).join("")}</div>`;

  if (compact) {
    main.innerHTML = `
      <div class="agora-dm-list-head">
        <p class="agora-title-monument">Conversas</p>
        <a href="#/dm" class="agora-link-btn">Todas</a>
      </div>
      <input type="search" id="dm-search-input" class="form-control dm-search-input" value="${escapeHtml(searchQuery)}" placeholder="Buscar conversa…" aria-label="Buscar conversa" />
      ${listHtml}`;
    return;
  }

  main.innerHTML = `
    ${renderDmHeroCard(contactList)}
    <div class="actions-bar dm-recent-bar">
      <span class="agora-label">Conversas recentes</span>
      <div class="dm-recent-controls">
        <input type="search" id="dm-search-input" class="form-control dm-search-input" value="${escapeHtml(searchQuery)}" placeholder="Buscar conversa…" aria-label="Buscar conversa" />
        <button type="button" id="btn-pull-inbox" class="btn btn-sm btn-outline">Atualizar</button>
      </div>
    </div>
    ${listHtml}
    ${renderDmAdvancedSection(contactList)}`;
}

/**
 * Citação da mensagem respondida dentro do balão.
 *
 * @param {object|undefined} replyTo
 * @returns {string}
 */
function renderBubbleReplyQuote(replyTo) {
  if (!replyTo?.id || !replyTo?.snippet) return "";
  const who = replyTo.author ? resolvePeerLabel(replyTo.author) : "Mensagem";
  return `
    <blockquote class="dm-quote-block" data-reply-id="${escapeHtml(replyTo.id)}">
      <strong class="dm-quote-author">${escapeHtml(who)}</strong>
      <span class="dm-quote-snippet">${escapeHtml(replyTo.snippet)}</span>
    </blockquote>`;
}

/**
 * Cartão de contexto (oferta, Pix ou tópico) anexado ao balão.
 *
 * @param {object|null} card
 * @returns {string}
 */
function renderBubbleContextCard(card) {
  if (!card) return "";
  const badge = card.type === "listing" ? "🛒 Oferta da Feira" : card.type === "pix" ? "⚡ Pix" : "💬 Tópico";
  const priceHtml = card.price ? `<span class="dm-context-price">${escapeHtml(card.price)}</span>` : "";
  const linkHtml = card.url ? `<a class="dm-context-link" href="${escapeHtml(card.url)}">Abrir →</a>` : "";
  const pixBtn = card.pixKey
    ? `<button type="button" class="btn btn-sm btn-outline btn-dm-copy-pix" data-pix="${escapeHtml(card.pixKey)}" data-title="${escapeHtml(card.title)}">⚡ Copiar Pix</button>`
    : "";
  return `
    <div class="dm-context-card" data-card-type="${escapeHtml(card.type)}">
      <div class="dm-context-head"><span class="dm-context-kicker">${badge}</span>${priceHtml}</div>
      <div class="dm-context-title">${escapeHtml(card.title)}</div>
      <div class="dm-context-actions">${linkHtml}${pixBtn}</div>
    </div>`;
}

/**
 * Reações do balão, destacando as da própria conta.
 *
 * @param {object} m
 * @param {string} myAddress
 * @returns {string}
 */
function renderBubbleReactions(m, myAddress) {
  const reactions = m.reactions && typeof m.reactions === "object" ? m.reactions : {};
  const activePills = Object.entries(reactions)
    .filter(([, list]) => Array.isArray(list) && list.length > 0)
    .map(([emoji, list]) => {
      const mine = myAddress && list.includes(myAddress);
      return `<button type="button" class="dm-reaction-pill${mine ? " active" : ""}" aria-pressed="${mine ? "true" : "false"}" data-msg-id="${escapeHtml(m.id)}" data-emoji="${escapeHtml(emoji)}" aria-label="Reação ${escapeHtml(emoji)} (${list.length})">${escapeHtml(emoji)} <span>${list.length}</span></button>`;
    })
    .join("");
  const quickBtns = DM_REACTION_EMOJIS.map(
    (em) => `<button type="button" class="btn-dm-react-pick" data-msg-id="${escapeHtml(m.id)}" data-emoji="${escapeHtml(em)}" title="Reagir com ${escapeHtml(em)}" aria-label="Reagir com ${escapeHtml(em)}">${escapeHtml(em)}</button>`
  ).join("");
  const snippet = String(m.text || "").slice(0, 80);
  return `
    <div class="dm-bubble-bar">
      <div class="dm-reaction-pills">${activePills}</div>
      <div class="dm-bubble-tools">
        <div class="dm-react-picker" role="group" aria-label="Reações rápidas">${quickBtns}</div>
        <button type="button" class="btn-dm-reply-msg" data-msg-id="${escapeHtml(m.id)}" data-msg-author="${escapeHtml(m.from || "")}" data-msg-snippet="${escapeHtml(snippet)}" title="Responder esta mensagem" aria-label="Responder mensagem">↩ Responder</button>
      </div>
    </div>`;
}

/**
 * Rótulo do estado de entrega da mensagem.
 *
 * @param {string} status
 * @returns {string}
 */
function formatBubbleStatusLabel(status) {
  if (status === "read") return "✓✓ Lido";
  if (status === "delivered") return "✓✓ Direta";
  if (status === "queued-relay") return "✓ Caixa postal";
  if (status === "pending-retry") return "⏳ Aguardando";
  if (status === "failed") return "⚠ Não entregue";
  return "✓";
}

/**
 * Balões da conversa, ou o estado vazio.
 *
 * @param {object[]} messages
 * @param {string} myAddress
 * @returns {string}
 */
function renderDmMessageBubbles(messages, myAddress) {
  if (!messages.length) {
    return `<div class="empty" style="text-align:center; padding:1.5rem 0;"><p>Início da conversa. As mensagens ficam só neste navegador.</p></div>`;
  }
  return messages
    .map((m) => {
      const cls = m.from === myAddress || m.status === "sent" || m.status === "read" ? "sent" : "received";
      const timeStr = m.ts ? new Date(m.ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
      const statusLabel = formatBubbleStatusLabel(m.status);
      // A linha pode ter vindo de backup ou de versão antiga: cartão, foto e citação passam de novo pelo crivo do fio.
      const card = normalizeContextCard(m.contextCard) || extractInlineVoxCard(m.text);
      const media = normalizeMediaDataUrl(m.mediaDataUrl);
      const mediaHtml = media ? `<div class="dm-bubble-media"><img class="dm-bubble-img" src="${escapeHtml(media)}" alt="Foto cifrada E2E" loading="lazy" /></div>` : "";
      return `
        <div class="dm-bubble ${cls}" data-msg-id="${escapeHtml(m.id)}">
          ${renderBubbleReplyQuote(normalizeReplyMeta(m.replyTo))}
          ${renderBubbleContextCard(card)}
          ${mediaHtml}
          <div class="dm-bubble-text">${escapeHtml(m.text)}</div>
          <div class="dm-bubble-meta">${timeStr} · ${statusLabel}${m.unverified ? " · ⚠ não verificada" : ""}</div>
          ${renderBubbleReactions(m, myAddress)}
        </div>`;
    })
    .join("");
}

/**
 * Introdução da conversa de boas-vindas.
 *
 * @returns {string}
 */
function renderWelcomeThreadIntro() {
  const profileHref = `#/u/${encodeURIComponent(WELCOME_ROUTE_ID)}`;
  return `
    <div class="dm-welcome-intro card" role="complementary" aria-label="Boas-vindas Vox">
      <p class="desc" style="margin:0 0 0.5rem; font-size:0.88rem;">Conta oficial 📣 — dicas rápidas sem encher o feed.</p>
      <p style="margin:0; font-size:0.88rem;">
        <a href="#/people">Encontrar pessoas</a><span class="meta"> · </span>
        <a href="#/voxpedia">Voxpedia</a><span class="meta"> · </span>
        <a href="${profileHref}">Ver perfil</a>
      </p>
    </div>`;
}

/**
 * Faixa do cartão de contexto pendente de envio.
 *
 * @param {object|null} card
 * @returns {string}
 */
function renderContextDraftBanner(card) {
  if (!card) return "";
  const price = card.price ? ` · <strong>${escapeHtml(card.price)}</strong>` : "";
  return `
    <div class="dm-draft-banner dm-context-draft-bar" id="dm-context-draft-bar" role="status">
      <div class="dm-draft-info">
        <span class="dm-draft-kicker">🛒 Anexado à próxima mensagem:</span>
        <span class="dm-draft-text">${escapeHtml(card.title)}${price}</span>
      </div>
      <button type="button" class="btn-dm-draft-close" id="btn-clear-dm-context" aria-label="Remover cartão anexado">×</button>
    </div>`;
}

/**
 * Aviso quando o interlocutor ainda não publicou chave de DM.
 *
 * @param {boolean} hasDmPub
 * @returns {string}
 */
function renderThreadKeyWarning(hasDmPub) {
  if (hasDmPub) return "";
  return `<details class="dm-advanced dm-thread-advanced">
    <summary class="dm-advanced-summary">Inserir código da conversa manualmente</summary>
    <div class="dm-advanced-body">
      <p class="desc">Falta a chave desta pessoa. Cole o código que ela te passou:</p>
      <div class="dm-advanced-form">
        <input type="text" id="input-manual-dmpub" aria-label="Código da conversa que a pessoa te passou" class="form-control" placeholder="Cole aqui o código da conversa" />
        <button type="button" id="btn-save-manual-dmpub" class="btn btn-sm btn-primary">Salvar</button>
      </div>
    </div>
  </details>`;
}

/**
 * Compositor da conversa, com o cartão de contexto pendente.
 *
 * @param {boolean} hasDmPub
 * @param {object|null} pendingContextCard
 * @returns {string}
 */
function renderThreadComposerHtml(hasDmPub, pendingContextCard) {
  return `
    <div class="dm-composer-stack">
      ${renderContextDraftBanner(pendingContextCard)}
      <div class="dm-draft-banner dm-reply-draft-bar" id="dm-reply-draft-bar" hidden>
        <div class="dm-draft-info"><span class="dm-draft-kicker">↩ Respondendo:</span><span class="dm-draft-text" id="dm-reply-draft-text"></span></div>
        <button type="button" class="btn-dm-draft-close" id="btn-cancel-dm-reply" aria-label="Cancelar resposta">×</button>
      </div>
      <div class="dm-draft-banner dm-media-draft-bar" id="dm-media-draft-bar" hidden>
        <div class="dm-draft-info"><span class="dm-draft-kicker">📷 Anexo E2E:</span><span class="dm-draft-text" id="dm-media-draft-text">Foto pronta</span></div>
        <button type="button" class="btn-dm-draft-close" id="btn-cancel-dm-media" aria-label="Remover foto">×</button>
      </div>
      <form id="form-send-dm" class="dm-form-sticky">
        ${mediaAllowed() ? `<label for="dm-media-input" class="btn btn-outline btn-sm dm-attach-btn" title="Anexar foto ou comprovante (cifrado E2E)" aria-label="Anexar foto">📷</label>
        <input type="file" id="dm-media-input" class="sr-only" aria-label="Anexar foto" accept="${COMPOSER_IMAGE_ACCEPT_ATTR}" />` : `<p class="dm-media-note" role="note">${escapeHtml(MEDIA_DENIED_MESSAGE)}</p>`}
        <input type="text" id="dm-message-input" class="form-control" aria-label="Mensagem" placeholder="Escreva aqui…" autocomplete="off" maxlength="${MAX_DM_TEXT_CHARS}" />
        <button type="submit" id="btn-send-dm" class="btn btn-primary" ${!hasDmPub ? "disabled" : ""}>Enviar</button>
      </form>
    </div>`;
}

/**
 * Renderiza a thread de mensagens com um par (bolhas, composer e avisos de chave E2E).
 * @param {HTMLElement} main Container `#app-main`.
 * @param {string} peerAddress Rota `vx_…` do destinatário ou par.
 * @param {object[]} [messages=[]] Mensagens já carregadas para exibição.
 * @param {string} [myAddress=""] Conta local (alinha bolhas enviadas vs recebidas).
 * @param {object} [opts={}] Estado de rede e anexos pendentes.
 * @param {boolean} [opts.isRtcOnline=false] Se o par está alcançável na malha agora.
 * @param {boolean} [opts.hasDmPub=false] Se existe chave pública DM para cifrar anexos.
 * @param {object|null} [opts.pendingContextCard=null] Cartão de contexto citado pendente no composer.
 * @returns {void}
 */
export function renderDmThread(main, peerAddress, messages = [], myAddress = "", opts = {}) {
  const { isRtcOnline = false, hasDmPub = false, pendingContextCard = null } = opts;
  const peerLabel = resolvePeerLabel(peerAddress);
  const welcomeIntro = peerAddress === WELCOME_ROUTE_ID ? renderWelcomeThreadIntro() : "";
  const statusBadge = isRtcOnline
    ? `<span class="badge-pill" style="background:var(--success-soft); color:var(--success);">Online agora</span>`
    : `<span class="badge-pill">Entrega quando conectar</span>`;

  if (typeof main?.closest === "function") {
    main.closest(".app-layout")?.classList.add("in-dm-thread");
  }
  main.innerHTML = `
    <a class="back-link" href="#/dm">← Voltar às conversas</a>
    ${welcomeIntro}
    ${renderThreadKeyWarning(hasDmPub)}
    <div class="dm-thread-container">
      <div class="dm-thread-header">
        <div><strong style="font-size:0.95rem;"><a href="#/u/${encodeURIComponent(peerAddress)}">${escapeHtml(peerLabel)}</a></strong></div>
        <div>${statusBadge}</div>
      </div>
      <div class="dm-thread-list" id="dm-thread-container" role="log" aria-label="Mensagens da conversa">${renderDmMessageBubbles(messages, myAddress)}</div>
      ${renderThreadComposerHtml(hasDmPub, pendingContextCard)}
    </div>`;
}
