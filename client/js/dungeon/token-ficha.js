/**
 * @file Token ligado à ficha (puro): PV e condições vindos da ficha, indicador "Sua vez" pela iniciativa e
 * alcance/caminho do deslocamento (`speed_ft`) na grade. Não lê nem altera `screen-sheet.js`.
 *
 * Condições: quando a ficha ligada tem a lista do sistema (hoje a 5e), a lista única é a da ficha
 * (`system_choices.conditions`). O token guarda as que o sistema não tem, as marcadas antes dessa regra e uma cópia
 * pública das da ficha, para o resto da mesa (que não recebe a ficha inteira) ver no mapa; o nome não se repete.
 * @module dungeon/token-ficha
 */
import { projectCharacterPools } from "../rpg-sheet-and-lore.js";
import { migrateLegacySheet } from "./system-migrate.js";
import { getSystemPack } from "./system-pack.js";
import { CONDITION_CATALOG, normalizeTokenConditions } from "./vtt-tactics-schema.js";

const FEET_TO_METERS = 0.3048;

/**
 * Deslocamento da ficha em pés (`attributes_lww.speed_ft`); `0` sem ficha.
 *
 * @param {object|null|undefined} sheet Ficha do personagem.
 * @returns {number} Deslocamento em pés.
 */
export function sheetSpeedFt(sheet) {
  return Math.max(0, Number(sheet?.attributes_lww?.speed_ft) || 0);
}

/**
 * Converte o deslocamento da ficha em células da grade do piso (`unitMeters` por célula).
 *
 * @param {object|null|undefined} sheet Ficha do personagem.
 * @param {{unitMeters?: number}} [grid={}] Grade do piso.
 * @returns {number} Células que o personagem anda numa ação de movimento.
 */
export function speedInCells(sheet, grid = {}) {
  const unit = Number(grid.unitMeters) > 0 ? Number(grid.unitMeters) : 1.5;
  return Math.floor((sheetSpeedFt(sheet) * FEET_TO_METERS) / unit);
}

/**
 * PV atuais e máximos de um token ligado a uma ficha; sem ficha, devolve os PV do próprio token.
 *
 * @param {object} token Token da cena.
 * @param {object|null|undefined} sheet Ficha ligada (`token.sheetId`).
 * @returns {{hpCurrent: number|null, hpMax: number|null}} PV exibíveis.
 */
export function tokenHp(token, sheet) {
  if (!sheet?.pools_base) return { hpCurrent: token.hpCurrent, hpMax: token.hpMax };
  const pools = projectCharacterPools(sheet.pools_base, sheet.delta_ledger).pools;
  return { hpCurrent: Number(pools.hp_current) || 0, hpMax: Math.max(1, Number(sheet.pools_base.hp_max) || 1) };
}

/**
 * Ficha ligada ao token: na campanha, a de `campaignDoc.sheetsById`; sem campanha salva, a ficha aberta se for a dele.
 *
 * @param {{campaignDoc?: {sheetsById?: object}, sheet?: object}|null|undefined} state Estado da sessão.
 * @param {{sheetId?: string}|null|undefined} token Token da cena.
 * @returns {object|null} Ficha ligada, ou `null`.
 */
export function linkedSheet(state, token) {
  const id = token?.sheetId;
  if (!id) return null;
  if (state?.campaignDoc) return state.campaignDoc.sheetsById?.[id] || null;
  return state?.sheet?.character_id === id ? state.sheet : null;
}

/**
 * Fichas que o mapa usa para PV e condições: as da campanha ou, sem campanha salva, só a ficha aberta.
 *
 * @param {{campaignDoc?: {sheetsById?: object}, sheet?: object}|null|undefined} state Estado da sessão.
 * @returns {Object<string, object>} Fichas por `character_id`.
 */
export function linkedSheetsById(state) {
  if (state?.campaignDoc) return state.campaignDoc.sheetsById || {};
  const id = state?.sheet?.character_id;
  return id ? { [id]: state.sheet } : {};
}

/**
 * Lista de condições do sistema da ficha, se houver: a ficha e o token passam a usar essa mesma lista.
 *
 * @param {object|null|undefined} sheet Ficha ligada.
 * @returns {{pack: object, marked: string[]}|null} Pacote e ids marcados na ficha; `null` sem lista no sistema.
 */
export function sheetConditionState(sheet) {
  if (!sheet || typeof sheet !== "object") return null;
  const migrated = migrateLegacySheet(sheet);
  const pack = getSystemPack(migrated.system?.id);
  if (!pack?.conditions?.length) return null;
  const known = new Set(pack.conditions.map((c) => c.id));
  const raw = Array.isArray(migrated.system_choices?.conditions) ? migrated.system_choices.conditions : [];
  return { pack, marked: [...new Set(raw.filter((id) => known.has(id)))] };
}

/** Ícone e cor do mapa pela condição de mesmo nome no catálogo do token (`•` quando não há). */
function catalogLook(label) {
  const meta = CONDITION_CATALOG.find((c) => c.label === label);
  return { glyph: meta?.glyph || "•", color: meta?.color || "#e7c26b", catalogId: meta?.id || "" };
}

