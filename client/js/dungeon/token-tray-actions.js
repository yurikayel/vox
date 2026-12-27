/**
 * @file Bandeja de tokens do Mestre (SUB-26): "Adicionar ao mapa" a partir das fichas da mesa ou de um token simples.
 * Usa só a op que já existe (`TOKEN_UPSERT`); só o Mestre adiciona. A peça da ficha de quem joga é dessa pessoa. O token entra na casa livre do andar mais perto do
 * centro do mapa na tela, como o do formulário "Adicionar Token".
 * @module dungeon/token-tray-actions
 */
import { dispatchCampaignOp } from "./dungeon-sync-bridge.js";
import { addTokenToScene, getActiveScene, spawnCellNearView } from "./dungeon-scene-actions.js";
import { pieceToGive } from "./party-view-model.js";
import { createTokenDoc } from "./vtt-scene-schema.js";
import { getDefaultVttStore } from "./vtt-store.js";
import { sheetPlayerIn } from "./vtt-tactics-reducer.js";

const DEFAULT_HP = 20;

/**
 * Tamanho do mapa na tela, lido do canvas da Mesa no mesmo documento do elemento clicado.
 * @param {{ownerDocument?: {getElementById?: (id: string) => any}}|null|undefined} el Botão ou formulário.
 * @returns {{w: number, h: number}|null} Largura e altura em pixels CSS, ou `null` sem canvas.
 */
export function mapViewportOf(el) {
  const canvas = el?.ownerDocument?.getElementById?.("dungeon-vtt-canvas");
  return canvas ? { w: Number(canvas.clientWidth) || 0, h: Number(canvas.clientHeight) || 0 } : null;
}

/** Ficha pelo id: da campanha aberta; sem ela, a ficha ativa da sessão (mesa ainda não salva). */
function findSheet(state, sheetId) {
  if (!sheetId) return null;
  const fromCampaign = state.campaignDoc?.sheetsById?.[sheetId];
  if (fromCampaign) return fromCampaign;
  return state.sheet?.character_id === sheetId ? state.sheet : null;
}

function sheetToken(state, sheetId) {
  const sheet = findSheet(state, sheetId);
  if (!sheet) return null;
  const hp = Math.trunc(Number(sheet.pools_base?.hp_max));
  const hpMax = hp > 0 ? hp : DEFAULT_HP;
  const name = String(sheet.attributes_lww?.name || sheet.name || "Ficha").trim().slice(0, 48) || "Ficha";
  return { name, sheetId, layer: "player", hpMax, hpCurrent: hpMax };
}

function simpleToken(spec) {
  const name = String(spec.name || "").trim().slice(0, 48) || "Token";
  return { name, layer: spec.hidden ? "gm" : "player", hpMax: DEFAULT_HP, hpCurrent: DEFAULT_HP };
}

function onMapAlready(scene, sheetId) {
  return (scene.tokens || []).some((t) => t.sheetId === sheetId);
}

/** Ficha que já está no mapa: dá a peça que o botão citou, a mesma, com posição, Vida e condições. Sem ela, só avisa. */
async function giveSheetPiece(state, scene, spec, store) {
  const piece = spec.tokenId ? pieceToGive(state, scene, spec.sheetId, spec.tokenId) : null;
  state.mapNotice = "Essa ficha já está no mapa.";
  if (!piece) return scene;
  const ownerRouteId = sheetPlayerIn(state.campaignDoc, spec.sheetId);
  await dispatchCampaignOp(state, "TOKEN_UPSERT", { sceneId: scene.sceneId, token: { ...piece, ownerRouteId } }, { store });
  state.mapNotice = `A peça "${piece.name}" agora é de quem joga com ela.`;
  return getActiveScene(state);
}

