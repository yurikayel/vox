/**
 * @file Regras de autorização das ops de ficha de jogador (`SHEET_UPSERT`, `SHEET_DELTA`, `SHEET_ACTION_*`).
 * Dono de uma ficha: o autor igual ao `owner_pubkey_p256` dela, ou o `ownerRouteId` de um token ligado a ela
 * (`token.sheetId`). Ficha nova de jogador é aceita e nasce com o autor como dono. Sem campo de identidade novo.
 * Também a ficha guardada depois de um `SHEET_UPSERT` por cima da atual (`sheetAfterUpsert`).
 * @module dungeon/vtt-sheet-auth
 */

const SHEET_OPS = new Set(["SHEET_UPSERT", "SHEET_DELTA", "SHEET_ACTION_UPSERT", "SHEET_ACTION_REMOVE"]);

/**
 * Diz se o tipo da operação mexe em ficha.
 * @param {string} type Tipo da `VttOp`.
 * @returns {boolean} `true` para as ops de ficha de jogador.
 */
export function isSheetOp(type) {
  return SHEET_OPS.has(type);
}

/**
 * Id da ficha alvo, como o reducer o resolve (ficha enviada no upsert; `sheetId` ou a ativa nas demais).
 * @param {object} state Estado da campanha.
 * @param {object} op Operação.
 * @returns {string} Id da ficha, ou vazio.
 */
export function targetSheetId(state, op) {
  if (op.type === "SHEET_UPSERT") return String(op.payload?.sheet?.character_id || "");
  return String(op.payload?.sheetId || state.activeSheetId || "");
}

function hasOwnedToken(state, sheetId, actor) {
  return Object.values(state.scenesById || {}).some((scene) => (scene.tokens || []).some((t) => t.sheetId === sheetId && t.ownerRouteId === actor));
}

/**
 * Diz se `actor` é dono da ficha existente: dono declarado ou token ligado a ela e a ele.
 * @param {object} state Estado da campanha.
 * @param {string} sheetId Id da ficha.
 * @param {string} actor Autor da operação.
 * @returns {boolean} `true` quando é o dono.
 */
export function isSheetOwner(state, sheetId, actor) {
  const sheet = state.sheetsById?.[sheetId];
  if (!sheet || !actor) return false;
  return sheet.owner_pubkey_p256 === actor || hasOwnedToken(state, sheetId, actor);
}

/**
 * Autoriza uma op de ficha de jogador: dono da ficha existente, ou criação de ficha nova (só no upsert).
 * @param {object} state Estado da campanha.
 * @param {object} op Operação de ficha.
 * @returns {boolean} `true` quando autorizada.
 */
export function isPlayerAuthorizedForSheetOp(state, op) {
  const sheetId = targetSheetId(state, op);
  if (!sheetId || !op.actor) return false;
  if (state.sheetsById?.[sheetId]) return isSheetOwner(state, sheetId, op.actor);
  return op.type === "SHEET_UPSERT";
}

/**
 * Dono que a ficha gravada deve ter: o Mestre grava o dono declarado, ou preserva o atual se o campo vier vazio; jogador mantém o dono atual ou assume a ficha nova.
 * @param {object} state Estado da campanha.
 * @param {string} sheetId Id da ficha.
 * @param {string} actor Autor da operação.
 * @param {boolean} isGm Se o autor é o Mestre.
 * @param {string} declared Dono vindo no payload.
 * @returns {string} Valor de `owner_pubkey_p256`.
 */
export function ownerForUpsert(state, sheetId, actor, isGm, declared) {
  const current = state.sheetsById?.[sheetId]?.owner_pubkey_p256;
  if (isGm) return String(declared || current || "");
  return current || actor;
}

/**
 * Ficha ativa da campanha após um `SHEET_UPSERT`: só o Mestre troca a ativa; jogador herda a atual.
 * Exceção intencional: se a campanha ainda não tem ficha ativa, a primeira ficha gravada (de quem for) vira a ativa.
 * @param {object} state Estado da campanha.
 * @param {{isGm: boolean, setActive: boolean, sheetId: string}} change Quem gravou, se pediu ativar e qual ficha.
 * @returns {string} Id da ficha ativa.
 */
export function activeSheetAfterUpsert(state, change) {
  if (change.isGm && change.setActive) return change.sheetId;
  return state.activeSheetId || change.sheetId;
}

/**
 * Ficha que a pessoa vê como sua: a primeira de que é dona (declarada ou por token), na ordem do mapa; vazio se nenhuma.
 * @param {object} state Estado da campanha (visão do jogador).
 * @param {string} actor Identidade de quem vê.
 * @returns {string} Id da ficha, ou vazio.
 */
export function ownSheetIdFor(state, actor) {
  return Object.keys(state.sheetsById || {}).find((id) => isSheetOwner(state, id, actor)) || "";
}

/** Histórico gravado mais as entradas da ficha atual que ele não tem, sem repetir `op_id`. */
function joinedLedger(currentLedger, incomingLedger) {
  const incoming = Array.isArray(incomingLedger) ? incomingLedger : [];
  const known = new Set(incoming.map((op) => op?.op_id));
  const missing = (Array.isArray(currentLedger) ? currentLedger : []).filter((op) => op?.op_id && !known.has(op.op_id));
  return [...incoming, ...missing];
}

/**
 * Ficha a guardar depois de um `SHEET_UPSERT`: a enviada, sem perder o histórico de PV nem as condições que a ficha
 * atual já tem. O celular do dono grava a ficha inteira a partir da cópia que tem na tela; se a op do Mestre ainda não
 * chegou lá, a cópia é de antes dela. O `delta_ledger` gravado pelo jogador junta as entradas que a ficha atual já tinha
 * (por `op_id`), porque o histórico de PV só cresce; o do Mestre substitui (a importação do Obsidian regrava os PV de
 * propósito). As condições da lista do sistema ficam as da ficha atual, porque só `SHEET_CONDITION_SET` as muda.
 * Quem chega primeiro não importa: a op do Mestre aplicada depois do `SHEET_UPSERT` também entra. Sem ficha atual
 * (ficha nova), fica a enviada.
 * @param {object|null|undefined} current Ficha que o estado tem agora.
 * @param {object} incoming Ficha enviada na op (já com `sheet_meta`).
 * @param {{isGm: boolean}} writer Se quem grava é o Mestre.
 * @returns {object} Ficha a guardar.
 */
export function sheetAfterUpsert(current, incoming, writer) {
  if (!current || typeof current !== "object") return incoming;
  const out = writer.isGm ? { ...incoming } : { ...incoming, delta_ledger: joinedLedger(current.delta_ledger, incoming.delta_ledger) };
  const conditions = current.system_choices?.conditions;
  if (!Array.isArray(conditions)) return out;
  return { ...out, system_choices: { ...out.system_choices, conditions: [...conditions] } };
}
