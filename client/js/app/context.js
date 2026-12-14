/**
 * @file Helpers compartilhados do shell das telas: identidade ativa, props do layout e ações de post.
 */

import * as wallet from "../wallet.js";
import * as peers from "../peers.js";
import * as localAccount from "../identity/index.js";
import * as share from "../share.js";
import * as mod from "../moderation.js";
import { explodeDispatch } from "./lazy-module.js";
import { hasPassedCantinaGate } from "./cantina-gate.js";
import { renderStateCard } from "../shared/state-card.js";
import { escapeHtml } from "../shared/html.js";

/**
 * Identidade ativa no aparelho: carteira conectada ou rota da conta local.
 *
 * @returns {Promise<string>} Endereço ou rota; string vazia se indisponível.
 */
export async function getActiveUser() {
  try {
    const w = await wallet.getAddress();
    if (w) return w;
  } catch {}
  return await localAccount.getRouteId();
}

/**
 * Nome de exibição da conta local (vazio se não há), para telas que o anunciam a outros pares.
 *
 * @returns {string} Nome de exibição.
 */
export function getLocalDisplayName() {
  return localAccount.getDisplayName();
}

/**
 * Monta as props padrão passadas a {@link render.renderShell}.
 *
 * @param {string} user Identidade ativa.
 * @param {string} activeTab Id da aba destacada no shell.
 * @param {string} [title=""] Título da tela.
 * @param {string} [subtitle=""] Subtítulo.
 * @param {object|null} [breadcrumb=null] Trilha de navegação opcional.
 * @returns {object} Props do shell (métricas, RTC, configurações de peer).
 */
export function makeShellProps(user, activeTab, title = "", subtitle = "", breadcrumb = null) {
  const settings = peers.getPeerSettings();
  const metrics = peers.getPeerMetrics();
  const rtcStatus = peers.getRtcStatus();
  return {
    title,
    subtitle,
    breadcrumb,
    walletAddress: user,
    activeTab,
    metrics,
    rtcStatus,
    settings,
  };
}

/**
 * Abre o sheet de compartilhar externo quando o post não está em quarentena local.
 *
 * @param {object} [opts={}] Metadados do post (`topicId`, título, autor, corpo, comunidade).
 * @returns {boolean} `false` quando o post está em quarentena (toast já mostrado).
 */
export function shareTopicUnlessQuarantined(opts = {}) {
  if (!mod.canEchoPost(opts.topicId)) {
    share.showToast(mod.QUARANTINE_HINT);
    return false;
  }
  explodeDispatch.load().then((m) => {
    m.openExplodeSheet({
      id: opts.topicId,
      title: opts.title || "Post na Vox",
      author: opts.author || "",
      body: opts.body || "",
      communityId: opts.communityId || "",
    });
  });
  return true;
}

/**
 * Rótulo do botão de quarentena conforme o estado.
 *
 * @param {boolean} on Quarentena ligada.
 * @returns {string}
 */
function quarantineButtonLabel(on) {
  return on ? "Tirar da quarentena local" : mod.QUARANTINE_ACTION_LABEL;
}

/**
 * Liga ou desliga os botões de compartilhar do post.
 *
 * @param {string} postId Post.
 * @param {boolean} on Desabilitar.
 */
function setShareDisabled(postId, on) {
  document.querySelectorAll(".btn-share-post").forEach((el) => {
    if (el.dataset.id !== postId) return;
    el.disabled = on;
    el.setAttribute("aria-disabled", on ? "true" : "false");
  });
}

/**
 * Sincroniza aparência e rótulo do botão de quarentena com o estado.
 *
 * @param {HTMLElement} btn Botão de quarentena.
 * @param {boolean} on Quarentena ligada.
 */
function syncQuarantineButton(btn, on) {
  const label = quarantineButtonLabel(on);
  btn.classList.toggle("is-quarantined", on);
  btn.setAttribute("aria-pressed", on ? "true" : "false");
  btn.setAttribute("aria-label", label);
  const span = btn.querySelector(".toolbar-overflow-label");
  if (span) span.textContent = label;
}

/**
 * Alterna quarentena local do post ao clicar no botão da barra de ferramentas.
 *
 * @param {HTMLElement} btn Botão `.btn-quarantine-post` com `data-id`.
 * @returns {void}
 */
