/**
 * @file Região viva estável dos avisos da Mesa (`state.campaignNotice`): um único nó `role="status"` fora da área que
 * a Mesa redesenha, que só troca o `textContent`. O aviso desenhado dentro do contêiner é recriado a cada redesenho,
 * e uma região viva recriada repete o texto ou não diz nada nem da 1ª vez; aqui o leitor de tela ouve cada aviso uma vez.
 * Também cuida do aviso flutuante da Ficha: o prazo de 8 s do informativo (a volta ao fluxo sem pular o conteúdo à vista) e
 * o botão Fechar do erro (que devolve o foco a quem agiu).
 * @module dungeon/notice-live
 */
import { buildFocusSelector, withoutFocusZone } from "./dungeon-dom-focus.js";

const LIVE_ID = "dungeon-notice-live";
const NBSP = "\u00A0";

function liveNode(doc) {
  if (!doc?.body) return null;
  let node = doc.getElementById(LIVE_ID);
  if (!node) {
    node = doc.createElement("div");
    node.id = LIVE_ID;
    node.className = "sr-only";
    node.setAttribute("role", "status");
    node.setAttribute("aria-live", "polite");
    doc.body.appendChild(node);
  }
  return node;
}

/**
 * Esvazia a região viva dos avisos. Ao trocar de conta ela não pode guardar o texto da anterior (nome de campanha).
 * @param {Document|undefined} [doc] Documento (padrão: o global).
 * @returns {void}
 */
export function clearNoticeLive(doc = globalThis.document) {
  const node = doc?.getElementById?.(LIVE_ID);
  if (node) node.textContent = "";
}

/** Classe do aviso novo que flutua na viewport (CSS em `sv-ficha.css`). */
export const FLOAT_CLASS = "dungeon-notice-float";
/** Por quanto tempo o aviso informativo flutua antes de voltar ao lugar normal, no fluxo da tela (WCAG 2.2.1). */
export const FLOAT_MS = 8000;
/** Controles que recebem foco por Tab: de onde se tira o vizinho de quem agiu. */
const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),summary,[tabindex]:not([tabindex="-1"])';
let floatTimer = null;

/**
 * Tira o aviso do modo flutuante: o mesmo `<p>` passa a ocupar lugar no fluxo. Se ele fica acima da área visível, o que a
 * pessoa está lendo desceria pela altura inserida; o scroll compensa essa altura, e o conteúdo à vista não pula.
 * @param {{querySelector?: Function, ownerDocument?: Document}} container Raiz da tela.
 * @returns {void}
 */
function returnToFlow(container) {
  const el = container.querySelector(`.${FLOAT_CLASS}`);
  if (!el) return;
  const doc = container.ownerDocument ?? globalThis.document;
  const before = doc?.documentElement?.scrollHeight ?? 0;
  el.classList.remove(FLOAT_CLASS);
  const inserted = (doc?.documentElement?.scrollHeight ?? 0) - before;
  if (inserted > 0 && el.getBoundingClientRect().bottom <= 0) (doc?.defaultView ?? globalThis.window)?.scrollBy?.({ left: 0, top: inserted, behavior: "instant" });
}

/**
 * Agenda a volta do aviso flutuante ao lugar normal. Só o aviso informativo tem prazo: depois de `FLOAT_MS` ele deixa de
 * flutuar e fica como `<p>` no fluxo, onde persiste até a próxima operação; o erro (`state.noticeError`) flutua sem prazo
 * até a próxima operação ou o botão Fechar. Um aviso novo reinicia a contagem.
 * @param {{querySelector?: Function}|null} container Raiz da tela que acabou de ser redesenhada.
 * @param {{noticeError?: boolean}} state Estado da sessão.
 * @returns {void}
 */
function scheduleFloatEnd(container, state) {
  clearTimeout(floatTimer);
  floatTimer = null;
  if (!container?.querySelector || state.noticeError) return;
  floatTimer = setTimeout(() => {
    floatTimer = null;
    returnToFlow(container);
  }, FLOAT_MS);
  floatTimer.unref?.();
}

/**
 * Anuncia o aviso pendente da sessão (`noticePending`) na região viva fixa e o zera, para o mesmo texto não voltar a
 * cada redesenho. O aviso visível (`campaignNotice`) não é tocado: o `<p>` continua na tela como antes.
 * Um aviso igual ao anterior, repetido de propósito, alterna um espaço sem quebra no fim (não é falado, mas conta como
 * mudança da região) e é anunciado de novo. Sem aviso ou sem DOM, não faz nada e o aviso fica como está.
 * Com o contêiner da tela, o aviso novo que flutua também ganha o prazo de volta ao fluxo (`scheduleFloatEnd`).
 * @param {{noticePending?: string, noticeError?: boolean}} state Estado da sessão da Mesa.
 * @param {Document|undefined} [doc] Documento (padrão: o global).
 * @param {{querySelector?: Function}|null} [container] Raiz da tela redesenhada, para o prazo do aviso flutuante.
 * @returns {boolean} Se um aviso foi anunciado.
 */
