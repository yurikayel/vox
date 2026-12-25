/**
 * @file Ações táticas da Entrega 3 (Iniciativa, Condições, Dano e cura, Névoa, Desenho, AoE, Portas e Andares)
 * integradas à ponte de persistência/P2P (`dungeon-sync-bridge.js`) e ao redutor determinístico.
 * Token ligado a uma ficha: o dano e a cura vão para os PV da ficha, e as condições da lista do sistema
 * vão só para a ficha (`SHEET_CONDITION_SET`), a fonte única; o resto da mesa as vê no token pela projeção
 * (`vtt-sheet-projection.js`).
 * @module dungeon/dungeon-tactics-actions
 */
import { projectCharacterPools } from "../rpg-sheet-and-lore.js";
import { rollDiceFormula } from "./dice-engine.js";
import { getActiveScene, stoppedByFog, updateTokenPropsInScene } from "./dungeon-scene-actions.js";
import { dispatchCampaignOp } from "./dungeon-sync-bridge.js";
import { valOf } from "./dungeon-form-values.js";
import { resolveSheetSystem } from "./screen-sheet-derived.js";
import { linkedSheet, sheetConditionState, tokenHp } from "./token-ficha.js";
import { getDefaultVttStore } from "./vtt-store.js";
import { normalizeTokenConditions } from "./vtt-tactics-schema.js";

/** Maior valor de uma vez em "Aplicar dano" e "Curar", igual ao teto do campo. @type {number} */
export const HP_STEP_MAX = 999;

function getActiveFloor(scene) {
  return scene.floors.find((f) => f.z === scene.activeFloorZ) || scene.floors[0];
}

/**
 * Fórmula de iniciativa de uma ficha: o mesmo número que a faixa de derivados mostra quando o pacote
 * é conhecido; sem pacote, o modificador de Destreza da 5e (`@des`).
 * @param {object} sheet Ficha ligada ao token.
 * @returns {string} Fórmula de dados (`1d20+4`, `1d20-1`, `1d20` ou `1d20+@des`).
 */
function initiativeFormulaFor(sheet) {
  const sys = resolveSheetSystem(sheet);
  if (!sys) return "1d20+@des";
  const n = Math.trunc(sys.derived.initiative);
  if (!n) return "1d20";
  return n > 0 ? `1d20+${n}` : `1d20-${Math.abs(n)}`;
}

function tokenSheet(state, tok) {
  if (!tok.sheetId) return null;
  if (tok.sheetId === state.sheet?.character_id) return state.sheet;
  return state.campaignDoc?.sheetsById?.[tok.sheetId] || null;
}

/**
 * Rola iniciativa para todos os tokens do piso ativo: cada token ligado a uma ficha soma o bônus da própria ficha
 * (a ativa vem da sessão, as outras da mesa); token sem ficha, ou com ficha que não está na mesa, rola `1d20`.
 * @param {object} state Estado da sessão.
 * @param {object} [opts={}] Opções (`store`, `randomBytesFn`).
 * @returns {Promise<object>} Estado de iniciativa atualizado.
 */
export async function rollInitiativeForScene(state, opts = {}) {
  const store = opts.store || getDefaultVttStore();
  const scene = getActiveScene(state);
  const tokens = (scene.tokens || []).filter((t) => t.floorZ === scene.activeFloorZ);
  for (const tok of tokens) {
    const sheet = tokenSheet(state, tok);
    const rolled = rollDiceFormula(sheet ? initiativeFormulaFor(sheet) : "1d20", { sheet, randomBytesFn: opts.randomBytesFn });
    const rollVal = rolled.ok ? rolled.total : 10;
    await dispatchCampaignOp(state, "INITIATIVE_SET_ENTRY", {
      entry: { tokenId: tok.tokenId, name: tok.name, roll: rollVal, tieBreak: tok.layer === "player" ? 1 : 0, hidden: tok.layer === "gm" },
    }, { store });
  }
  state.mapNotice = `Iniciativa rolada para ${tokens.length} combatente(s).`;
  return state.initiative;
}

/**
 * Avança o turno na iniciativa (decrementando condições temporárias do token que encerrou o turno).
 * @param {object} state Estado da sessão.
 * @param {object} [opts={}] Opções (`store`).
 * @returns {Promise<object>} Estado de iniciativa atualizado.
 */
