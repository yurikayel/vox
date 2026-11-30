/**
 * @file Guardião na Tomada (REV-15), peça 1: mantém a tela acesa pelo Screen Wake Lock enquanto o modo está ligado.
 * O navegador solta o bloqueio sozinho quando a aba some; este módulo o pede de novo na volta da aba. Nunca lança:
 * falta de suporte, recusa e erro viram um estado que a interface pode mostrar. Não registra nada fora do `doc` e do
 * sentinela que ele mesmo abriu, e `stop` remove o que `start` ligou.
 * @module guardian/wake-lock
 */

/** Estados possíveis do bloqueio de tela. */
export const WAKE_LOCK_STATES = Object.freeze({
  IDLE: "idle",
  HELD: "held",
  RELEASED: "released",
  DENIED: "denied",
  UNSUPPORTED: "unsupported",
});

const S = WAKE_LOCK_STATES;

/** Muda o estado e avisa quem ouve, sem deixar um aviso que lança derrubar o controlador. */
function setState(c, next) {
  if (c.state === next) return;
  c.state = next;
  try {
    c.onChange(next);
  } catch {}
}

/** A aba está à vista? Sem documento, vale que sim. */
const isVisible = (c) => c.doc?.visibilityState !== "hidden";

/** Solta um sentinela sem lançar nem deixar promessa rejeitada solta. */
function dropLock(lock) {
  try {
    void Promise.resolve(lock?.release?.()).catch(() => {});
  } catch {}
}

/** O sistema soltou o sentinela: só vale se ele ainda for o atual (um aviso tardio de um antigo é ignorado). */
function onSystemRelease(c, lock) {
  if (c.sentinel !== lock) return;
  c.sentinel = null;
  setState(c, S.RELEASED);
}

/** Pede o bloqueio ao navegador e guarda o sentinela, a menos que o modo tenha sido desligado enquanto esperava. */
async function takeLock(c) {
  const lock = await c.nav.wakeLock.request("screen");
  if (!c.on) return dropLock(lock);
  c.sentinel = lock;
  lock.addEventListener?.("release", () => onSystemRelease(c, lock));
  setState(c, S.HELD);
}

/** Tenta ter o bloqueio agora: só com o modo ligado, aba à vista, sem bloqueio preso e sem pedido em andamento. */
async function acquire(c) {
  if (!c.on || c.sentinel || c.pending || !isVisible(c)) return;
  c.pending = true;
  try {
    await takeLock(c);
  } catch {
    if (c.on) setState(c, S.DENIED);
  } finally {
    c.pending = false;
  }
}

/** Liga o modo: sem a API vira `unsupported`; com ela, escuta a volta da aba e pede o bloqueio. */
async function startKeeper(c) {
  if (c.on) return c.state;
  if (typeof c.nav?.wakeLock?.request !== "function") {
    setState(c, S.UNSUPPORTED);
    return c.state;
  }
  c.on = true;
  c.doc?.addEventListener?.("visibilitychange", c.onVisibility);
  await acquire(c);
  if (c.on && !c.sentinel && c.state === S.IDLE) setState(c, S.RELEASED);
  return c.state;
}

/** Desliga o modo: tira o listener, solta o bloqueio e volta a `idle`. */
function stopKeeper(c) {
  c.on = false;
  c.doc?.removeEventListener?.("visibilitychange", c.onVisibility);
  const lock = c.sentinel;
  c.sentinel = null;
  dropLock(lock);
  setState(c, S.IDLE);
}

/**
 * Cria o controlador do bloqueio de tela do Guardião na Tomada.
 *
 * @param {{nav?: Navigator|object, doc?: Document|object, onChange?: (state: string) => void}} [deps] Navegador e
 *   documento (padrão: os globais) e um aviso opcional de mudança de estado.
 * @returns {{start: () => Promise<string>, stop: () => void, state: () => string}} `start` liga o modo e pede o
 *   bloqueio; `stop` solta tudo e volta a `idle`; `state` diz o estado atual.
 */
export function createWakeLockKeeper({ nav = globalThis.navigator, doc = globalThis.document, onChange = () => {} } = {}) {
  const c = { nav, doc, onChange, state: S.IDLE, on: false, sentinel: null, pending: false, onVisibility: null };
  c.onVisibility = () => {
    if (isVisible(c)) void acquire(c);
  };
  return { start: () => startKeeper(c), stop: () => stopKeeper(c), state: () => c.state };
}
