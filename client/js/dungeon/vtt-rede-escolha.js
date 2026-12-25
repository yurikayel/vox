/**
 * @file Escolha do transporte da Mesa (SUB-08, fatia 2c): `BroadcastChannel` (mesma origem, o padrão) ou rede
 * (WebRTC + sinalização). A rede liga de dois jeitos: pelo convite marcado "Jogadores em outros celulares" (marca
 * `&r=1` no link; o endereço do nó vem do `config/signaling.json` publicado, o mesmo da Praça, e o nó é acordado com
 * prazo de 60 s), ou pela flag de laboratório `vox.lab.mesa-rede` com o endereço em `vox.lab.mesa-rede.url`, que
 * continua valendo para teste. Qualquer falha ao montar a rede cai para `BroadcastChannel`, dizendo o motivo na tela. O
 * transporte de rede, a sinalização e a configuração carregam sob demanda (`import()`), fora do shell. Também resume o
 * estado da conexão (`connecting`, `waiting_peer`, `gm_absent`, `open`, `signaling_lost`, `unreachable`, `in_use`,
 * `in_use_error`, `error`) e o desenha com texto acessível (`aria-live`); quando a rede desistiu, junto vem o botão
 * "Tentar de novo", que refaz a ligação. A sinalização que cai com a mesa ligada não vira erro nem mostra o botão.
 * Esses estados novos, o prazo pelo Mestre, o botão e os textos novos valem só na mesa do convite (`convite`); a flag de
 * laboratório sem a marca segue com o resumo e os textos de antes.
 * @see docs/specs/mesa-rede-v0.md (seção "Convite que liga a rede")
 * @module dungeon/vtt-rede-escolha
 */
import { createBroadcastChannelTransport } from "./vtt-sync.js";

/** Flag de laboratório: `"1"` liga a Mesa pela rede neste aparelho. */
export const MESA_REDE_LAB_KEY = "vox.lab.mesa-rede";
/** Endereço do nó de sinalização, com esquema `ws:` (só em loopback) ou `wss:`, usado pela Mesa em rede. */
export const MESA_REDE_URL_KEY = "vox.lab.mesa-rede.url";

/** Servidores STUN da Mesa em rede (laboratório): vazio = só candidatos locais; ausente = o padrão do produto (STUN público). */
export const MESA_REDE_ICE_KEY = "vox.lab.mesa-rede.ice";

/**
 * Carrega sob demanda o transporte da Mesa pela rede (SUB-08); nenhum byte dele entra no shell.
 * @returns {Promise<typeof import("./vtt-rtc-transport.js")>} Módulo do transporte WebRTC.
 */
export const loadRtcVttTransport = () => import("./vtt-rtc-transport.js");

/**
 * Carrega sob demanda o cliente de sinalização da Mesa (SUB-08); fora do shell, como o transporte.
 * @returns {Promise<typeof import("./vtt-signaling-client.js")>} Módulo do cliente de sinalização.
 */
export const loadVttSignalingClient = () => import("./vtt-signaling-client.js");

/**
 * Carrega sob demanda a leitura do `config/signaling.json` publicado (a mesma da Praça), que dá o endereço do nó.
 * @returns {Promise<typeof import("../webrtc-signaling-config.js")>} Módulo de configuração da sinalização.
 */
export const loadSignalingConfigModule = () => import("../webrtc-signaling-config.js");

/**
 * Prefixo da preferência do Mestre "Jogadores em outros celulares", uma chave por mesa (`<prefixo><id da mesa>`) no
 * `localStorage`. Guarda só `"1"`; não sai do aparelho. Serve para o Mestre que recarrega a página voltar pela rede.
 * @type {string}
 */
export const MESA_REDE_CONVITE_PREFIX = "vox.mesa-rede.convite:";

function readKey(storage, key) {
  try {
    return storage?.getItem?.(key) ?? null;
  } catch {
    return null;
  }
}

