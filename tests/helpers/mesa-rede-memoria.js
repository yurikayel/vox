/**
 * @file Mesa pela rede sem rede, para os testes de isolamento entre salas: a flag `vox.lab.mesa-rede` ligada, um nó de
 * sinalização em memória que diz quem está no nó (`isPeerOnline`) e avisa quem chega (`onPeerJoined`), e o RTC falso
 * com o fechamento do canal chegando ao outro lado depois do que já estava a caminho, como no navegador. Tudo entrega
 * por microtarefa; a única espera é a reoferta do jogador depois que o elo cai (`reconnectDelayMs`, curta aqui).
 */
import { MESA_REDE_LAB_KEY, MESA_REDE_URL_KEY } from "../../client/js/dungeon/vtt-rede-escolha.js";
import { createRtcVttTransport } from "../../client/js/dungeon/vtt-rtc-transport.js";
import { createFakeRtcNetwork } from "./fake-rtc.js";

/** Armazenamento com a flag da rede ligada e um nó local. */
const FLAG_LIGADA = { getItem: (k) => (k === MESA_REDE_LAB_KEY ? "1" : k === MESA_REDE_URL_KEY ? "ws://127.0.0.1:1" : null) };

/**
 * Cliente de sinalização de um par no nó em memória; ao entrar, avisa os outros pares que ele chegou.
 * @param {Map<string, object>} pares Quem está no nó.
 * @param {{peerId: string, onStatus?: Function}} opts Id do par e ouvinte do estado.
 * @returns {object} Cliente com `send`, `onMessage`, `isPeerOnline`, `onPeerJoined` e `close`.
 */
function clienteNoNo(pares, { peerId, onStatus }) {
  const eu = { handlers: new Set(), chegadas: new Set() };
  pares.set(peerId, eu);
  queueMicrotask(() => {
    onStatus?.("open");
    pares.forEach((par, id) => { if (id !== peerId) par.chegadas.forEach((fn) => fn(peerId)); });
  });
  return {
    send(data) {
      const msg = { ...data, from: peerId };
      queueMicrotask(() => pares.get(data.to)?.handlers.forEach((fn) => fn(msg)));
    },
    onMessage(fn) { eu.handlers.add(fn); return () => eu.handlers.delete(fn); },
    isPeerOnline: (id) => pares.has(id),
    onPeerJoined(fn) { eu.chegadas.add(fn); return () => eu.chegadas.delete(fn); },
    close() { if (pares.get(peerId) === eu) pares.delete(peerId); },
  };
}

/**
 * Opções de `network` para a Mesa pela rede em memória (Mestre e jogadores usam as mesmas).
 * @returns {{network: object, rtc: object}} `network` para `opts.network`; `rtc` traz o registro do que passou no canal.
 */
export function redeEmMemoria() {
  const pares = new Map();
  const rtc = createFakeRtcNetwork({ fechaDepoisDoBuffer: true });
  const network = {
    storage: FLAG_LIGADA,
    iceServers: [],
    createPeerConnection: rtc.createPeerConnection,
    loadSignaling: async () => ({ createVttSignalingClient: (opts) => clienteNoNo(pares, opts) }),
    loadRtc: async () => ({ createRtcVttTransport: (opts) => createRtcVttTransport({ ...opts, reconnectDelayMs: 5 }) }),
  };
  return { network, rtc };
}
