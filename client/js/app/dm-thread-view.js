/**
 * @file Estado de tela da conversa de DM que sobrevive a uma montagem nova: a trava de envio em andamento (e o botão
 * Enviar da tela atual) e o que a pessoa tem na conversa (texto, foco, cursor, rolagem) para devolver depois de montar de novo.
 *
 * @module app/dm-thread-view
 */

/** Vale enquanto uma mensagem está sendo cifrada e entregue: barra o segundo envio mesmo que a conversa seja montada de novo. */
let sendingDm = false;

/**
 * Diz se há um envio de DM em andamento.
 *
 * @returns {boolean}
 */
export function isSendingDm() {
  return sendingDm;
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
 * Marca o começo ou o fim de um envio: guarda a trava e deixa o botão Enviar da tela atual desabilitado enquanto dura.
 *
 * @param {boolean} sending Se há envio em andamento.
 * @returns {void}
 */
export function setSendingDm(sending) {
  sendingDm = sending;
  setSendDmButtonDisabled(sending);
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
  if (sendingDm) setSendDmButtonDisabled(true);
  if (input && view.focused) {
    input.focus();
    if (view.start !== null && view.end !== null) input.setSelectionRange(view.start, view.end);
  }
  const list = document.getElementById("dm-thread-container");
  if (list && view.scrollTop !== null) list.scrollTop = view.atBottom ? list.scrollHeight : view.scrollTop;
}