export function onQuarantinePostClick(btn) {
  const id = btn?.dataset?.id;
  if (!id) return;
  const hiding = !mod.isPostQuarantined(id);
  if (hiding) mod.quarantinePost(id);
  else mod.unquarantinePost(id);
  share.showToast(hiding ? mod.QUARANTINE_HINT : "Post visível de novo neste aparelho.");
  if (hiding) btn.closest("article.post")?.remove();
  setShareDisabled(id, hiding);
  syncQuarantineButton(btn, hiding);
}

let quarantineWired = false;

/**
 * Liga delegação de clique para quarentena de posts (uma vez por sessão).
 *
 * @returns {void}
 */
export function attachQuarantineHandlers() {
  if (quarantineWired) return;
  quarantineWired = true;
  document.addEventListener("click", (e) => {
    const btn = e.target.closest(".btn-quarantine-post");
    if (!btn) return;
    e.preventDefault();
    onQuarantinePostClick(btn);
  });
}

/**
 * Liga botões `.btn-share-post` já presentes no DOM ao fluxo de compartilhar externo.
 *
 * @returns {void}
 */
export function attachPostShareHandlers() {
  document.querySelectorAll(".btn-share-post").forEach((btn) => {
    btn.addEventListener("click", () => {
      shareTopicUnlessQuarantined({
        title: btn.dataset.title || "Post na Vox",
        topicId: btn.dataset.id,
        author: btn.dataset.author || "",
        body: btn.dataset.body || "",
      });
    });
  });
}

/** Quanto tempo a tela espera o item chegar ao aparelho antes de dizer que não o achou. */
const LINK_WAIT_MS = 30000;
/** De quanto em quanto tempo a tela em espera confere se o item chegou. */
const LINK_RETRY_MS = 5000;
/** Primeira vez, por link, em que o item faltou (só conta depois que a pessoa entrou). */
const linkFirstMiss = new Map();
let linkRetryTimer = null;

/**
 * Decide o que mostrar a quem abriu um link cujo item (votação, comunidade) não está no aparelho.
 * Sem conta: caminho para entrar. Com conta: espera até {@link LINK_WAIT_MS} e depois diz que não achou.
 *
 * @param {string} key Identifica o link (por exemplo a rota).
 * @param {{entered: boolean, now?: number}} state Se a pessoa já entrou, e o relógio (para teste).
 * @returns {"entry"|"waiting"|"missing"} Estado da tela.
 */
export function linkVisitorKind(key, { entered, now = Date.now() }) {
  if (!entered) return "entry";
  if (!linkFirstMiss.has(key)) linkFirstMiss.set(key, now);
  return now - linkFirstMiss.get(key) < LINK_WAIT_MS ? "waiting" : "missing";
}

/**
 * Esquece a espera de um link: a próxima falta volta a esperar do começo.
 *
 * @param {string} key Identifica o link.
 * @returns {void}
 */
export function forgetLinkMiss(key) {
  linkFirstMiss.delete(key);
}

/**
 * Desenha o cartão de quem abriu um link que ainda não tem item. Textos em português simples; os links são só rotas internas.
 *
 * @param {{kind: "entry"|"waiting"|"missing", what: string, backHref: string, backLabel: string, online?: boolean}} spec Estado, o que falta ("votação"), a volta.
 * @returns {string} HTML do cartão dentro de um marcador do estado.
 */
export function renderLinkVisitorCard({ kind, what, backHref, backLabel, online = true }) {
  const voltar = { label: backLabel, href: backHref };
  let card;
  if (kind === "entry") {
    card = renderStateCard({
      kind: "empty",
      text: `Para abrir esta ${what}, entre na Vox. Se ainda não tem conta, crie uma: leva um minuto.`,
      action: { label: "Criar minha conta", data: { "link-visitor": "entry" } },
      secondaryAction: { label: "Já tenho conta", data: { "link-visitor": "have" } },
      link: { label: "Ver a Praça", href: "#/" },
    });
  } else if (kind === "waiting") {
    const text = online
      ? `Estamos buscando esta ${what}. Ela ainda não chegou neste aparelho. Esta tela tenta de novo sozinha.`
      : `Sem internet agora. Quando a conexão voltar, esta tela busca esta ${what} sozinha.`;
    card = renderStateCard({ kind: "loading", text, rows: 2 })
      + `<a class="sv-state-link" href="${escapeHtml(voltar.href)}">${escapeHtml(voltar.label)}</a>`;
  } else {
    card = renderStateCard({
      kind: "empty",
      text: `Não achamos esta ${what}. O link pode estar errado, ou ela foi apagada. Se alguém acabou de mandar, espere um pouco e tente de novo.`,
      action: { label: "Tentar de novo", data: { "link-visitor": "retry" } },
      link: voltar,
    });
  }
  return `<div class="sv-link-visitor" data-link-visitor-kind="${escapeHtml(kind)}">${card}</div>`;
}

