/**
 * @file Cliente de sinalização WebSocket só da Mesa entre aparelhos (SUB-08, fatia 2): registra o `routeId` no nó de
 * sinalização atual (D5) e entrega ao transporte (`createRtcVttTransport`) apenas oferta, resposta e ICE. Não usa o
 * estado global da malha (`webrtc-peer-state`) e não carrega nada da mesa: o conteúdo viaja só no canal de dados.
 * Na mesa do convite (`wake`), acorda o nó, tenta de novo dentro do prazo e mantém o socket vivo com `ping`.
 * Carregado sob demanda (`import()`), fora de `SHELL_ASSETS`.
 * @module dungeon/vtt-signaling-client
 */

/** Tipos que a Mesa aceita da sinalização (o resto, como `registered` e `peer-joined`, só informa o estado). */
const SIGNAL_TYPES = new Set(["offer", "answer", "ice"]);
/** Teto de um quadro de sinalização recebido (SDP e ICE são pequenos; o relay aceita até 1 MB). */
export const VTT_MAX_SIGNAL_CHARS = 64 * 1024;
/** Teto de mensagens guardadas até o nó confirmar o registro (a oferta e alguns candidatos ICE). */
const MAX_PENDING = 32;
/** Quanto esperar o `registered` do nó antes de declarar erro de conexão. */
export const VTT_REGISTER_TIMEOUT_MS = 10_000;
/**
 * Prazo único da Mesa aberta pelo convite em rede, em ms: acordar o nó e receber o `registered`. O nó gratuito dorme
 * quando fica parado e leva cerca de 13 s para responder; 60 s dão margem sem deixar ninguém em "Conectando…" para sempre.
 * @type {number}
 */
export const VTT_WAKE_TIMEOUT_MS = 60_000;
/**
 * Com `wake`, quanto esperar antes de abrir outro socket quando o anterior caiu antes do `registered` (o nó ainda
 * acordando, ou o 3G oscilando). As tentativas seguem até o prazo único {@link VTT_WAKE_TIMEOUT_MS} vencer.
 * @type {number}
 */
export const VTT_WAKE_RETRY_MS = 3_000;
/**
 * Com `wake`, quanto esperar antes de registrar de novo quando o nó responde `peer_id_in_use`: a conexão anterior deste
 * par (página recarregada, celular que trocou de Wi-Fi para 4G, aba morta em segundo plano) ainda está no nó. As
 * tentativas seguem até o prazo único {@link VTT_WAKE_TIMEOUT_MS} vencer.
 * @type {number}
 */
export const VTT_IN_USE_RETRY_MS = 10_000;
/**
 * Com `wake`, intervalo do `{type: "ping"}` depois do `registered`. O relay fecha o socket depois de 600 s sem nenhum
 * quadro do cliente (`relay/signaling.py`, `DEFAULT_IDLE_TIMEOUT`), e depois do encontro o jogo passa só pelo canal de
 * dados: sem o ping, a sinalização morria uns 10 min depois da última entrada, com a mesa em jogo. 4 min dão folga.
 * @type {number}
 */
export const VTT_PING_INTERVAL_MS = 240_000;
const MAX_PEER_ID = 256;
/** Teto de pares lembrados como presentes; acompanha o `DEFAULT_MAX_CONNECTIONS` (64) do relay, que é configurável por `VOX_SIGNAL_MAX_CONNECTIONS`. */
const MAX_ONLINE = 64;

function parseFrame(raw) {
  if (typeof raw !== "string" || raw.length > VTT_MAX_SIGNAL_CHARS) return null;
  try {
    const data = JSON.parse(raw);
    return data && typeof data === "object" && !Array.isArray(data) ? data : null;
  } catch {
    return null;
  }
}

/** Só estes campos saem para o nó (lista fechada): conteúdo da mesa ou qualquer outro campo nunca viaja pela sinalização. */
function pickFields(data) {
  return data.type === "ice" ? { type: "ice", to: data.to, candidate: data.candidate } : { type: data.type, to: data.to, sdp: data.sdp };
}