export function announceNotice(state, doc = globalThis.document, container = null) {
  const text = state?.noticePending;
  if (text && container) scheduleFloatEnd(container, state);
  const node = text ? liveNode(doc) : null;
  if (!node) return false;
  node.textContent = node.textContent === text ? `${text}${NBSP}` : text;
  state.noticePending = "";
  return true;
}

/**
 * Diz se o controle aparece na tela: um botão `display: none` ou de 0×0 (como os do HUD que só existem para o leitor de tela)
 * está no DOM e na ordem de Tab, mas não recebe foco, e não serve de vizinho para devolvê-lo.
 * @param {{checkVisibility?: Function, getBoundingClientRect?: Function}} el Controle.
 * @returns {boolean}
 */
function isRendered(el) {
  if (el.checkVisibility?.() === false) return false;
  const box = el.getBoundingClientRect?.();
  return !box || box.width > 0 || box.height > 0;
}

/**
 * Guarda, ANTES do redesenho que mostra um aviso novo, para onde o foco volta quando a pessoa fecha o aviso: o controle
 * em que ela agiu e, se ele sumir no redesenho, o vizinho anterior e o seguinte (nesta ordem). Sem aviso novo, ou com o foco
 * fora da tela ou no próprio botão Fechar, não muda o que já estava guardado.
 * @param {{contains?: Function, querySelectorAll?: Function, ownerDocument?: Document}} container Raiz da tela, ainda não redesenhada.
 * @param {{noticePending?: string, noticeReturnFocus?: string[]}} state Estado da sessão.
 * @returns {void}
 */
export function rememberNoticeFocus(container, state) {
  if (!state?.noticePending) return;
  const active = (container?.ownerDocument ?? globalThis.document)?.activeElement;
  if (!active || active.dataset?.dungeon === "notice-close" || !container.contains?.(active)) return;
  const items = [...(container.querySelectorAll?.(FOCUSABLE) ?? [])].filter((el) => el === active || isRendered(el));
  const at = items.indexOf(active);
  const near = at < 0 ? [] : [items[at - 1], items[at + 1]];
  state.noticeReturnFocus = [active, ...near].map(buildFocusSelector).filter(Boolean);
}

/**
 * Todos os controles que um seletor guardado alcança, na ordem do DOM (sem a zona, se com ela não há nenhum). O seletor de um
 * controle sem `id` não é único (`[data-dungeon="hud-op"]` casa quatro botões 0×0 e um campo visível), então o primeiro
 * resultado pode ser o que não recebe foco. Um seletor que deixou de valer não derruba o Fechar: não alcança ninguém.
 * @param {{querySelectorAll: Function}} container Raiz da tela.
 * @param {string} sel Seletor guardado por `buildFocusSelector`.
 * @returns {Element[]}
 */
function matchesOf(container, sel) {
  try {
    const exact = [...container.querySelectorAll(sel)];
    return exact.length ? exact : [...container.querySelectorAll(withoutFocusZone(sel))];
  } catch {
    return [];
  }
}

/**
 * Devolve o foco a quem agiu: o primeiro dos controles guardados que ainda está na tela E que de fato recebe o foco (um
 * controle que `focus()` não alcança, como um botão oculto, não conta e a lista segue), sem rolar a página
 * (`preventScroll`: fechar o aviso não leva a tela para outro lugar).
 * @param {{querySelectorAll: Function, ownerDocument?: Document}} container Raiz da tela.
 * @param {{noticeReturnFocus?: string[]}} state Estado da sessão.
 * @returns {boolean} Se algum controle recebeu o foco.
 */
function restoreNoticeFocus(container, state) {
  const doc = container.ownerDocument ?? globalThis.document;
  for (const sel of state.noticeReturnFocus ?? []) {
    for (const el of matchesOf(container, sel)) {
      el.focus({ preventScroll: true });
      if (doc?.activeElement === el) return true;
    }
  }
  return false;
}

/**
 * Fecha o aviso (o botão Fechar do erro flutuante): tira o aviso, redesenha e devolve o foco ao controle em que a pessoa
 * agiu, ou ao vizinho mais próximo dele, e nunca a um controle sem relação com o que ela fazia.
 * @param {{querySelector: Function}} container Raiz da tela.
 * @param {object} state Estado da sessão.
 * @param {() => void} redraw Redesenha a tela.
 * @returns {void}
 */
export function closeNotice(container, state, redraw) {
  state.campaignNotice = "";
  state.noticePending = "";
  state.noticeError = false;
  redraw();
  restoreNoticeFocus(container, state);
  state.noticeReturnFocus = [];
}
