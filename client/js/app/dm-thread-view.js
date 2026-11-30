/**
 * @file Qual conversa de DM está na tela. O rascunho (resposta, cartão e foto) é por conversa, e o fim de um envio ou a
 * escolha de uma foto só mexem na tela quando a conversa deles é a que está nela.
 *
 * @module app/dm-thread-view
 */

/** Conversa montada por último: o fim de um envio e a barra do rascunho só mexem na tela quando é a dela. */
let activeThreadPeer = null;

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