export async function advanceInitiativeTurn(state, opts = {}) {
  const store = opts.store || getDefaultVttStore();
  await dispatchCampaignOp(state, "INITIATIVE_NEXT", {}, { store });
  return state.initiative;
}

/**
 * Limpa e reinicia o rastreador de iniciativa da campanha.
 * @param {object} state Estado da sessão.
 * @param {object} [opts={}] Opções (`store`).
 * @returns {Promise<object>} Estado de iniciativa zerado.
 */
export async function resetInitiativeTracker(state, opts = {}) {
  const store = opts.store || getDefaultVttStore();
  await dispatchCampaignOp(state, "INITIATIVE_RESET", {}, { store });
  return state.initiative;
}

/**
 * Marca ou desmarca, na ficha ligada, uma condição da lista do sistema. A op leva só a condição e o estado final
 * (`SHEET_CONDITION_SET`), nunca a ficha inteira, para não desfazer uma edição do dono que ainda não chegou à tela do
 * Mestre. Ao desmarcar, sai também a de mesmo nome que o token guardava de antes da lista única.
 * @param {object} state Estado da sessão.
 * @param {{scene: object, tok: object, linked: {pack: object, marked: string[]}}} ctx Token e condições da ficha.
 * @param {string} conditionId Id da condição no pacote.
 * @param {object} store `VttStore`.
 * @returns {Promise<void>}
 */
async function toggleLinkedCondition(state, ctx, conditionId, store) {
  const { scene, tok, linked } = ctx;
  const packCond = linked.pack.conditions.find((c) => c.id === conditionId);
  const onToken = normalizeTokenConditions(tok.conditions).find((c) => c.label === packCond.label);
  const onSheet = linked.marked.includes(conditionId);
  const on = !onSheet && !onToken;
  if (on || onSheet) await dispatchCampaignOp(state, "SHEET_CONDITION_SET", { sheetId: tok.sheetId, conditionId, on }, { store });
  if (!on && onToken) await dispatchCampaignOp(state, "TOKEN_CONDITION_REMOVE", { sceneId: scene.sceneId, tokenId: tok.tokenId, conditionId: onToken.id }, { store });
}

/**
 * Alterna uma condição no token alvo. Token ligado a ficha com lista de condições: as da lista ficam na ficha
 * (uma lista só); as demais, no token. Sem `durationRounds`, a condição fica até alguém tirar.
 * @param {object} state Estado da sessão.
 * @param {string} tokenId Identificador do token.
 * @param {string} conditionId Chave da condição (`envenenado`, `caido`, ou `poisoned` da ficha 5e).
 * @param {object} [opts={}] Opções (`durationRounds`, `store`).
 * @returns {Promise<object>} Cena atualizada.
 */
export async function toggleConditionOnToken(state, tokenId, conditionId, opts = {}) {
  const store = opts.store || getDefaultVttStore();
  const scene = getActiveScene(state);
  const tok = (scene.tokens || []).find((t) => t.tokenId === tokenId);
  if (!tok) return scene;
  const cleanId = String(conditionId || "").trim().toLowerCase();
  const linked = sheetConditionState(linkedSheet(state, tok));
  if (linked?.pack.conditions.some((c) => c.id === cleanId)) {
    await toggleLinkedCondition(state, { scene, tok, linked }, cleanId, store);
    return getActiveScene(state);
  }
  const hasIt = normalizeTokenConditions(tok.conditions).some((c) => c.id === cleanId);
  const type = hasIt ? "TOKEN_CONDITION_REMOVE" : "TOKEN_CONDITION_SET";
  const payload = hasIt
    ? { sceneId: scene.sceneId, tokenId, conditionId: cleanId }
    : { sceneId: scene.sceneId, tokenId, condition: { id: cleanId, durationRounds: opts.durationRounds ?? null } };
  await dispatchCampaignOp(state, type, payload, { store });
  return getActiveScene(state);
}

/** Valor pedido em "Aplicar dano"/"Curar": inteiro de 1 a `HP_STEP_MAX`, ou 0 quando não vale. */
function hpStep(amount) {
  const text = String(amount ?? "").trim();
  const n = /^\d+$/.test(text) ? Number(text) : 0;
  return Math.min(HP_STEP_MAX, n);
}

