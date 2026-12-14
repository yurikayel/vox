/**
 * @file Escolha do transporte da Mesa (SUB-08, fatia 2c): `BroadcastChannel` (mesma origem, o padrão) ou rede
 * (WebRTC + sinalização). A rede liga de dois jeitos: pelo convite marcado "Jogadores em outros celulares" (marca
 * `&r=1` no link; o endereço do nó vem do `config/signaling.json` publicado, o mesmo da Praça, e o nó é acordado com
 * prazo de 60 s), ou pela flag de laboratório `vox.lab.mesa-rede` com o endereço em `vox.lab.mesa-rede.url`, que
 * continua valendo para teste. Qualquer falha ao montar a rede cai para `BroadcastChannel`, dizendo o motivo na tela. O
 * transporte de rede, a sinalização e a configuração carregam sob demanda (`import()`), fora do shell. Também resume o
 * estado da conexão (`connecting`, `waiting_peer`, `open`, `error`) e o desenha com texto acessível (`aria-live`).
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
  } catch {
    return "";
  }
}

/**
 * Junta o estado do nó e dos elos num estado só. Quem inicia (jogador) só está `open` com um elo aberto; o Mestre, com o nó.
 * @param {{signaling: string, links: Record<string, string>, initiate: boolean, authFailed?: boolean}} parts Estados parciais (`authFailed`: o Mestre não provou a chave da mesa; vale só para o jogador).
 * @returns {"connecting"|"waiting_peer"|"open"|"error"|"auth_failed"} Estado resumido.
 */
export function summarizeConnection({ signaling, links, initiate, authFailed = false }) {
  if (signaling === "error" || signaling === "closed") return "error";
  if (signaling !== "open") return "connecting";
  if (initiate && authFailed) return "auth_failed";
  const states = Object.values(links);
  if (!initiate || states.includes("open")) return "open";
  return states.includes("waiting_peer") ? "waiting_peer" : "connecting";
}

const TEXTS = {
  connecting: "Conectando à mesa pela rede… Na primeira vez do dia pode levar até 1 minuto.",
  waiting_peer: "Aguardando o Mestre entrar na Mesa…",
  open: "Conectado à Mesa pela rede.",
  error: "Sem conexão com o nó de sinalização. A Mesa pela rede não está disponível.",
  auth_failed: "Não foi possível confirmar que este é o Mestre da Mesa.",
};
const FALLBACK_TEXT = "Mesa pela rede indisponível neste aparelho; usando a mesma origem (outra aba).";

/**
 * Texto leigo do estado da conexão.
 * @param {{transport?: string, status?: string, fallback?: boolean}|undefined} conn Estado de conexão da sessão.
 * @returns {string} Texto, ou vazio quando não há o que dizer.
 */
export function connectionText(conn) {
  if (conn?.transport === "mesma_origem") return conn.fallback ? FALLBACK_TEXT : "";
  return conn?.transport === "rede" ? TEXTS[conn.status] || "" : "";
}

/**
 * Bloco de estado da conexão (região `aria-live` educada); vazio quando a Mesa usa só a mesma origem sem queda.
 * O jogador que ainda não recebeu o primeiro estado do Mestre vê "Conectando à mesa do Mestre…".
 * @param {object} state Estado da sessão (`vttConnection`, `joinMode`, `syncStatus`).
 * @returns {string} HTML.
 */
export function renderVttConnection(state) {
  const conn = state?.vttConnection;
  const waiting = state?.joinMode === "p2p_player" && state.syncStatus === "conectando";
  const text = connectionText(conn) || (waiting ? "Conectando à mesa do Mestre…" : "");
  if (!text) return "";
  const kind = conn?.transport === "rede" ? conn.status : waiting ? "connecting" : "fallback";
  return `<p class="dungeon-vtt-connection is-${kind}" role="status" aria-live="polite">${text}</p>`;
}

function broadcastResult(opts, fallback) {
  const make = opts.createBroadcast || createBroadcastChannelTransport;
  if (typeof (opts.BroadcastChannelImpl !== undefined ? opts.BroadcastChannelImpl : globalThis.BroadcastChannel) !== "function") return null;
  opts.onConnection?.({ transport: "mesma_origem", status: "open", fallback });
  return { kind: "mesma_origem", transport: make(opts.tableId, opts.peerId), fallback };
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

async function buildNetwork(opts, url) {
  const [rtc, sig] = await Promise.all([(opts.loadRtc || loadRtcVttTransport)(), (opts.loadSignaling || loadVttSignalingClient)()]);
  const parts = { signaling: "connecting", links: {}, initiate: Boolean(opts.initiate) };
  let live = true;
  const publish = () => { if (live) opts.onConnection?.({ transport: "rede", status: summarizeConnection(parts) }); };
  const hooks = { rtc, sig, onSignaling: (s) => { parts.signaling = s; publish(); }, onLink: (id, s) => { parts.links[id] = s; if (s === "auth_failed") parts.authFailed = true; publish(); }, onAbort: () => { live = false; } };
  const net = openNetwork(opts, url, hooks);
  publish();
  const close = () => { live = false; net.transport.close(); net.signaling.close(); };
  return { kind: "rede", transport: Object.assign(Object.create(net.transport), { close }), fallback: false };
}

/**
 * Escolhe e monta o transporte da Mesa. Usa a rede com `rede` (convite marcado; endereço de `vox.lab.mesa-rede.url` ou,
 * sem ele, do `config/signaling.json`) ou com a flag de laboratório e o endereço salvo; sem nenhum dos dois usa
 * `BroadcastChannel`, e também quando a rede falha ao montar. `onConnection` recebe `{transport, status, fallback}` a cada mudança.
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
  if (!url || !opts.keypair) return broadcastResult(opts, true);
  try {
    return await buildNetwork({ ...opts, iceServers: opts.iceServers ?? readMesaRedeIce(storage) }, url);
  } catch {
    return broadcastResult(opts, true);
  }
}
