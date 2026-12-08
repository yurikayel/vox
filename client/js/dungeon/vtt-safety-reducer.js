/**
 * @file Sub-redutor do kit de segurança da mesa (MVP-29): carta X, linhas e véus, pausa, silenciar, expulsar e a
 * admissão manual (porta fechada): depois da primeira expulsão, ou desde o início na mesa aberta com a faixa 13+ ligada,
 * só age na mesa quem o Mestre deixou entrar (`safety.admitted`).
 * O estado guarda só contadores e listas públicas na mesa; não registra quem acionou a carta X (a op assinada ainda leva o autor na rede).
 * @module dungeon/vtt-safety-reducer
 */

/** Máximo de linhas e véus na lista da sessão zero. */
export const MAX_SAFETY_LINES = 20;
/** Máximo de caracteres por linha ou véu. */
export const MAX_SAFETY_LINE_LEN = 120;
/** Ops de texto livre que o silenciado não envia (crônica, notas e ações de ficha). */
const MUTED_TEXT_OPS = new Set(["CHRONICLE_APPEND", "NOTE_UPSERT", "SHEET_ACTION_UPSERT"]);

const LINE_KINDS = new Set(["linha", "veu"]);

/** Teto de cada lista de rotas do bloco `safety`. Cada aba nova de jogador é uma rota nova, então o teto é por campanha. */
export const MAX_SAFETY_ROUTES = 256;

/** Ids de rota como lista única, só texto, com teto; passado o teto saem os mais antigos, nunca a entrada mais nova. */
function routeList(raw) {
  return [...new Set((Array.isArray(raw) ? raw : []).map((r) => String(r || "").slice(0, 128)).filter(Boolean))].slice(-MAX_SAFETY_ROUTES);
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
 * @returns {{xCard: {count: number}, lines: Array<object>, paused: boolean, muted: string[], expelled: string[], admission: "auto"|"manual", admitted: string[], refused: string[]}} Estado seguro.
 */
export function normalizeSafetyState(raw) {
  const s = raw && typeof raw === "object" ? raw : {};
  return {
    xCard: { count: Math.max(0, Math.floor(Number(s.xCard?.count) || 0)) },
    lines: normalizeSafetyLines(s.lines),
    paused: s.paused === true,
    muted: routeList(s.muted),
    expelled: routeList(s.expelled),
    admission: s.admission === "manual" ? "manual" : "auto",
    admitted: routeList(s.admitted),
    refused: routeList(s.refused),
  };
}

/**
 * Diz se esse `routeId` pode estar na mesa: o Mestre sempre; com a admissão automática, qualquer um que não foi
 * expulso; com a admissão manual, só quem está em `safety.admitted` (lista do documento, que sobrevive ao F5).
 * @param {object|null|undefined} campaign Documento da campanha.
 * @param {string} routeId Rota do par.
 * @returns {boolean} `true` quando o par foi admitido (ou a porta está aberta).
 */
export function isTableAdmittedIn(campaign, routeId) {
  const safety = campaign?.safety;
  if (safety?.admission !== "manual" || (routeId && routeId === campaign?.gmRouteId)) return true;
  return (safety.admitted || []).includes(routeId);
}

/**
 * Diz se o estado de segurança deixa o autor da op agir: expulso e não admitido nunca; pausada, só a carta X; silenciado não escreve na crônica.
 * @param {object} state Estado da campanha.
 * @param {object} op Operação candidata (de jogador).
 * @returns {boolean} `true` quando a op pode seguir para as demais regras.
 */
export function safetyAllowsOp(state, op) {
  const safety = state?.safety;
  if (!safety) return true;
  if ((safety.expelled || []).includes(op.actor) || !isTableAdmittedIn(state, op.actor)) return false;
  if (safety.paused && op.type !== "SAFETY_XCARD") return false;
  return !((safety.muted || []).includes(op.actor) && MUTED_TEXT_OPS.has(op.type));
}

function withSafety(state, patch) {
  return { ...state, safety: { ...normalizeSafetyState(state.safety), ...patch } };
}

/** Sem relógio na op: o `ts` é escolhido por quem envia e não vale como prova de tempo. O freio de inundação fica no botão. */
function applyXCard(state) {
  return withSafety(state, { xCard: { count: normalizeSafetyState(state.safety).xCard.count + 1 } });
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

/**
 * Fecha a porta: liga a admissão manual. Na virada, a lista de admitidos nasce de quem o documento já registrou na
 * mesa (`fairplay.admitted`, uma entrada por `FAIRPLAY_ADMIT`), nunca da memória do Mestre, que o F5 esvazia.
 */
function closedDoor(state, safety, expelled = safety.expelled) {
  const base = safety.admission === "manual" ? safety.admitted : Object.keys(state.fairplay?.admitted || {});
  return { admission: "manual", admitted: routeList(base.filter((r) => !expelled.includes(r))) };
}

function applyExpel(state, op) {
  const target = String(op.payload?.routeId || "");
  if (!target || target === state.gmRouteId) return state;
  const safety = normalizeSafetyState(state.safety);
  const expelled = routeList([...safety.expelled, target]);
  return withSafety(state, { expelled, muted: safety.muted.filter((r) => r !== target), ...closedDoor(state, safety, expelled) });
}

/** `SAFETY_ADMISSION_SET`: só fecha a porta (`manual`); reabrir não existe, para uma expulsão não ser desfeita por engano. */
function applyAdmissionSet(state, op) {
  if (op.payload?.admission !== "manual") return state;
  return withSafety(state, closedDoor(state, normalizeSafetyState(state.safety)));
}

/** `SAFETY_ADMIT`: o Mestre deixa entrar. Expulso não é readmitido; quem entra sai da lista de recusados. */
function applyAdmit(state, op) {
  const target = String(op.payload?.routeId || "");
  const safety = normalizeSafetyState(state.safety);
  if (!target || safety.expelled.includes(target)) return state;
  return withSafety(state, { admitted: routeList([...safety.admitted, target]), refused: safety.refused.filter((r) => r !== target) });
}

/** `SAFETY_REFUSE`: recusa gravada no documento (sobrevive ao F5); com a lista cheia, sai a recusa mais antiga. */
function applyRefuse(state, op) {
  const target = String(op.payload?.routeId || "");
  const safety = normalizeSafetyState(state.safety);
  if (!target || target === state.gmRouteId || safety.admitted.includes(target)) return state;
  return withSafety(state, { refused: routeList([...safety.refused.filter((r) => r !== target), target].slice(-MAX_SAFETY_ROUTES)) });
}

/** Ops do kit de segurança. Só `SAFETY_XCARD` é livre para jogador; as demais são do Mestre (`GM_ONLY_OPS` no redutor). */
export const SAFETY_OP_HANDLERS = {
  SAFETY_XCARD: applyXCard,
  SAFETY_LINES_SET: applyLinesSet,
  SAFETY_PAUSE_SET: applyPauseSet,
  SAFETY_MUTE_SET: applyMuteSet,
  SAFETY_EXPEL: applyExpel,
  SAFETY_ADMISSION_SET: applyAdmissionSet,
  SAFETY_ADMIT: applyAdmit,
  SAFETY_REFUSE: applyRefuse,
};
