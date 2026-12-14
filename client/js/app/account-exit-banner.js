/**
 * @file ADR-032 §3.5 — faixa "esta conta só existe neste navegador" para quem tem conta e ainda não tem
 * saída soberana. Não bloqueia nada. "Agora não" a esconde por 7 dias ou 10 posts; a cada troca de tela
 * ela confere de novo e some quando a saída existe. Quem só está lendo não vê: ainda não há chave.
 * @module app/account-exit-banner
 */
import { escapeHtml } from "../shared/html.js";
import * as accountExit from "../identity/index.js";
import * as localAccount from "../identity/index.js";

/** Id da faixa, para não montar duas vezes. */
export const EXIT_BANNER_ID = "accountExitBanner";
/** Para onde "Salvar cópia de segurança" leva. */
export const EXIT_ROUTE = "#/frase";
/** Telas que já criam uma saída: nelas a faixa só repetiria a tela. */
const EXIT_SCREENS = [EXIT_ROUTE, "#/backup", "#/guardioes", "#/guardiao", "#/voltar"];

/**
 * HTML da faixa. O aviso sobre o Google só aparece para quem entrou com Google.
 * @param {{ google?: boolean }} [opts] `google`: a conta veio de um login com Google.
 * @returns {string}
 */
export function renderAccountExitBannerHtml({ google = false } = {}) {
  const tail = google ? ", e entrar com Google não traz de volta" : "";
  const lose = `Se você limpar os dados ou trocar de aparelho, a conta some${tail}. O backup guarda uma frase de recuperação só sua.`;
  return `<div class="account-exit-banner" id="${EXIT_BANNER_ID}" role="region" aria-label="Sua conta ainda não tem cópia de segurança">
    <p class="banner-text" title="${escapeHtml(lose)}"><strong>Esta conta só existe neste navegador.</strong><span class="banner-detail"> Se você limpar os dados ou trocar de aparelho, ela some${tail}. O backup guarda uma frase de recuperação só sua.</span></p>
    <div class="banner-actions">
      <a class="agora-btn agora-btn--primary" id="btnAccountExitCreate" href="${EXIT_ROUTE}">Salvar cópia de segurança</a>
      <button type="button" class="banner-dismiss" id="btnAccountExitLater">Agora não</button>
    </div>
  </div>`;
}

/** Variável CSS com a altura da faixa fixa (a folha de estilo a usa como `padding-bottom` do `body`, para reservar o lugar). */
export const SPACE_HEIGHT_VAR = "--exit-banner-h";
/** Variável CSS com a distância da faixa até o fim da janela (a folha de estilo a usa como `scroll-padding-bottom`, para rolar o foco). */
export const SPACE_CLEAR_VAR = "--exit-banner-clear";
let stopTracking = null;

/**
 * Diz se a faixa está presa à janela. Sem `getComputedStyle` (ambiente de teste) vale o padrão da folha, que é fixa.
 *
 * @param {Window|null|undefined} win
 * @param {HTMLElement} banner
 * @returns {boolean}
 */
function isFixed(win, banner) {
  if (typeof win?.getComputedStyle !== "function") return true;
  return win.getComputedStyle(banner).position === "fixed";
}

/**
 * Mede a faixa e guarda em `<html>` a altura dela e a distância dela até o fim da janela (inclui a barra de baixo do
 * celular), para o conteúdo reservar o lugar e o campo focado rolar para acima da faixa. Mede de novo quando a faixa ou
 * a janela mudam de tamanho.
 *
 * @param {Document} doc
 * @param {HTMLElement} banner
 */