/**
 * A Mesa em rede está ligada neste aparelho?
 * @param {Storage|null} [storage] Armazenamento local (padrão `globalThis.localStorage`).
 * @returns {boolean} `true` só com a flag `"1"`.
 */
export function isMesaRedeLabEnabled(storage = globalThis.localStorage) {
  return readKey(storage, MESA_REDE_LAB_KEY) === "1";
}

/**
 * O Mestre marcou "Jogadores em outros celulares" para esta mesa neste aparelho?
 * @param {string} tableId Id da mesa.
 * @param {Storage|null} [storage] Armazenamento local (padrão `globalThis.localStorage`).
 * @returns {boolean} `true` só com a preferência gravada.
 */
export function readMesaRedeConvite(tableId, storage = globalThis.localStorage) {
  return Boolean(tableId) && readKey(storage, MESA_REDE_CONVITE_PREFIX + tableId) === "1";
}

/**
 * Grava (ou apaga) a preferência "Jogadores em outros celulares" da mesa; sem armazenamento, não faz nada.
 * @param {string} tableId Id da mesa.
 * @param {boolean} on Ligada ou desligada.
 * @param {Storage|null} [storage] Armazenamento local (padrão `globalThis.localStorage`).
 * @returns {void}
 */
export function saveMesaRedeConvite(tableId, on, storage = globalThis.localStorage) {
  if (!tableId) return;
  try {
    if (on) storage?.setItem?.(MESA_REDE_CONVITE_PREFIX + tableId, "1");
    else storage?.removeItem?.(MESA_REDE_CONVITE_PREFIX + tableId);
  } catch { /* sem armazenamento: vale só nesta aba */ }
}

const STUN_ENTRY = /^stun:[A-Za-z0-9.-]{1,253}(:\d{1,5})?$|^stun:\[[0-9A-Fa-f:]{2,45}\](:\d{1,5})?$/;

/**
 * Lista de STUN salva para a Mesa: entradas `stun:host[:porta]` separadas por vírgula ou espaço (até 4). Texto vazio é
 * "só candidatos locais"; ausente devolve `undefined` (padrão do produto); qualquer entrada inválida vira lista vazia, para
 * que erro de digitação nunca abra tráfego externo.
 * @param {Storage|null} [storage] Armazenamento local (padrão `globalThis.localStorage`).
 * @returns {Array<{urls: string}>|undefined} Servidores ICE, ou `undefined` para usar o padrão.
 */
export function readMesaRedeIce(storage = globalThis.localStorage) {
  const raw = readKey(storage, MESA_REDE_ICE_KEY);
  if (raw === null) return undefined;
  const items = String(raw).split(/[\s,]+/).filter(Boolean);
  const valid = items.length <= 4 && items.every((item) => STUN_ENTRY.test(item));
  return valid ? items.map((urls) => ({ urls })) : [];
}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** Protocolo `ws:`/`wss:` com host e sem credenciais, consulta ou fragmento; `ws:` (sem TLS) só em endereço local. */
function isAllowedNodeUrl(url) {
  if (url.protocol !== "ws:" && url.protocol !== "wss:") return false;
  if (!url.hostname || url.username || url.password || url.search || url.hash) return false;
  return url.protocol === "wss:" || LOCAL_HOSTS.has(url.hostname);
}

/**
 * Endereço do nó de sinalização salvo para a Mesa, validado e normalizado: `wss:` (ou `ws:` só em localhost, 127.0.0.1 e
 * [::1]), com host, sem usuário, senha, `?` nem `#` (tokens) e sem barra invertida ou caracteres de controle.
 * @param {Storage|null} [storage] Armazenamento local (padrão `globalThis.localStorage`).
 * @returns {string} `href` normalizado ou texto vazio.
 */
export function readMesaRedeUrl(storage = globalThis.localStorage) {
  return normalizeNodeUrl(readKey(storage, MESA_REDE_URL_KEY));
}