/**
 * Abre a entrada da Vox pela porta pedida (import tardio: `onboarding.js` já está no boot).
 *
 * @param {"entry"|"have"} step Criar conta ou já tenho conta.
 * @returns {Promise<boolean>} `false` se a entrada não abriu nessa porta.
 */
async function openEntryDoor(step) {
  return (await import("./onboarding.js")).openEntryAt(step);
}

/**
 * Liga os botões do cartão de link sem item.
 *
 * @param {HTMLElement} main Raiz onde o cartão foi desenhado.
 * @param {{key: string, retry: () => void, openEntryAt: (step: string) => Promise<boolean>}} deps Chave do link, refazer a tela e abrir a entrada.
 * @returns {void}
 */
function bindLinkVisitorButtons(main, { key, retry, openEntryAt }) {
  const actions = {
    entry: () => void openEntryAt("entry"),
    have: async () => { if (!(await openEntryAt("have"))) globalThis.location.hash = "#/sync"; },
    retry: () => { forgetLinkMiss(key); retry(); },
  };
  main.querySelectorAll("[data-link-visitor]").forEach((btn) => {
    btn.addEventListener("click", () => void actions[btn.dataset.linkVisitor]?.());
  });
}

/**
 * Enquanto espera, confere de tempos em tempos se o item chegou; chegando, refaz a tela. Vale só para a rota atual.
 *
 * @param {Function} repaint Redesenha o cartão (passa a "não achou" quando o tempo acaba).
 * @param {{key: string, probe: () => Promise<boolean>, onArrived: () => void}} opts Conferência do item e o que fazer quando chega.
 * @returns {void}
 */
function scheduleLinkRetry(repaint, { key, probe, onArrived }) {
  clearTimeout(linkRetryTimer);
  const hash = globalThis.location?.hash;
  linkRetryTimer = setTimeout(async () => {
    if (globalThis.location?.hash !== hash) return;
    if (await probe().catch(() => false)) {
      forgetLinkMiss(key);
      onArrived();
    } else repaint();
  }, LINK_RETRY_MS);
}

/**
 * Mostra, no miolo da tela, o que fazer num link cujo item não está no aparelho: entrar, esperar ou voltar.
 *
 * @param {HTMLElement} main Miolo da tela.
 * @param {{what: string, key: string, backHref: string, backLabel: string, probe: () => Promise<boolean>, onArrived: () => void, openEntryAt?: (step: string) => Promise<boolean>}} opts
 * O que falta ("votação"), a chave do link, a volta, como conferir se o item chegou e o que fazer então.
 * @returns {void}
 */
export function showLinkVisitorState(main, opts) {
  const { what, key, backHref, backLabel, probe, onArrived, openEntryAt = openEntryDoor } = opts;
  const kind = linkVisitorKind(key, { entered: hasPassedCantinaGate() });
  const repaint = () => showLinkVisitorState(main, opts);
  if (!main.querySelector(`[data-link-visitor-kind="${escapeHtml(kind)}"]`)) { // mesmo estado já na tela: não redesenha (o leitor de tela não repete o aviso)
    const online = globalThis.navigator?.onLine !== false;
    main.innerHTML = renderLinkVisitorCard({ kind, what, backHref, backLabel, online });
    const retry = () => { probe().then((ok) => (ok ? onArrived() : repaint())).catch(repaint); };
    bindLinkVisitorButtons(main, { key, retry, openEntryAt });
  }
  if (kind === "waiting") scheduleLinkRetry(repaint, { key, probe, onArrived });
}
