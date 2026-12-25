/**
 * @file Liga um aparelho de mentira a este: canal de dados aberto que só guarda o que recebe. Sem isso, publicar no teste
 * é publicar sem ninguém ligado, e o app diz que ficou guardado no aparelho.
 * @module tests/helpers/aparelho-ligado
 */
import { peerConnections } from "../../client/js/webrtc-peer-state.js";

/**
 * Liga o aparelho.
 * @returns {{enviado: string[], desliga: () => void}} Mensagens recebidas por ele e como desligá-lo.
 */
export function ligaAparelho() {
  const enviado = [];
  peerConnections.set("aparelho-de-teste", { dc: { readyState: "open", bufferedAmount: 0, send: (texto) => enviado.push(texto) } });
  return { enviado, desliga: () => peerConnections.delete("aparelho-de-teste") };
}