/** Valida e normaliza um endereço de nó (as regras de {@link readMesaRedeUrl}); inválido vira texto vazio. */
function normalizeNodeUrl(value) {
  const raw = String(value || "").trim();
  if (!raw || raw.length > 512 || /[\\?#\s\x00-\x1f]|%00/i.test(raw)) return "";
  try {
    const url = new URL(raw);
    return isAllowedNodeUrl(url) ? url.href : "";
  } catch {
    return "";
  }
}

/**
 * Endereço do nó para a Mesa aberta pelo convite: o primeiro válido de `getSignalingCandidates`, que lê o
 * `config/signaling.json` publicado e respeita o endereço próprio que a pessoa configurou na Rede. Falhou, texto vazio.
 */
async function signalingJsonUrl(opts) {
  try {
    const mod = await (opts.loadSignalingConfig || loadSignalingConfigModule)();
    const candidates = mod.getSignalingCandidates(await mod.loadSignalingConfig());
    return candidates.map(normalizeNodeUrl).find(Boolean) || "";
  } catch (err) {
    globalThis.voxUpdate?.explain(err);
    return "";
  }
}

/**
 * Estados de elo que não voltam sozinhos: o canal não abriu no prazo (`timeout`), caiu sem nunca ter aberto (`failed`,
 * o ICE que falha antes do prazo no 4G sem TURN), ou não havia vaga (`link_limit`).
 */
const LINK_GAVE_UP = new Set(["timeout", "failed", "link_limit"]);

/**
 * Prazo, em ms, para o Mestre aparecer no nó depois que o jogador se registrou e o espera (`waiting_peer`). Vencido, a
 * tela diz que o Mestre não está na mesa e oferece "Tentar de novo"; o Mestre que chega depois ainda liga sozinho.
 * @type {number}
 */
export const VTT_WAITING_PEER_TIMEOUT_MS = 90_000;

/** Resumo de quem inicia, com o nó aberto, na flag de laboratório sem a marca (como antes): aberto, esperando ou ligando. */
function labInitiatorStatus(states) {
  if (states.includes("open")) return "open";
  return states.includes("waiting_peer") ? "waiting_peer" : "connecting";
}

/** Resumo de quem inicia, com o nó aberto: aberto, desistido (todos os elos esgotados), Mestre ausente além do prazo, esperando ou ligando. */
function initiatorStatus(states, absent) {
  if (states.includes("open")) return "open";
  if (states.length > 0 && states.every((s) => LINK_GAVE_UP.has(s))) return "unreachable";
  if (!states.includes("waiting_peer")) return "connecting";
  return absent ? "gm_absent" : "waiting_peer";
}

/** Nó fora (`closed` depois de aberto, ou `error`): com um elo aberto a mesa segue ligada; senão é erro (o do `peer_id_in_use`, se foi ele). */
function signalingDown(signaling, states, busy) {
  if (signaling === "closed" && states.includes("open")) return "signaling_lost";
  return busy ? "in_use_error" : "error";
}

/**
 * Junta o estado do nó e dos elos num estado só. Quem inicia (jogador) só está `open` com um elo aberto; o Mestre, com o nó.
 * Só na mesa do convite (`convite`): para quem inicia, `unreachable` é final (todo elo esgotou o prazo de abrir,
 * `timeout`, ou caiu sem nunca abrir, `failed`, o caso de 4G sem TURN, e nenhum tenta de novo sozinho); o nó que cai com
 * um elo aberto vira `signaling_lost` (a mesa segue; só quem chegar agora não entra), não `error`; e há `gm_absent`,
 * `in_use` e `in_use_error`. Sem `convite` (flag de laboratório), o resumo é o de antes: `error`, `connecting`,
 * `waiting_peer`, `open` ou `auth_failed`.
 * @param {{signaling: string, links: Record<string, string>, initiate: boolean, convite?: boolean, authFailed?: boolean, absent?: boolean, busy?: boolean}} parts
 *   Estados parciais. `convite`: a mesa foi aberta pelo convite em rede. `authFailed`: o Mestre não provou a chave da
 *   mesa (só jogador). `absent`: a espera pelo Mestre passou de {@link VTT_WAITING_PEER_TIMEOUT_MS}. `busy`: o nó
 *   respondeu `peer_id_in_use` (a sinalização emite `busy`).
 * @returns {"connecting"|"waiting_peer"|"gm_absent"|"open"|"unreachable"|"signaling_lost"|"in_use"|"in_use_error"|"error"|"auth_failed"} Estado resumido.
 */
export function summarizeConnection(parts) {
  const states = Object.values(parts.links || {});
  const convite = Boolean(parts.convite);
  if (convite && parts.signaling === "busy") return "in_use";
  if (parts.signaling === "error" || parts.signaling === "closed") return convite ? signalingDown(parts.signaling, states, parts.busy) : "error";
  if (parts.signaling !== "open") return "connecting";
  if (parts.initiate && parts.authFailed) return "auth_failed";
  if (!parts.initiate) return "open";
  return convite ? initiatorStatus(states, parts.absent) : labInitiatorStatus(states);
}

const TEXTS = {
  connecting: "Conectando à Mesa pela rede…",
  waiting_peer: "Aguardando o Mestre entrar na Mesa…",
  gm_absent: "O Mestre ainda não abriu a mesa. Você entra sozinho assim que ele abrir; não precisa fazer nada.",
  open: "Conectado à Mesa pela rede.",
  signaling_lost: "Mesa ligada. O servidor de encontro caiu: quem chegar agora não consegue entrar.",
  unreachable: "Não deu para ligar ao celular do Mestre. Confiram se estão no mesmo Wi-Fi e tentem de novo.",
  in_use: "Sua conexão anterior ainda está no servidor; tentando de novo…",
  in_use_error: "Sua conexão anterior ainda está no servidor. Espere alguns minutos e toque em Tentar de novo.",
  error: "Sem conexão com o servidor de encontro. A Mesa pela rede não está disponível.",
  auth_failed: "Não foi possível confirmar que este é o Mestre da Mesa.",
};
const FALLBACK_TEXT = "Mesa pela rede indisponível neste aparelho; usando a mesma origem (outra aba).";
/** Mesa aberta pelo convite em rede, ligando: o nó pode estar acordando (prazo de 60 s). O laboratório segue com 10 s e o texto de antes. */
const CONVITE_CONNECTING_TEXT = "Conectando à mesa pela rede… Na primeira vez do dia pode levar até 1 minuto.";
/** Mesa aberta pelo convite em rede que não ligou: texto simples e com ação, sem jargão. */
const CONVITE_ERROR_TEXT = "Não deu para ligar à mesa pela internet. Confira a conexão e toque em Tentar de novo.";
/** Um arquivo da rede da mesa não carregou depois da troca de versão do app (`boot-sw.js`): a internet não tem culpa. */
const NEW_VERSION_TEXT = "Há uma versão nova da Vox. Atualize para ligar a mesa pela internet.";
const OFFLINE_TEXT = "Você está sem internet. A mesa em outros celulares precisa de internet para começar.";
/** A mesa ligada caiu (troca de Wi-Fi para 4G, sinal fraco) e a volta automática está marcada. */
const RECONNECTING_TEXT = "A conexão caiu. A mesa está tentando voltar sozinha; você não precisa fazer nada.";
const RECONNECTING_OFFLINE_TEXT = "Você está sem internet. A mesa está tentando voltar sozinha e volta quando a internet voltar.";
/** Estados de rede que já desistiram e não voltam sozinhos: a tela oferece "Tentar de novo". */
const RETRY_STATUSES = new Set(["error", "unreachable", "gm_absent", "in_use_error"]);

/**
 * A rede da mesa do convite desistiu (nó fora do ar, sem internet, elo que não abriu, Mestre ausente além do prazo,
 * conexão anterior presa no nó) e só volta com "Tentar de novo"? A sinalização que caiu com a mesa ligada
 * (`signaling_lost`) não conta: o botão refaria a ligação e derrubaria quem já está jogando. A flag de laboratório sem a
 * marca não tem esse botão, como antes.
 * @param {{transport?: string, status?: string, convite?: boolean}|null|undefined} conn Estado de conexão da sessão.
 * @returns {boolean} `true` em `error`, `unreachable`, `gm_absent` ou `in_use_error` pela rede, na mesa do convite.
 */
export function connectionNeedsRetry(conn) {
  return conn?.transport === "rede" && Boolean(conn.convite) && RETRY_STATUSES.has(conn.status);
}

/** Texto da rede; na mesa do convite, ligando, sem internet ou sem o nó, a tela diz o que esperar ou o que fazer. */
function redeText(conn) {
  if (!conn.convite) return TEXTS[conn.status] || "";
  if (conn.reconnecting) return globalThis.navigator?.onLine === false ? RECONNECTING_OFFLINE_TEXT : RECONNECTING_TEXT;
  if (conn.status === "connecting") return CONVITE_CONNECTING_TEXT;
  if (RETRY_STATUSES.has(conn.status) && globalThis.navigator?.onLine === false) return OFFLINE_TEXT;
  if (conn.status === "error" && globalThis.voxUpdate?.blocked) return NEW_VERSION_TEXT;
  return conn.status === "error" ? CONVITE_ERROR_TEXT : TEXTS[conn.status] || "";
}

/**
 * Texto leigo do estado da conexão.
 * @param {{transport?: string, status?: string, fallback?: boolean, convite?: boolean}|undefined} conn Estado de conexão
 *   da sessão (`convite`: a mesa foi aberta pelo convite em rede, com texto próprio para o "ligando", para a falha e para quem está sem internet).
 * @returns {string} Texto, ou vazio quando não há o que dizer.
 */
export function connectionText(conn) {
  if (conn?.transport === "mesma_origem") return conn.fallback ? FALLBACK_TEXT : "";
  return conn?.transport === "rede" ? redeText(conn) : "";
}

/** "Tentar de novo" da rede (alvo de 44 px do `.dungeon-btn`): refaz a ligação, recriando a sinalização. */
const RETRY_BUTTON = `<button type="button" class="dungeon-btn" data-dungeon="hud-op" data-hud-op="mesa-rede-retry">Tentar de novo</button>`;

/**
 * Bloco de estado da conexão (região `aria-live` educada); vazio quando a Mesa usa só a mesma origem sem queda.
 * O jogador que ainda não recebeu o primeiro estado do Mestre vê "Conectando à mesa do Mestre…". Rede que desistiu
 * ({@link connectionNeedsRetry}) leva o botão "Tentar de novo", fora da região viva.
 * @param {object} state Estado da sessão (`vttConnection`, `joinMode`, `syncStatus`).
 * @returns {string} HTML.
 */
export function renderVttConnection(state) {
  const conn = state?.vttConnection;
  const waiting = state?.joinMode === "p2p_player" && state.syncStatus === "conectando";
  const text = connectionText(conn) || (waiting ? "Conectando à mesa do Mestre…" : "");
  if (!text) return "";
  const kind = conn?.transport === "rede" ? conn.status : waiting ? "connecting" : "fallback";
  return `<p class="dungeon-vtt-connection is-${kind}" role="status" aria-live="polite">${text}</p>${connectionNeedsRetry(conn) ? RETRY_BUTTON : ""}`;
}

function broadcastResult(opts, fallback) {
  const make = opts.createBroadcast || createBroadcastChannelTransport;
  if (typeof (opts.BroadcastChannelImpl !== undefined ? opts.BroadcastChannelImpl : globalThis.BroadcastChannel) !== "function") return null;
  opts.onConnection?.({ transport: "mesma_origem", status: "open", fallback });
  return { kind: "mesma_origem", transport: make(opts.tableId, opts.peerId), fallback };
}

/**
 * A rede não montou. Na mesa do convite, a tela diz que não ligou pela internet (estado `error`, com "Tentar de novo"),
 * nunca "outra aba"; o transporte por baixo é o local só para a mesa seguir de pé. Com a flag, cai na mesma origem.
 */
function networkFallback(opts) {
  if (!opts.rede) return broadcastResult(opts, true);
  const result = broadcastResult({ ...opts, onConnection: null }, true);
  if (result) opts.onConnection?.({ transport: "rede", status: "error", convite: true });
  return result;
}

/** `closed` do elo: o que esgotou o prazo segue `timeout`; o que caiu sem nunca ter aberto vira `failed` (desistência). */
function closedState(parts, id) {
  if (LINK_GAVE_UP.has(parts.links[id])) return parts.links[id];
  return parts.opened.has(id) ? "closed" : "failed";
}

/**
 * Ouvinte dos elos: guarda o estado de cada um e se o elo atual já abriu. Elo novo (`connecting`/`waiting_peer`) zera a
 * marca; elo que cai sem nunca ter aberto não volta sozinho (o transporte só reoferta o que já abriu) e conta como desistência.
 */
function linkListener(parts, publish) {
  return (id, s) => {
    if (s === "open") parts.opened.add(id);
    else if (s === "connecting" || s === "waiting_peer") parts.opened.delete(id);
    parts.links[id] = s === "closed" ? closedState(parts, id) : s;
    if (s === "auth_failed") parts.authFailed = true;
    publish();
  };
}

/** Estado da sinalização: `busy` (`peer_id_in_use`) fica marcado até o registro passar, para o erro final dizer o motivo. */
function signalingListener(parts, publish) {
  return (s) => {
    if (s === "busy") parts.busy = true;
    else if (s === "open") parts.busy = false;
    parts.signaling = s;
    publish();
  };
}

function unrefTimeout(fn, ms) {
  const timer = setTimeout(fn, ms);
  timer?.unref?.();
  return timer;
}

/**
 * Prazo da espera pelo Mestre: armado quando o resumo vira `waiting_peer`, desarmado quando sai dele. Vencido, marca
 * `parts.absent` e republica (`gm_absent`).
 */
function absenceWatch(parts, opts, republish) {
  const schedule = opts.schedule || unrefTimeout;
  const cancel = opts.cancel || clearTimeout;
  let timer = null;
  const stop = () => { if (timer) cancel(timer); timer = null; };
  const update = (status) => {
    if (status !== "waiting_peer") return stop();
    if (!timer) timer = schedule(() => { timer = null; parts.absent = true; republish(); }, VTT_WAITING_PEER_TIMEOUT_MS);
    return undefined;
  };
  return { update, stop };
}

/** O Mestre apareceu no nó: o transporte já reofertou; o elo que o esperava passa a "ligando" e o prazo da ausência some. */
function peerJoinedListener(parts, publish) {
  return (id) => {
    if (parts.links[id] !== "waiting_peer") return;
    parts.links[id] = "connecting";
    parts.absent = false;
    publish();
  };
}

/** Opções da sinalização: a Mesa aberta pelo convite em rede acorda o nó antes do socket e espera até 60 s (`wake`). */
function signalingOptions(opts, url, onStatus) {
  const wake = Boolean(opts.rede);
  return { url, peerId: opts.peerId, WebSocketImpl: opts.WebSocketImpl, onStatus, wake, fetchImpl: opts.fetchImpl, schedule: opts.schedule, cancel: opts.cancel };
}

/** Cria sinalização e transporte; se o transporte não nascer, fecha a sinalização (e o que existir) antes de repassar o erro. */
function openNetwork(opts, url, { rtc, sig, onSignaling, onLink, onAbort }) {
  const signaling = sig.createVttSignalingClient(signalingOptions(opts, url, onSignaling));
  try {
    const transport = rtc.createRtcVttTransport({ peerId: opts.peerId, initiate: opts.initiate, signaling, createPeerConnection: opts.createPeerConnection, iceServers: opts.iceServers, auth: { keypair: opts.keypair }, onStatus: onLink });
    return { signaling, transport };
  } catch (err) {
    onAbort();
    signaling.close();
    throw err;
  }
}

/** Sem prazo da espera pelo Mestre: a flag de laboratório sem a marca, como antes. */
const NO_WATCH = { update() {}, stop() {} };
/** Sem volta automática: a flag de laboratório, e quem não passou o `reconnect`. */
const NO_DROP_WATCH = { update() {}, stop() {}, pending: () => false };

/** Primeira espera (ms) da volta automática da mesa que caiu; dobra a cada tentativa seguida até {@link VTT_RECONNECT_MAX_MS}. */
export const VTT_RECONNECT_BASE_MS = 2_000;
/** Teto (ms) da espera entre as voltas automáticas. */
export const VTT_RECONNECT_MAX_MS = 30_000;
/** Desistências que a volta automática trata (o Mestre ausente não: quando ele chega, o elo liga sozinho). */
const DROP_RETRY = new Set(["error", "unreachable", "in_use_error"]);

/**
 * Estado da volta automática de uma mesa, o mesmo entre as tentativas (a espera cresce e a marca de "já esteve ligada"
 * fica): na mesa do convite que já abriu e caiu (troca de Wi-Fi para 4G, sinal fraco), refaz a entrada inteira sozinha.
 * @param {object} state Estado da sessão (guarda em `_redeVolta`).
 * @param {string} tableId Mesa do convite.
 * @param {{run: Function, schedule?: Function, cancel?: Function}} opts `run` refaz a entrada; relógio (testes).
 * @returns {{tableId: string, tries: number, armed: boolean, run: Function, schedule?: Function, cancel?: Function}} Estado da volta.
 */
export function redeReturnFor(state, tableId, opts) {
  const back = state._redeVolta?.tableId === tableId ? state._redeVolta : { tableId, tries: 0, armed: false };
  state._redeVolta = Object.assign(back, { run: opts.run, schedule: opts.schedule, cancel: opts.cancel });
  return back;
}

/**
 * Volta automática: a mesa que abriu fica marcada; se depois cair numa desistência ({@link DROP_RETRY}), agenda a nova
 * entrada com espera crescente. Voltar a internet (`online`) adianta a tentativa. `stop()` (mesa fechada) cancela.
 */
function dropWatch(back) {
  const schedule = back.schedule || unrefTimeout;
  const cancel = back.cancel || clearTimeout;
  let timer = null;
  const stop = () => {
    if (timer) cancel(timer);
    timer = null;
    globalThis.removeEventListener?.("online", now);
  };
  function now() { if (timer) { stop(); back.run(); } }
  const update = (status) => {
    if (status === "open" || status === "signaling_lost") {
      Object.assign(back, { armed: true, tries: 0 });
      return stop();
    }
    if (!back.armed || !DROP_RETRY.has(status) || timer) return undefined;
    timer = schedule(now, Math.min(VTT_RECONNECT_BASE_MS * 2 ** back.tries, VTT_RECONNECT_MAX_MS));
    back.tries += 1;
    return globalThis.addEventListener?.("online", now);
  };
  return { update, stop, pending: () => timer !== null };
}

/**
 * Publicador do estado resumido; na mesa do convite, também arma e desarma o prazo da espera pelo Mestre e a volta
 * automática depois da queda ({@link dropWatch}). `stop()` cala os três.
 */
function connectionPublisher(opts, parts) {
  let live = true;
  const watch = opts.rede ? absenceWatch(parts, opts, () => publish()) : NO_WATCH;
  const back = opts.rede && opts.reconnect ? dropWatch(opts.reconnect) : NO_DROP_WATCH;
  function publish() {
    if (!live) return;
    const status = summarizeConnection(parts);
    watch.update(status);
    back.update(status);
    opts.onConnection?.({ transport: "rede", status, convite: Boolean(opts.rede), reconnecting: back.pending() });
  }
  return { publish, stop: () => { live = false; watch.stop(); back.stop(); } };
}

async function buildNetwork(opts, url) {
  const [rtc, sig] = await Promise.all([(opts.loadRtc || loadRtcVttTransport)(), (opts.loadSignaling || loadVttSignalingClient)()]);
  const parts = { signaling: "connecting", links: {}, opened: new Set(), initiate: Boolean(opts.initiate), convite: Boolean(opts.rede) };
  const out = connectionPublisher(opts, parts);
  const hooks = { rtc, sig, onSignaling: signalingListener(parts, out.publish), onLink: linkListener(parts, out.publish), onAbort: out.stop };
  const net = openNetwork(opts, url, hooks);
  if (opts.rede) net.signaling.onPeerJoined?.(peerJoinedListener(parts, out.publish));
  out.publish();
  const close = () => { out.stop(); net.transport.close(); net.signaling.close(); };
  return { kind: "rede", transport: Object.assign(Object.create(net.transport), { close }), fallback: false };
}

/**
 * Escolhe e monta o transporte da Mesa. Usa a rede com `rede` (convite marcado; endereço de `vox.lab.mesa-rede.url` ou,
 * sem ele, do `config/signaling.json`) ou com a flag de laboratório e o endereço salvo; sem nenhum dos dois usa
 * `BroadcastChannel`, e também quando a rede falha ao montar (com `rede`, a tela diz que a rede não ligou, nunca "outra
 * aba"). `onConnection` recebe `{transport, status, fallback, convite}` a cada mudança.
 * @param {object} opts Opções.
 * @param {string} opts.tableId Id da mesa (sala do `BroadcastChannel`).
 * @param {string} opts.peerId `routeId` local.
 * @param {boolean} opts.initiate `true` no jogador (oferta), `false` no Mestre.
 * @param {{privateKey: CryptoKey, publicJwk: object, routeId: string}} [opts.keypair] Par de chaves da mesa: prova de posse no canal; sem ele a rede não abre e cai na mesma origem.
 * @param {boolean} [opts.rede] A mesa foi aberta em rede pelo convite ("Jogadores em outros celulares"): liga a rede sem
 *   a flag, só para esta mesa, e acorda o nó com prazo de 60 s.
 * @param {Storage|null} [opts.storage] Onde ler a flag e o endereço (padrão `localStorage`).
 * @param {(conn: object) => void} [opts.onConnection] Ouvinte do estado de conexão.
 * @param {Function} [opts.loadRtc] Carregador do transporte de rede (testes).
 * @param {Function} [opts.loadSignaling] Carregador da sinalização (testes).
 * @param {typeof WebSocket} [opts.WebSocketImpl] WebSocket (testes).
 * @param {Array} [opts.iceServers] Servidores ICE (testes); padrão: `readMesaRedeIce`.
 * @param {Function} [opts.createPeerConnection] Fábrica de `RTCPeerConnection` (testes).
 * @param {Function} [opts.createBroadcast] Fábrica do transporte local (testes).
 * @param {Function} [opts.loadSignalingConfig] Carregador da configuração da sinalização (testes); padrão {@link loadSignalingConfigModule}.
 * @param {typeof fetch} [opts.fetchImpl] `fetch` que acorda o nó (testes).
 * @param {Function} [opts.schedule] Agendador do prazo da sinalização (testes); padrão `setTimeout`.
 * @param {Function} [opts.cancel] Cancela o prazo (testes); padrão `clearTimeout`.
 * @returns {Promise<{kind: "rede"|"mesma_origem", transport: object, fallback: boolean}|null>} Escolha; `null` sem nenhum transporte possível.
 */
export async function chooseVttTransport(opts) {
  const storage = opts.storage ?? globalThis.localStorage;
  if (!opts.rede && !isMesaRedeLabEnabled(storage)) return broadcastResult(opts, false);
  const url = readMesaRedeUrl(storage) || (opts.rede ? await signalingJsonUrl(opts) : "");
  if (!url || !opts.keypair) return networkFallback(opts);
  try {
    return await buildNetwork({ ...opts, iceServers: opts.iceServers ?? readMesaRedeIce(storage) }, url);
  } catch (err) {
    globalThis.voxUpdate?.explain(err);
    return networkFallback(opts);
  }
}