const validId = (id) => typeof id === "string" && id.length > 0 && id.length <= MAX_PEER_ID;

function notifyJoined(ctx, id) {
  ctx.joinHandlers.forEach((fn) => { try { fn(id); } catch { /* ouvinte ruim */ } });
}

/** `registered`: quem já estava no nó conta como presente e os ouvintes são avisados (o nó não manda `peer-joined` deles). */
function trackRegistered(ctx, data) {
  const ids = (Array.isArray(data.peers) ? data.peers : []).filter((id) => validId(id) && id !== ctx.opts.peerId).slice(0, MAX_ONLINE);
  ctx.online = new Set(ids);
  ids.forEach((id) => notifyJoined(ctx, id));
}

/** Presença no nó: quem já estava (`registered`), quem entrou e quem saiu; avisa os ouvintes de `onPeerJoined`. */
function trackPresence(ctx, data) {
  if (data.type === "registered" && data.peerId === ctx.opts.peerId) trackRegistered(ctx, data);
  else if (data.type === "peer-left") ctx.online.delete(data.peerId);
  else if (data.type === "peer-joined" && validId(data.peerId) && data.peerId !== ctx.opts.peerId) {
    if (!ctx.online.has(data.peerId) && ctx.online.size >= MAX_ONLINE) return;
    ctx.online.add(data.peerId);
    notifyJoined(ctx, data.peerId);
  }
}

/**
 * Agenda o próximo `ping` (só com `wake`): sai direto no socket, fora da lista fechada de {@link sendSignal}, e se
 * reagenda enquanto o enlace estiver aberto. O `pong` do nó só informa. Fora de `open`, `setState` cancela o agendado.
 */
function schedulePing(ctx) {
  if (!ctx.opts.wake) return;
  ctx.pingTimer = ctx.schedule(() => {
    if (ctx.state !== "open") return;
    try { ctx.ws?.send(JSON.stringify({ type: "ping" })); } catch { /* socket caindo: o onclose decide */ }
    schedulePing(ctx);
  }, VTT_PING_INTERVAL_MS);
  ctx.pingTimer?.unref?.();
}

/** Cancela o `ping` agendado, se houver (sem `wake` nunca há, e o prazo do registro segue sendo o único cancelado). */
function stopPing(ctx) {
  if (ctx.pingTimer) ctx.cancel(ctx.pingTimer);
  ctx.pingTimer = null;
}

/** O nó confirmou o registro: o enlace abre, a fila sai e o ping começa (com `wake`). */
function confirmRegistration(ctx, data) {
  if (data.type !== "registered" || data.peerId !== ctx.opts.peerId || ctx.state !== "connecting") return;
  ctx.cancel(ctx.timer);
  ctx.setState("open");
  ctx.pending.splice(0).forEach(ctx.transmit);
  schedulePing(ctx);
}

/**
 * O nó ainda guarda a conexão anterior deste par e recusou o registro (o socket fica aberto). Com `wake`, avisa `busy`
 * (uma vez), fecha este socket e tenta outro depois de {@link VTT_IN_USE_RETRY_MS}, dentro do prazo único; sem `wake`
 * (flag de laboratório), segue como antes e o prazo do registro decide.
 */
function peerIdInUse(ctx) {
  if (ctx.state !== "connecting" || !ctx.reopen) return;
  if (!ctx.busy) {
    ctx.busy = true;
    ctx.opts.onStatus?.("busy");
  }
  const ws = ctx.ws;
  ctx.ws = null;
  try { ws?.close(); } catch { /* já fechado */ }
  ctx.retryTimer = ctx.schedule(() => openAfterWake(ctx, ctx.reopen), VTT_IN_USE_RETRY_MS);
}

function onFrame(ctx, raw) {
  if (ctx.state === "closed" || ctx.state === "error") return;
  const data = parseFrame(raw);
  if (!data) return;
  if (data.type === "error" && data.error === "peer_id_in_use") {
    peerIdInUse(ctx);
    return;
  }
  confirmRegistration(ctx, data);
  trackPresence(ctx, data);
  if (!SIGNAL_TYPES.has(data.type)) return;
  ctx.handlers.forEach((fn) => { try { fn(data); } catch { /* um ouvinte ruim não derruba a sinalização */ } });
}

