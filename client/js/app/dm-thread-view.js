/**
 * @file Estado de tela da conversa de DM que sobrevive a uma montagem nova: a trava de envio em andamento de cada
 * conversa (e o botão Enviar da tela atual), qual conversa está na tela, e o que a pessoa tem na conversa (texto, foco,
 * cursor, rolagem) para devolver depois de montar de novo.
 *
 * @module app/dm-thread-view
 */

/** Conversas com uma mensagem sendo cifrada e entregue: barra o segundo envio na mesma conversa, mesmo que ela seja montada de novo. Outra conversa envia à parte. */
const sendingPeers = new Set();

/** Conversa montada por último: o botão Enviar e o fim de um envio só mexem na tela quando é a dela. */
let activeThreadPeer = null;

/**
 * Diz se há um envio de DM em andamento com esse par.
 *
 * @param {string} peerAddress Par da conversa.
 * @returns {boolean}
 */
export function isSendingDm(peerAddress) {
  return sendingPeers.has(peerAddress);
}

/**
 * Registra qual conversa a tela está montando agora (chamada no começo de cada montagem).
 *
 * @param {string} peerAddress Par da conversa montada.
 * @returns {void}
 */
export function setActiveDmThread(peerAddress) {
  activeThreadPeer = peerAddress;
}

/**
 * Diz se a conversa com esse par ainda é a que está na tela: foi a última montada e o histórico continua no documento
 * (sair da conversa troca a tela e o histórico some).
 *
 * @param {string} peerAddress Par da conversa.
 * @returns {boolean}
 */
export function isDmThreadOnScreen(peerAddress) {
  return activeThreadPeer === peerAddress && Boolean(document.getElementById("dm-thread-container"));
}

/**
 * Liga ou desliga o botão Enviar da conversa que está na tela agora (não o que estava quando o envio começou, que pode
 * já ter sido trocado por uma montagem nova).
 *
 * @param {boolean} disabled Se o botão fica desabilitado.
 * @returns {void}
 */
function setSendDmButtonDisabled(disabled) {
  const btn = document.getElementById("btn-send-dm");
  if (btn) btn.disabled = disabled;
}

/**
 * Deixa o botão Enviar desabilitado se a conversa da tela está com envio em andamento (só desabilita: nunca reabilita um
 * botão que a tela desabilitou por outro motivo). Chamada depois de cada montagem.
 *
 * @returns {void}
 */
export function lockSendButtonIfSending() {
  if (sendingPeers.has(activeThreadPeer)) setSendDmButtonDisabled(true);
}

/**
 * Marca o começo ou o fim de um envio com um par: guarda a trava dessa conversa e, se ela é a da tela, desabilita ou
 * devolve o botão Enviar. O fim do envio de uma conversa que saiu da tela não mexe no botão da conversa que está nela.
 *
 * @param {string} peerAddress Par da conversa que envia.
 * @param {boolean} sending Se há envio em andamento.
 * @returns {void}
 */
export function setSendingDm(peerAddress, sending) {
  if (sending) sendingPeers.add(peerAddress);
  else sendingPeers.delete(peerAddress);
  if (peerAddress === activeThreadPeer) setSendDmButtonDisabled(sending);
}

/**
 * Guarda o que a pessoa tem na conversa aberta antes de ela ser montada de novo: o texto do campo (mesmo com o envio em
 * andamento, `#btn-send-dm` desabilitado), se o campo tinha o foco e onde estava o cursor, e a rolagem do histórico.
 *
 * @returns {{ typed: string, focused: boolean, start: number|null, end: number|null, scrollTop: number|null, atBottom: boolean }}
 */
export function captureDmThreadView() {
  const input = document.getElementById("dm-message-input");
  const list = document.getElementById("dm-thread-container");
  return {
    typed: input?.value || "",
    focused: Boolean(input) && document.activeElement === input,
    start: input?.selectionStart ?? null,
    end: input?.selectionEnd ?? null,
    scrollTop: list ? list.scrollTop : null,
    atBottom: !list || list.scrollHeight - list.scrollTop - list.clientHeight <= 2,
  };
}

/**
 * Devolve à conversa montada de novo o que `captureDmThreadView` guardou: o texto, o foco com o cursor no mesmo lugar e a
 * rolagem (quem lia o topo continua no topo; quem estava no fim continua no fim).
 *
 * @param {ReturnType<typeof captureDmThreadView>} view Estado de antes da montagem.
 * @returns {void}
 */
export function restoreDmThreadView(view) {
  const input = document.getElementById("dm-message-input");
  if (input && view.typed) input.value = view.typed;
  lockSendButtonIfSending();
  if (input && view.focused) {
    input.focus();
    if (view.start !== null && view.end !== null) input.setSelectionRange(view.start, view.end);
  }
  const list = document.getElementById("dm-thread-container");
  if (list && view.scrollTop !== null) list.scrollTop = view.atBottom ? list.scrollHeight : view.scrollTop;
}
