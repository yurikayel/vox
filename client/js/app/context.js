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
import { getRouteScope, routeLeft } from "./navigation.js";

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
      title: opts.title || "",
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
 * Alterna a quarentena local de um post: avisa, desabilita o Enviar do post e, ao pôr em quarentena, tira o cartão da tela.
 *
 * @param {string} id Id do post.
 * @param {Element|null} [card] Cartão do post a remover ao pôr em quarentena.
 * @returns {boolean} `true` se o post entrou em quarentena; `false` se saiu.
 */
export function toggleQuarantineById(id, card = null) {
  const hiding = !mod.isPostQuarantined(id);
  if (hiding) mod.quarantinePost(id);
  else mod.unquarantinePost(id);
  share.showToast(hiding ? mod.QUARANTINE_HINT : "Post visível de novo neste aparelho.");
  if (hiding) card?.remove();
  setShareDisabled(id, hiding);
  return hiding;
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
  const hiding = toggleQuarantineById(id, btn.closest("article.post"));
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
 * Tira o corte e o "mais" dos textos que couberam em cinco linhas nesta largura de tela. Chamar depois de desenhar cartões.
 * @returns {void}
 */
export function dropUnusedTextClamps() {
  const fits = [...document.querySelectorAll(".post-text.is-clamped")].filter((el) => el.clientHeight > 0 && el.scrollHeight <= el.clientHeight + 1);
  for (const el of fits) {
    el.classList.remove("is-clamped");
    el.parentNode.querySelector(".post-text-more")?.remove();
  }
}

/**
 * Prepara os cartões de post já presentes no DOM: liga `.btn-share-post` ao fluxo de compartilhar e acerta o corte do texto.
 *
 * @returns {void}
 */
export function attachPostShareHandlers() {
  dropUnusedTextClamps();
  document.querySelectorAll(".btn-share-post").forEach((btn) => {
    btn.addEventListener("click", () => {
      shareTopicUnlessQuarantined({
        title: btn.dataset.title || "",
        topicId: btn.dataset.id,
        author: btn.dataset.author || "",
        body: btn.dataset.body || "",
        communityId: btn.dataset.comm || "",
      });
    });
  });
}

/** Quanto tempo a tela espera o item chegar ao aparelho antes de dizer que não o achou. */
const LINK_WAIT_MS = 30000;
/** De quanto em quanto tempo a tela em espera confere se o item chegou. */
const LINK_RETRY_MS = 5000;
/** A espera da visita atual: qual link, quando o item faltou pela primeira vez e em que rota (só conta depois que a pessoa entrou). */
let linkMiss = null;
let linkRetryTimer = null;

/**
 * Decide o que mostrar a quem abriu um link cujo item (votação, comunidade) não está no aparelho.
 * Sem conta: caminho para entrar. Com conta: espera até {@link LINK_WAIT_MS} e depois diz que não achou.
 * Cada visita começa a espera do zero: quem saiu da rota e voltou ao link não cai direto em "não achamos".
 *
 * @param {string} key Identifica o link (por exemplo a rota).
 * @param {{entered: boolean, now?: number}} state Se a pessoa já entrou, e o relógio (para teste).
 * @returns {"entry"|"waiting"|"missing"} Estado da tela.
 */
export function linkVisitorKind(key, { entered, now = Date.now() }) {
  if (!entered) return "entry";
  const scope = getRouteScope();
  if (!linkMiss || linkMiss.key !== key || linkMiss.scope !== scope) linkMiss = { key, at: now, scope };
  return now - linkMiss.at < LINK_WAIT_MS ? "waiting" : "missing";
}

/**
 * Esquece a espera de um link: a próxima falta volta a esperar do começo.
 *
 * @param {string} key Identifica o link.
 * @returns {void}
 */
export function forgetLinkMiss(key) {
  if (linkMiss?.key === key) linkMiss = null;
}

/**
 * Anota onde a pessoa está agora. A função devolvida diz se ela ainda está nessa tela: conferências que terminam
 * depois de a pessoa sair não podem desenhar nada por cima da tela nova.
 *
 * @returns {() => boolean} `true` enquanto a rota e o endereço são os mesmos de quando foi chamada.
 */
function stayGuard() {
  const scope = getRouteScope();
  const hash = globalThis.location?.hash;
  return () => !routeLeft(scope) && globalThis.location?.hash === hash;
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
 * Enquanto espera, confere de tempos em tempos se o item chegou; chegando, refaz a tela. Vale só para a rota atual:
 * a conferência é feita de novo depois do `await`, porque a pessoa pode ter saído enquanto ela rodava.
 *
 * @param {Function} repaint Redesenha o cartão (passa a "não achou" quando o tempo acaba).
 * @param {{key: string, probe: () => Promise<boolean>, onArrived: () => void, here: () => boolean}} opts Conferência do item, o que fazer quando chega e se a pessoa ainda está na tela.
 * @returns {void}
 */
function scheduleLinkRetry(repaint, { key, probe, onArrived, here }) {
  clearTimeout(linkRetryTimer);
  linkRetryTimer = setTimeout(async () => {
    if (!here()) return;
    const arrived = await probe().catch(() => false);
    if (!here()) return;
    if (arrived) {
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
  const here = stayGuard();
  if (!main.querySelector(`[data-link-visitor-kind="${escapeHtml(kind)}"]`)) { // mesmo estado já na tela: não redesenha (o leitor de tela não repete o aviso)
    const online = globalThis.navigator?.onLine !== false;
    main.innerHTML = renderLinkVisitorCard({ kind, what, backHref, backLabel, online });
    const after = (ok) => { if (here()) (ok ? onArrived() : repaint()); };
    const retry = () => { probe().then(after, () => after(false)); };
    bindLinkVisitorButtons(main, { key, retry, openEntryAt });
  }
  if (kind === "waiting") scheduleLinkRetry(repaint, { key, probe, onArrived, here });
}
