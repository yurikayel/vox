/**
 * @file Região viva estável dos avisos da Mesa (`state.campaignNotice`): um único nó `role="status"` fora da área que
 * a Mesa redesenha, que só troca o `textContent`. O aviso desenhado dentro do contêiner é recriado a cada redesenho,
 * e uma região viva recriada repete o texto ou não diz nada nem da 1ª vez; aqui o leitor de tela ouve cada aviso uma vez.
 * @module dungeon/notice-live
 */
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

/** Classe do aviso novo que flutua na viewport (CSS em `sv-ficha.css`). */
export const FLOAT_CLASS = "dungeon-notice-float";
/** Por quanto tempo o aviso informativo flutua antes de voltar ao lugar normal, no fluxo da tela (WCAG 2.2.1). */
export const FLOAT_MS = 8000;
let floatTimer = null;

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
    container.querySelector(`.${FLOAT_CLASS}`)?.classList.remove(FLOAT_CLASS);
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