function hpNotice(name, applied, now) {
  const tail = `(${now.cur}/${now.max})`;
  return applied < 0 ? `${name} perdeu ${-applied} de Vida ${tail}.` : `${name} recuperou ${applied} de Vida ${tail}.`;
}

/**
 * Grava os PV novos do token: na ficha ligada, o delta vai da soma ainda não presa do histórico até o valor novo. O
 * histórico pode estar acima do máximo (Dado de Vida perto do máximo) ou abaixo de 0 (-1 PV em 0); somar só o que o
 * aviso mostra deixaria a ficha diferente do aviso.
 * @param {object} state Estado da sessão.
 * @param {{tok: object, sheet: object|null, cur: number, next: number}} target Token, ficha ligada, PV de agora e finais.
 * @param {object} store `VttStore`.
 * @returns {Promise<void>}
 */
async function writeTokenHp(state, target, store) {
  const { tok, sheet, cur, next } = target;
  if (!sheet?.pools_base) { await updateTokenPropsInScene(state, tok.tokenId, { hpCurrent: next }, { store }); return; }
  const raw = Number(projectCharacterPools(sheet.pools_base, sheet.delta_ledger).raw.hp_current) || 0;
  const payload = { sheetId: tok.sheetId, target_pool: "hp_current", delta: next - raw, reason: next < cur ? "Dano" : "Cura" };
  await dispatchCampaignOp(state, "SHEET_DELTA", payload, { store });
}

/**
 * "Aplicar dano" ou "Curar" no token pelo valor digitado: os PV não passam do máximo nem descem de 0. Token ligado a
 * ficha muda os PV da ficha (`SHEET_DELTA`, o que o mapa mostra); sem ficha, os PV do próprio token.
 * @param {object} state Estado da sessão.
 * @param {string} tokenId Identificador do token.
 * @param {{kind: "damage"|"heal", amount: number|string}} change Dano ou cura e quantos PV.
 * @param {object} [opts={}] Opções (`store`).
 * @returns {Promise<object>} Cena atualizada (a mesma, sem mudança, quando o valor não vale ou os PV já estão no limite).
 */
export async function applyTokenHpChange(state, tokenId, change, opts = {}) {
  const scene = getActiveScene(state);
  const tok = (scene.tokens || []).find((t) => t.tokenId === tokenId);
  if (!tok) return scene;
  const step = hpStep(change?.amount);
  if (!step) { state.mapNotice = `Digite quanto de Vida, de 1 a ${HP_STEP_MAX}.`; return scene; }
  const sheet = linkedSheet(state, tok);
  const hp = tokenHp(tok, sheet);
  const max = Math.max(1, Number(hp.hpMax) || 1);
  const cur = Math.max(0, Math.min(max, Number(hp.hpCurrent) || 0));
  const next = Math.max(0, Math.min(max, cur + (change.kind === "heal" ? step : -step)));
  if (next === cur) { state.mapNotice = change.kind === "heal" ? `${tok.name} já está com a Vida cheia.` : `${tok.name} já está com 0 de Vida.`; return scene; }
  await writeTokenHp(state, { tok, sheet, cur, next }, opts.store || getDefaultVttStore());
  state.mapNotice = hpNotice(tok.name, next - cur, { cur: next, max });
  return getActiveScene(state);
}

/**
 * Liga ou desliga a Névoa de Guerra no piso ativo.
 * @param {object} state Estado da sessão.
 * @param {object} [opts={}] Opções (`store`).
 * @returns {Promise<object>} Cena atualizada.
 */
export async function toggleFogEnabled(state, opts = {}) {
  const store = opts.store || getDefaultVttStore();
  const scene = getActiveScene(state);
  const floor = getActiveFloor(scene);
  const next = !floor?.fog?.enabled;
  await dispatchCampaignOp(state, "FOG_SET", { sceneId: scene.sceneId, floorZ: scene.activeFloorZ, enabled: next }, { store });
  state.mapNotice = next ? "Névoa de guerra ativada neste andar." : "Névoa de guerra desativada.";
  return getActiveScene(state);
}

/**
 * Revela um retângulo no piso ativo sob a Névoa de Guerra.
 * @param {object} state Estado da sessão.
 * @param {{ x: number, y: number, w: number, h: number }} rect Área revelada em pixels do mundo.
 * @param {object} [opts={}] Opções (`store`).
 * @returns {Promise<object>} Cena atualizada.
 */
