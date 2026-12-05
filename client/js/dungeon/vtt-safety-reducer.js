/**
 * @file Sub-redutor do kit de segurança da mesa (MVP-29): carta X anônima, linhas e véus, pausa, silenciar e expulsar.
 * O estado guarda só contadores e listas públicas na mesa; nunca registra quem acionou a carta X.
 * @module dungeon/vtt-safety-reducer
 */

/** Máximo de linhas e véus na lista da sessão zero. */
export const MAX_SAFETY_LINES = 20;
/** Máximo de caracteres por linha ou véu. */
export const MAX_SAFETY_LINE_LEN = 120;
/** Intervalo mínimo entre duas cartas X contadas (evita inundar a mesa). */
export const XCARD_COOLDOWN_MS = 2000;

const LINE_KINDS = new Set(["linha", "veu"]);

/** Ids de rota como lista única, só texto, com teto. */
function routeList(raw) {
  return [...new Set((Array.isArray(raw) ? raw : []).map((r) => String(r || "").slice(0, 128)).filter(Boolean))].slice(0, 64);
}

/**
 * Normaliza a lista de linhas e véus: tipo válido, texto aparado, sem vazio, com teto.
 * @param {unknown} raw Lista candidata.
 * @returns {Array<{id: string, kind: "linha"|"veu", text: string}>} Lista segura.
 */
export function normalizeSafetyLines(raw) {
  const lines = [];
  for (const item of Array.isArray(raw) ? raw : []) {
    const text = String(item?.text ?? "").trim().slice(0, MAX_SAFETY_LINE_LEN);
    if (!text || !LINE_KINDS.has(item?.kind) || lines.length >= MAX_SAFETY_LINES) continue;
    lines.push({ id: `sl-${lines.length + 1}`, kind: item.kind, text });
  }
  return lines;
}

/**
 * Normaliza o bloco `safety` do documento da campanha (campo ausente vira o estado vazio).
 * @param {unknown} raw Bloco candidato.
 * @returns {{xCard: {count: number, lastTs: number}, lines: Array<object>, paused: boolean, muted: string[], expelled: string[]}} Estado seguro.
 */
export function normalizeSafetyState(raw) {
  const s = raw && typeof raw === "object" ? raw : {};
  return {
    xCard: { count: Math.max(0, Math.floor(Number(s.xCard?.count) || 0)), lastTs: Math.max(0, Number(s.xCard?.lastTs) || 0) },
    lines: normalizeSafetyLines(s.lines),
    paused: s.paused === true,
    muted: routeList(s.muted),
    expelled: routeList(s.expelled),
  };
}

/**
 * Diz se o estado de segurança deixa o autor da op agir: expulso nunca; pausada, só a carta X; silenciado não escreve na crônica.
 * @param {object} state Estado da campanha.
 * @param {object} op Operação candidata (de jogador).
 * @returns {boolean} `true` quando a op pode seguir para as demais regras.
 */
export function safetyAllowsOp(state, op) {
  const safety = state?.safety;
  if (!safety) return true;
  if ((safety.expelled || []).includes(op.actor)) return false;
  if (safety.paused && op.type !== "SAFETY_XCARD") return false;
  return !((safety.muted || []).includes(op.actor) && op.type === "CHRONICLE_APPEND");
}

function withSafety(state, patch) {
  return { ...state, safety: { ...normalizeSafetyState(state.safety), ...patch } };
}

function applyXCard(state, op) {
  const safety = normalizeSafetyState(state.safety);
  const ts = Number(op.ts) || 0;
  if (safety.xCard.count > 0 && ts - safety.xCard.lastTs < XCARD_COOLDOWN_MS) return state;
  return withSafety(state, { xCard: { count: safety.xCard.count + 1, lastTs: ts } });
}

function applyLinesSet(state, op) {
  return withSafety(state, { lines: normalizeSafetyLines(op.payload?.lines) });
}

function applyPauseSet(state, op) {
  return withSafety(state, { paused: op.payload?.paused === true });
}

function applyMuteSet(state, op) {
  const target = String(op.payload?.routeId || "");
  if (!target || target === state.gmRouteId) return state;
  const rest = normalizeSafetyState(state.safety).muted.filter((r) => r !== target);
  return withSafety(state, { muted: op.payload?.muted === false ? rest : routeList([...rest, target]) });
}

function applyExpel(state, op) {
  const target = String(op.payload?.routeId || "");
  if (!target || target === state.gmRouteId) return state;
  const safety = normalizeSafetyState(state.safety);
  return withSafety(state, { expelled: routeList([...safety.expelled, target]), muted: safety.muted.filter((r) => r !== target) });
}

/** Ops do kit de segurança. Só `SAFETY_XCARD` é livre para jogador; as demais são do Mestre (`GM_ONLY_OPS` no redutor). */
export const SAFETY_OP_HANDLERS = {
  SAFETY_XCARD: applyXCard,
  SAFETY_LINES_SET: applyLinesSet,
  SAFETY_PAUSE_SET: applyPauseSet,
  SAFETY_MUTE_SET: applyMuteSet,
  SAFETY_EXPEL: applyExpel,
};