/**
 * Cópia pública, para o token, de uma condição da lista do sistema marcada na ficha: o resto da mesa não recebe a
 * ficha inteira, então é o token que leva a condição ao mapa de todos. Usa o id do catálogo do token quando há
 * equivalente (mesmo ícone e cor) e fica até alguém tirar.
 *
 * @param {{id: string, label: string}} packCondition Condição do pacote do sistema.
 * @returns {{id: string, label: string, durationRounds: null}} Condição para `TOKEN_CONDITION_SET`.
 */
export function tokenConditionCopy(packCondition) {
  return { id: catalogLook(packCondition.label).catalogId || packCondition.id, label: packCondition.label, durationRounds: null };
}

/**
 * Condições que o mapa desenha no token: as da ficha ligada e as guardadas no próprio token, sem repetir o nome.
 * As da ficha saem com o id do catálogo do token quando há equivalente, para manter ícone e cor no desenho.
 *
 * @param {{conditions?: Array<string|object>}} token Token da cena.
 * @param {object|null|undefined} sheet Ficha ligada.
 * @returns {Array<{id: string, label: string, glyph: string, color: string, durationRounds: number|null}>} Condições.
 */
export function tokenConditions(token, sheet) {
  const own = normalizeTokenConditions(token?.conditions);
  const linked = sheetConditionState(sheet);
  if (!linked) return own;
  const fromSheet = linked.pack.conditions.filter((c) => linked.marked.includes(c.id)).map((c) => {
    const look = catalogLook(c.label);
    return { id: look.catalogId || c.id, label: c.label, glyph: look.glyph, color: look.color, durationRounds: null };
  });
  const labels = new Set(fromSheet.map((c) => c.label));
  return [...fromSheet, ...own.filter((c) => !labels.has(c.label))];
}

/**
 * Botões de condição do painel do Mestre para o token: a lista do sistema da ficha ligada (ou as 8 primeiras do
 * catálogo, sem ficha), mais as que o token guarda fora dessa lista, para poderem sair. Marcada vale ficha ou token.
 *
 * @param {{conditions?: Array<string|object>}} token Token da cena.
 * @param {object|null|undefined} sheet Ficha ligada.
 * @returns {Array<{id: string, label: string, glyph: string, active: boolean}>} Opções na ordem da tela.
 */
export function conditionChoices(token, sheet) {
  const own = normalizeTokenConditions(token?.conditions);
  const ownLabels = new Set(own.map((c) => c.label));
  const linked = sheetConditionState(sheet);
  const base = linked
    ? linked.pack.conditions.map((c) => ({ id: c.id, label: c.label, glyph: catalogLook(c.label).glyph, active: linked.marked.includes(c.id) || ownLabels.has(c.label) }))
    : CONDITION_CATALOG.slice(0, 8).map((c) => ({ id: c.id, label: c.label, glyph: c.glyph, active: ownLabels.has(c.label) }));
  const listed = new Set(base.map((c) => c.label));
  return [...base, ...own.filter((c) => !listed.has(c.label)).map((c) => ({ id: c.id, label: c.label, glyph: c.glyph, active: true }))];
}

/**
 * Identificador do token da vez, ou `""` quando não há combate ativo.
 *
 * @param {{active?: boolean, turnIndex?: number, entries?: Array<{tokenId?: string}>}|null|undefined} initiative Iniciativa da campanha.
 * @returns {string} `tokenId` do combatente da vez.
 */
export function activeTurnTokenId(initiative) {
  if (!initiative?.active) return "";
  return String(initiative.entries?.[initiative.turnIndex]?.tokenId || "");
}

/**
 * Caminho em células do token até `target`, andando na diagonal e depois em linha reta (distância de
 * Chebyshev), cortado no alcance. Não considera paredes nem portas.
 *
 * @param {{x: number, y: number}} from Célula de partida.
 * @param {{x: number, y: number}} target Célula escolhida.
 * @param {number} maxCells Alcance em células.
 * @returns {Array<{x: number, y: number}>} Células do caminho, sem a de partida.
 */
export function movementPath(from, target, maxCells) {
  const path = [];
  let { x, y } = from;
  while ((x !== target.x || y !== target.y) && path.length < maxCells) {
    x += Math.sign(target.x - x);
    y += Math.sign(target.y - y);
    path.push({ x, y });
  }
  return path;
}

/**
 * Células alcançáveis (quadrado de raio `maxCells`, dentro do piso, sem a de partida).
 *
 * @param {{x: number, y: number}} from Célula de partida.
 * @param {number} maxCells Alcance em células.
 * @param {{cols: number, rows: number}} bounds Tamanho do piso em células.
 * @returns {Array<{x: number, y: number}>} Células dentro do alcance.
 */
export function reachableCells(from, maxCells, bounds) {
  const out = [];
  for (let y = Math.max(0, from.y - maxCells); y <= Math.min(bounds.rows - 1, from.y + maxCells); y++) {
    for (let x = Math.max(0, from.x - maxCells); x <= Math.min(bounds.cols - 1, from.x + maxCells); x++) {
      if (x !== from.x || y !== from.y) out.push({ x, y });
    }
  }
  return out;
}