/**
 * O socket caiu. Antes do `registered` e com `wake`, abre outro depois de {@link VTT_WAKE_RETRY_MS} (o prazo único
 * continua contando); sem `wake`, vira `error`. Depois do registro, vira `closed`. Eventos de um socket já trocado são ignorados.
 */
function socketLost(ctx, ws) {
  if (ws !== ctx.ws) return;
  if (ctx.state !== "connecting" || !ctx.reopen) return ctx.setState(ctx.state === "connecting" ? "error" : "closed");
  ctx.ws = null;
  try { ws.close(); } catch { /* já fechado */ }
  ctx.retryTimer = ctx.schedule(() => openAfterWake(ctx, ctx.reopen), VTT_WAKE_RETRY_MS);
  return undefined;
}

/** Liga os eventos do WebSocket: registra o par ao abrir; a queda é tratada por {@link socketLost}. */
function wireSocket(ws, ctx) {
  ws.onopen = () => {
    if (ctx.state === "closed") ws.close();
    else ws.send(JSON.stringify({ type: "register", peerId: ctx.opts.peerId }));
  };
  const lost = () => socketLost(ctx, ws);
  ws.onclose = lost;
  ws.onerror = lost;
  ws.onmessage = (ev) => onFrame(ctx, ev.data);
}

/** Envia na hora quando aberto, guarda (com teto) enquanto conecta, recusa quando fechado, com erro ou fora do formato. */
function sendSignal(ctx, data) {
  const ended = ctx.state === "closed" || ctx.state === "error";
  if (!SIGNAL_TYPES.has(data?.type) || typeof data.to !== "string" || ended) return false;
  if (ctx.state === "open") ctx.transmit(data);
  else if (ctx.pending.length < MAX_PENDING) ctx.pending.push(data);
  else return false;
  return true;
}

function newContext(opts, ws) {
  const ctx = {
    opts, handlers: new Set(), joinHandlers: new Set(), online: new Set(), pending: [], state: "connecting", ws,
    transmit: (data) => ctx.ws.send(JSON.stringify(pickFields(data))),
    cancel: opts.cancel || ((handle) => clearTimeout(handle)),
  };
  ctx.setState = (next) => {
    if (ctx.state === next || ctx.state === "closed") return;
    ctx.state = next;
    if (ctx.retryTimer) ctx.cancel(ctx.retryTimer);
    if (next !== "open") { ctx.cancel(ctx.timer); stopPing(ctx); ctx.pending.length = 0; }
    opts.onStatus?.(next);
  };
  ctx.schedule = opts.schedule || ((fn, ms) => setTimeout(fn, ms));
  const timeoutMs = opts.registerTimeoutMs ?? (opts.wake ? VTT_WAKE_TIMEOUT_MS : VTT_REGISTER_TIMEOUT_MS);
  ctx.timer = ctx.schedule(() => { if (ctx.state === "connecting") { ctx.setState("error"); try { ctx.ws?.close(); } catch { /* já fechado */ } } }, timeoutMs);
  return ctx;
}

/** Endereço de saúde do nó (`wss:` vira `https:`, `ws:` vira `http:`), na raiz do host, como o relay serve `/health`. */
function healthUrl(url) {
  const u = new URL(url);
  u.protocol = u.protocol === "wss:" ? "https:" : "http:";
  u.pathname = "/health";
  return u.href;
}

/**
 * Acorda o nó com um `GET /health` antes de abrir o socket: o plano gratuito dorme, e o socket aberto com ele dormindo
 * pode cair antes do `registered`. A resposta é opaca (`no-cors`) e não é lida; falha ou demora não reprovam aqui,
 * quem decide é o prazo único do registro. Resolve sempre.
 */