export async function revealFogRectInScene(state, rect, opts = {}) {
  const store = opts.store || getDefaultVttStore();
  const scene = getActiveScene(state);
  await dispatchCampaignOp(state, "FOG_SET", { sceneId: scene.sceneId, floorZ: scene.activeFloorZ, enabled: true, revealRect: rect }, { store });
  return getActiveScene(state);
}

/**
 * Cobre novamente toda a Névoa de Guerra no piso ativo.
 * @param {object} state Estado da sessão.
 * @param {object} [opts={}] Opções (`store`).
 * @returns {Promise<object>} Cena atualizada.
 */
export async function resetFogInScene(state, opts = {}) {
  const store = opts.store || getDefaultVttStore();
  const scene = getActiveScene(state);
  await dispatchCampaignOp(state, "FOG_SET", { sceneId: scene.sceneId, floorZ: scene.activeFloorZ, enabled: true, reset: true }, { store });
  return getActiveScene(state);
}

/**
 * Grava um traço de desenho livre simplificado no piso ativo.
 * @param {object} state Estado da sessão.
 * @param {Array<{ wx: number, wy: number }>} points Pontos simplificados.
 * @param {object} [opts={}] Opções (`color`, `width`, `layer`, `store`).
 * @returns {Promise<object>} Cena atualizada.
 */
export async function commitDrawingStroke(state, points, opts = {}) {
  const store = opts.store || getDefaultVttStore();
  const scene = getActiveScene(state);
  await dispatchCampaignOp(state, "DRAWING_ADD", {
    sceneId: scene.sceneId,
    floorZ: scene.activeFloorZ,
    drawing: { points, color: opts.color || "#78d6cf", width: opts.width || 3, layer: opts.layer || "player" },
  }, { store });
  return getActiveScene(state);
}

/**
 * Remove todos os desenhos livres do piso ativo.
 * @param {object} state Estado da sessão.
 * @param {object} [opts={}] Opções (`store`).
 * @returns {Promise<object>} Cena atualizada.
 */
export async function clearSceneDrawings(state, opts = {}) {
  const store = opts.store || getDefaultVttStore();
  const scene = getActiveScene(state);
  await dispatchCampaignOp(state, "DRAWING_CLEAR", { sceneId: scene.sceneId, floorZ: scene.activeFloorZ }, { store });
  return getActiveScene(state);
}

/**
 * Adiciona um gabarito de Área de Efeito (`circle`, `cone`, `cube`, `line`) no piso ativo.
 * @param {object} state Estado da sessão.
 * @param {object} aoeSpec Parâmetros geométricos do gabarito.
 * @param {object} [opts={}] Opções (`store`).
 * @returns {Promise<object>} Cena atualizada.
 */
export async function commitAoeTemplate(state, aoeSpec, opts = {}) {
  const store = opts.store || getDefaultVttStore();
  const scene = getActiveScene(state);
  await dispatchCampaignOp(state, "AOE_UPSERT", { sceneId: scene.sceneId, floorZ: scene.activeFloorZ, aoe: aoeSpec }, { store });
  return getActiveScene(state);
}

/**
 * Remove todos os gabaritos de Área de Efeito do piso ativo.
 * @param {object} state Estado da sessão.
 * @param {object} [opts={}] Opções (`store`).
 * @returns {Promise<object>} Cena atualizada.
 */
export async function clearSceneAoes(state, opts = {}) {
  const store = opts.store || getDefaultVttStore();
  const scene = getActiveScene(state);
  await dispatchCampaignOp(state, "AOE_CLEAR", { sceneId: scene.sceneId, floorZ: scene.activeFloorZ }, { store });
  return getActiveScene(state);
}

function nextDoorState(currentState, isGm) {
  if (currentState === "secret") return isGm ? "closed" : null;
  if (currentState === "locked") return isGm ? "closed" : null;
  if (currentState === "closed") return "open";
  return "closed";
}

/**
 * Alterna o estado de uma porta ao clicar no mapa (jogador só alterna `closed`/`open`; GM destranca e revela `secret`).
 * @param {object} state Estado da sessão.
 * @param {string} doorId Identificador da porta.
 * @param {object} [opts={}] Opções (`forceState`, `store`).
 * @returns {Promise<object>} Cena atualizada.
 */
