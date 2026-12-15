/**
 * @file Guarda de WebSocket dos testes E2E no Chromium (PM-99).
 * O `context.route` do Playwright não pega WebSocket: sem esta guarda, a página abre relays Nostr públicos de verdade.
 * Aqui todo WebSocket que não é de loopback passa por `context.routeWebSocket`: o endereço listado em `bridges`
 * vira ponte para um servidor local (o relay Nostr efêmero do teste) e o resto é recusado.
 */

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);

/**
 * Normaliza um endereço WebSocket para comparar (`wss://x` e `wss://x/` são o mesmo).
 * @param {string|URL} url Endereço.
 * @returns {string} Endereço normalizado, ou "" se não for URL válida.
 */
export function normalizeWsUrl(url) {
  try {
    return new URL(String(url)).href;
  } catch {
    return "";
  }
}

/**
 * Diz se o WebSocket vai para a própria máquina (fica de fora da guarda).
 * @param {string|URL} url Endereço do WebSocket.
 * @returns {boolean} `true` para 127.0.0.1, localhost e [::1].
 */
export function isLoopbackWsUrl(url) {
  try {
    return LOOPBACK_HOSTS.has(new URL(String(url)).hostname);
  } catch {
    return false;
  }
}

/**
 * Liga o WebSocket da página a um servidor local, nos dois sentidos, guardando o que a página mandar antes de abrir.
 * @param {any} route `WebSocketRoute` do Playwright.
 * @param {string} localUrl Endereço `ws://` local de destino.
 * @returns {void}
 */
export function bridgeWebSocket(route, localUrl) {
  const upstream = new WebSocket(localUrl);
  const queue = [];
  upstream.addEventListener("open", () => {
    for (const msg of queue.splice(0)) upstream.send(msg);
  });
  upstream.addEventListener("message", (ev) => route.send(String(ev.data)));
  upstream.addEventListener("close", () => void route.close().catch(() => {}));
  upstream.addEventListener("error", () => {});
  route.onMessage((msg) => (upstream.readyState === WebSocket.OPEN ? upstream.send(msg) : queue.push(msg)));
  route.onClose(() => upstream.close());
}

/**
 * Prende os WebSockets externos do contexto: ponte para os endereços em `bridges`, recusa para o resto.
 * @param {any} context Contexto do navegador.
 * @param {{ bridges?: Record<string, string>, debug?: string[], externalHits?: string[] }} [opts] Pontes e coletores.
 * @returns {Promise<void>}
 */
export function guardExternalWebSockets(context, { bridges = {}, debug = [], externalHits = [] } = {}) {
  const targets = new Map(Object.entries(bridges).map(([from, to]) => [normalizeWsUrl(from), to]));
  return context.routeWebSocket((url) => !isLoopbackWsUrl(url), (route) => {
    const target = targets.get(normalizeWsUrl(route.url()));
    if (target) return bridgeWebSocket(route, target);
    externalHits.push(route.url());
    debug.push(`ws-blocked:${route.url()}`);
    return route.close({ code: 1008, reason: "rede externa bloqueada no E2E" });
  });
}