function wakeNode(opts) {
  const fetchImpl = opts.fetchImpl || globalThis.fetch;
  try {
    if (typeof fetchImpl !== "function") return Promise.resolve();
    return Promise.resolve(fetchImpl(healthUrl(opts.url), { mode: "no-cors", cache: "no-store", credentials: "omit" })).then(() => undefined, () => undefined);
  } catch {
    return Promise.resolve();
  }
}

/** Abre o socket (depois de acordar o nó, ou numa nova tentativa), se o prazo ainda não venceu e ninguém fechou; falha ao abrir vira `error`. */
function openAfterWake(ctx, open) {
  if (ctx.state !== "connecting") return;
  try {
    open();
  } catch {
    ctx.setState("error");
  }
}

/**
 * Abre a sinalização da Mesa.
 * @param {object} opts Opções.
 * @param {string} opts.url Endereço do nó de sinalização, com esquema `ws:` (só em loopback) ou `wss:`.
 * @param {string} opts.peerId `routeId` local, registrado no nó.
 * @param {typeof WebSocket} [opts.WebSocketImpl] Implementação de WebSocket (testes); padrão: a global.
 * @param {number} [opts.registerTimeoutMs] Espera máxima pelo `registered` (padrão `VTT_REGISTER_TIMEOUT_MS`, ou
 *   `VTT_WAKE_TIMEOUT_MS` com `wake`); estourou, estado `error`.
 * @param {boolean} [opts.wake] Acorda o nó (`GET /health`) antes de abrir o socket; o prazo conta desde a criação, e um
 *   socket que cai antes do `registered` é aberto de novo a cada {@link VTT_WAKE_RETRY_MS} até o prazo vencer. Depois do
 *   `registered`, manda `ping` a cada {@link VTT_PING_INTERVAL_MS}, para o nó não fechar o socket por silêncio.
 * @param {typeof fetch} [opts.fetchImpl] `fetch` usado para acordar o nó (testes); padrão: o global.
 * @param {(fn: Function, ms: number) => unknown} [opts.schedule] Agendador do prazo (testes); padrão `setTimeout`.
 * @param {(handle: unknown) => void} [opts.cancel] Cancela o prazo (testes); padrão `clearTimeout`.
 * @param {(state: "connecting"|"busy"|"open"|"closed"|"error") => void} [opts.onStatus] Estado do enlace: `open` só depois
 *   de o nó confirmar o registro; `error` quando o nó não responde a tempo ou cai antes de registrar; `busy` (só com
 *   `wake`) quando o nó responde `peer_id_in_use` e o cliente segue tentando dentro do prazo.
 * @returns {{ send: Function, onMessage: Function, onPeerJoined: Function, isPeerOnline: Function, close: Function, state: Function }}
 *   Objeto no formato que `createRtcVttTransport` espera em `signaling` (com presença: `isPeerOnline` e `onPeerJoined`).
 */
export function createVttSignalingClient(opts) {
  const Impl = opts.WebSocketImpl || globalThis.WebSocket;
  if (typeof Impl !== "function") throw new Error("WebSocket indisponível neste navegador.");
  // Sem `wake`, o socket nasce antes do prazo, como sempre: se o construtor lança, nenhum prazo fica agendado.
  const ctx = newContext(opts, opts.wake ? null : new Impl(opts.url));
  if (ctx.ws) wireSocket(ctx.ws, ctx);
  else {
    ctx.reopen = () => { ctx.ws = new Impl(opts.url); wireSocket(ctx.ws, ctx); };
    wakeNode(opts).then(() => openAfterWake(ctx, ctx.reopen));
  }
  return {
    state: () => ctx.state,
    isPeerOnline: (id) => ctx.online.has(id),
    onMessage(fn) { ctx.handlers.add(fn); return () => ctx.handlers.delete(fn); },
    onPeerJoined(fn) { ctx.joinHandlers.add(fn); return () => ctx.joinHandlers.delete(fn); },
    send: (data) => sendSignal(ctx, data),
    close() {
      ctx.handlers.clear();
      ctx.joinHandlers.clear();
      ctx.setState("closed");
      try { ctx.ws?.close(); } catch { /* já fechado */ }
    },
  };
}