export async function toggleDoorInScene(state, doorId, opts = {}) {
  const store = opts.store || getDefaultVttStore();
  const scene = getActiveScene(state);
  const floor = getActiveFloor(scene);
  const door = (floor?.doors || []).find((d) => d.doorId === doorId);
  if (!door) return scene;
  const isGm = state.viewerRole === "gm";
  const next = opts.forceState && isGm ? opts.forceState : nextDoorState(door.state, isGm);
  if (!next) return scene;
  await dispatchCampaignOp(state, "DOOR_STATE_SET", { sceneId: scene.sceneId, floorZ: scene.activeFloorZ, doorId, state: next }, { store });
  return getActiveScene(state);
}

/**
 * Adiciona um novo andar (`z`) à cena ativa e o seleciona imediatamente.
 * @param {object} state Estado da sessão.
 * @param {string} [name] Rótulo opcional do andar.
 * @param {object} [opts={}] Opções (`z`, `store`).
 * @returns {Promise<object>} Cena atualizada.
 */
export async function addFloorToScene(state, name = "", opts = {}) {
  const store = opts.store || getDefaultVttStore();
  const scene = getActiveScene(state);
  await dispatchCampaignOp(state, "FLOOR_ADD", { sceneId: scene.sceneId, select: true, floor: { ...(opts.z !== undefined ? { z: opts.z } : {}), ...(name ? { name } : {}) } }, { store });
  return getActiveScene(state);
}

/**
 * Alterna o andar (`activeFloorZ`) exibido no mapa 2D.
 * @param {object} state Estado da sessão.
 * @param {number} floorZ Nível vertical `z`.
 * @param {object} [opts={}] Opções (`store`).
 * @returns {Promise<object>} Cena atualizada.
 */
export async function selectSceneFloor(state, floorZ, opts = {}) {
  const store = opts.store || getDefaultVttStore();
  const scene = getActiveScene(state);
  await dispatchCampaignOp(state, "FLOOR_SELECT", { sceneId: scene.sceneId, floorZ: Number(floorZ) }, { store });
  return getActiveScene(state);
}

/**
 * Move um token para outro andar (`elevation_z`) preservando PV, condições e dono.
 * @param {object} state Estado da sessão.
 * @param {string} tokenId Identificador do token.
 * @param {number} targetFloorZ Novo andar `z`.
 * @param {object} [opts={}] Opções (`store`).
 * @returns {Promise<object>} Cena atualizada.
 */
export async function moveTokenToFloor(state, tokenId, targetFloorZ, opts = {}) {
  const store = opts.store || getDefaultVttStore();
  const scene = getActiveScene(state);
  const payload = { sceneId: scene.sceneId, tokenId, floorZ: Number(targetFloorZ) };
  if (stoppedByFog(state, "TOKEN_CHANGE_FLOOR", payload)) return scene;
  await dispatchCampaignOp(state, "TOKEN_CHANGE_FLOOR", payload, { store });
  return getActiveScene(state);
}

/**
 * Handlers de clique `data-dungeon="..."` de iniciativa, condição do token e dano/cura, no formato de `ACTION_HANDLERS`.
 * @type {Record<string, (state: object, el: HTMLElement, container: unknown, opts: { store?: object }) => Promise<unknown>>}
 */
export const TACTICS_ACTION_HANDLERS = {
  "roll-initiative": (state, _el, _c, opts) => rollInitiativeForScene(state, { store: opts.store }),
  "next-turn": (state, _el, _c, opts) => advanceInitiativeTurn(state, { store: opts.store }),
  "reset-initiative": (state, _el, _c, opts) => resetInitiativeTracker(state, { store: opts.store }),
  "toggle-condition": (state, el, _c, opts) => toggleConditionOnToken(state, el.dataset.tokenId, el.dataset.conditionId, { store: opts.store }),
  "token-hp": (state, el, _c, opts) => applyTokenHpChange(state, el.dataset.tokenId, { kind: el.dataset.hpKind, amount: valOf(el.closest?.("[data-token-hp]"), "[name=hpAmount]") }, { store: opts.store }),
};

/** Seletor que recebe o foco depois de redesenhar, por ação tática. */
export const TACTICS_FOCUS_AFTER_ACTION = { "token-hp": "[name=hpAmount]" };