function reserveBannerSpace(doc, banner) {
  const root = doc.documentElement;
  const win = doc.defaultView;
  if (!root?.style || typeof banner.getBoundingClientRect !== "function") return;
  const measure = () => {
    // Janela baixa (zoom alto): a folha de estilo põe a faixa no fluxo da página e não há lugar a reservar.
    if (!isFixed(win, banner)) {
      root.style.setProperty(SPACE_HEIGHT_VAR, "0px");
      root.style.setProperty(SPACE_CLEAR_VAR, "0px");
      return;
    }
    const box = banner.getBoundingClientRect();
    root.style.setProperty(SPACE_HEIGHT_VAR, `${Math.ceil(box.height)}px`);
    root.style.setProperty(SPACE_CLEAR_VAR, `${Math.max(0, Math.ceil((win?.innerHeight ?? 0) - box.top))}px`);
  };
  measure();
  const observer = typeof win?.ResizeObserver === "function" ? new win.ResizeObserver(measure) : null;
  observer?.observe(banner);
  win?.addEventListener?.("resize", measure);
  stopTracking = () => {
    observer?.disconnect();
    win?.removeEventListener?.("resize", measure);
  };
}

/**
 * Tira a faixa da tela e devolve o espaço que ela reservava.
 *
 * @param {Document} doc
 * @param {HTMLElement|null|undefined} banner Faixa montada, se houver.
 */
function dropBanner(doc, banner) {
  stopTracking?.();
  stopTracking = null;
  banner?.remove();
  doc?.documentElement?.style?.removeProperty?.(SPACE_HEIGHT_VAR);
  doc?.documentElement?.style?.removeProperty?.(SPACE_CLEAR_VAR);
}

/**
 * Lê o estado do aviso de saída soberana: conta ativa, se há saída preparada e quantos posts próprios existem.
 *
 * @returns {Promise<{routeId: string, hasExit: boolean, ownPosts: number}>}
 */
async function currentState() {
  const routeId = await localAccount.getRouteId().catch(() => "");
  const [hasExit, ownPosts] = await Promise.all([accountExit.hasSovereignExit(routeId), accountExit.countOwnPosts(routeId)]);
  return { routeId, hasExit, ownPosts };
}

/**
 * Monta o banner de saída no corpo do documento e liga o botão de adiar.
 *
 * @param {Document} doc
 * @param {{routeId: string, ownPosts: number}} state Estado lido por `currentState`.
 */
function mountBanner(doc, state) {
  const holder = doc.createElement("div");
  holder.innerHTML = renderAccountExitBannerHtml({ google: localAccount.getProfileEnrichment?.()?.oauthProvider === "google" });
  const banner = holder.firstElementChild;
  doc.body.appendChild(banner);
  reserveBannerSpace(doc, banner);
  doc.getElementById("btnAccountExitLater")?.addEventListener("click", () => {
    accountExit.snoozeExitBanner(state.ownPosts, state.routeId);
    dropBanner(doc, banner);
  });
}

/**
 * Mostra ou tira a faixa conforme o estado agora.
 * @param {{ doc?: Document, hasAccount: () => boolean }} opts
 * @returns {Promise<boolean>} se a faixa ficou na tela
 */
export async function refreshAccountExitBanner({ doc = globalThis.document, hasAccount }) {
  const existing = doc?.getElementById(EXIT_BANNER_ID);
  const hash = String(globalThis.location?.hash || "");
  const onExitScreen = EXIT_SCREENS.some((route) => hash.startsWith(route));
  if (!doc?.body || !hasAccount() || onExitScreen) {
    dropBanner(doc, existing);
    return false;
  }
  const state = await currentState();
  const show = accountExit.shouldShowExitBanner(state);
  if (!show) dropBanner(doc, existing);
  else if (!doc.getElementById(EXIT_BANNER_ID)) mountBanner(doc, state);
  return show;
}

let listening = false;

/**
 * Liga a faixa: confere agora e a cada troca de tela.
 * @param {{ doc?: Document, win?: Window, hasAccount: () => boolean }} opts
 * @returns {Promise<boolean>}
 */
export function startAccountExitBanner({ doc = globalThis.document, win = globalThis.window, hasAccount }) {
  if (!listening && win?.addEventListener) {
    listening = true;
    win.addEventListener("hashchange", () => void refreshAccountExitBanner({ doc, hasAccount }).catch(() => {}));
  }
  return refreshAccountExitBanner({ doc, hasAccount });
}