/**
 * Adiciona um token à cena ativa pela bandeja. Só o Mestre: qualquer outro papel não muda nada. Ficha que já tem token
 * na cena não ganha um segundo; o botão "Dar a quem joga" passa a peça que ele cita (`tokenId`) a quem joga com a ficha.
 * O dono do token de uma ficha é a pessoa que joga com ela, para ela mover a própria peça; o redutor confere essa posse
 * pela ficha exata que o token guarda (`withHonestOwner`). Ficha do Mestre e token simples ficam com o Mestre. Ficha
 * antiga com espaço sobrando no id não vai ao mapa: o token guardaria o id de outra ficha.
 * @param {object} state Estado da sessão.
 * @param {{kind: "sheet"|"simple", sheetId?: string, tokenId?: string, name?: string, hidden?: boolean}} spec O que adicionar.
 * @param {{store?: object, viewport?: {w: number, h: number}|null}} [opts={}] Opções (`store`, `viewport`: mapa na tela).
 * @returns {Promise<object>} Cena ativa depois da operação.
 */
export async function addTrayToken(state, spec, opts = {}) {
  const scene = getActiveScene(state);
  if (state.viewerRole !== "gm") return scene;
  const store = opts.store || getDefaultVttStore();
  if (spec.kind === "sheet" && onMapAlready(scene, spec.sheetId)) {
    return giveSheetPiece(state, scene, spec, store);
  }
  const token = spec.kind === "sheet" ? sheetToken(state, spec.sheetId) : simpleToken(spec);
  if (!token) return scene;
  if (token.sheetId && createTokenDoc(token).sheetId !== token.sheetId) {
    state.mapNotice = "Essa ficha não pode ir ao mapa. Peça a quem joga para criar a ficha de novo.";
    return scene;
  }
  const at = spawnCellNearView(scene, null, state.camera, opts.viewport);
  const ownerRouteId = sheetPlayerIn(state.campaignDoc, token.sheetId) || state.vttKeypair?.routeId || state.localActor || "gm";
  await dispatchCampaignOp(state, "TOKEN_UPSERT", { sceneId: scene.sceneId, token: { ...token, ...at, ownerRouteId } }, { store });
  state.mapNotice = token.layer === "gm" ? `Token "${token.name}" adicionado à Camada do Mestre (oculto).` : `Token "${token.name}" adicionado ao mapa.`;
  return getActiveScene(state);
}

/**
 * Clique em "Adicionar ao mapa" da bandeja (`data-dungeon="tray-add"`).
 * @param {object} state Estado da sessão.
 * @param {HTMLElement} el Botão clicado (`data-tray-kind`, `data-sheet-id` e, para dar uma peça, `data-token-id`).
 * @param {{store?: object}} [opts={}] Opções da tela (`store`).
 * @returns {Promise<object>} Cena ativa depois da operação.
 */
export function handleTrayAdd(state, el, opts = {}) {
  const root = el.closest?.("[data-token-tray]");
  const spec = el.dataset.trayKind === "sheet"
    ? { kind: "sheet", sheetId: el.dataset.sheetId || "", tokenId: el.dataset.tokenId || "" }
    : { kind: "simple", name: root?.querySelector?.("#dungeon-tray-name")?.value, hidden: Boolean(root?.querySelector?.("#dungeon-tray-hidden")?.checked) };
  return addTrayToken(state, spec, { store: opts.store, viewport: mapViewportOf(el) });
}

/**
 * Envio do formulário "Adicionar Token" da Mesa (nome e camada). O token nasce perto do centro do mapa na tela.
 * @param {object} state Estado da sessão.
 * @param {HTMLFormElement|object} form Formulário.
 * @param {{ viewOpts: object, settle: (p: Promise<any>, o?: object) => any }} ctx Contexto de redraw.
 * @returns {Promise<any>|undefined} Promessa de liquidação, ou `undefined` sem nome.
 */
export function submitAddToken(state, form, ctx) {
  const name = String(form?.querySelector?.("#dungeon-token-name")?.value ?? "").trim();
  const layer = String(form?.querySelector?.("#dungeon-token-layer")?.value ?? "player").trim();
  const viewOpts = { store: ctx.viewOpts.store, viewport: mapViewportOf(form) };
  return name ? ctx.settle(addTokenToScene(state, { name, layer }, viewOpts)) : undefined;
}
