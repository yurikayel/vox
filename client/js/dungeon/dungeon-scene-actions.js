/**
 * @file Operações da Entrega 2 (Mapa 2D, tokens, portas, Camada GM, blobs de mapa, convite P2P, montagem do `<canvas>`
 * e desmontagem da tela da Mesa ao trocar de rota ou sair do subVersus).
 * Também a casa onde nasce um token novo (a casa livre do andar ativo mais perto do centro do mapa na tela), conta pura
 * que só usa as funções públicas da geometria da Mesa (`vtt-geometry.js`), que não muda aqui.
 * @module dungeon/dungeon-scene-actions
 */
import { attachCanvasInput } from "./canvas-input.js";
import { renderSceneToCanvas } from "./canvas-renderer.js";
import { hasStoredViewerRole, saveDungeonPrefs } from "./dungeon-persistence.js";
import { loadTokenAvatars, releaseSharedAvatars, sharedAvatarCache, tokenFichaRenderOpts } from "./canvas-token-layers.js";
import { releaseMapBitmap, resolveMapBitmap } from "./map-image-size.js";
import { dispatchCampaignOp, roomToken, stillInRoom } from "./dungeon-sync-bridge.js";
import { cellToWorldCenter, clampTokenToFloor, clampZoom, createCamera, screenToWorld, snapWorldToCell } from "./vtt-geometry.js";
import { createDefaultScene } from "./vtt-scene-schema.js";
import { getDefaultVttStore } from "./vtt-store.js";
import { judgePlayerMove } from "./vtt-tactics-reducer.js";
import { buildRoomInviteHref, generateRoomKey } from "./vtt-sync-codec.js";
import { hostInviteNotice, hostKeypairFor, persistCampaignForHost, wireHostSyncPeer } from "./vtt-host-wire.js";
import { assertTableWrite } from "./table-age-gate.js";
import { MEDIA_DENIED_MESSAGE, mediaAllowed } from "../age-gate.js";

/**
 * Retorna a cena ativa da sessão, garantindo fallback para a cena padrão da Cripta.
 * @param {object} state Estado da sessão.
 * @returns {object} `SceneDoc` ativa.
 */
export function getActiveScene(state) {
  if (state?.scene?.floors?.length) return state.scene;
  const fromDoc = state?.campaignDoc?.scenesById?.[state.campaignDoc.activeSceneId];
  if (fromDoc?.floors?.length) return fromDoc;
  const fallback = createDefaultScene(state?.localActor || "local");
  if (state) state.scene = fallback;
  return fallback;
}

/**
 * Salva uma imagem de mapa deduplicada por SHA-256 no `VttStore` e vincula ao piso ativo da cena.
 * @param {object} state Estado da sessão.
 * @param {{ bytes: Uint8Array, mime?: string, widthPx?: number, heightPx?: number }} fileSpec Dados da imagem.
 * @param {object} [opts={}] Opções (`store`).
 * @returns {Promise<{ sha256: string, deduplicated: boolean }>} Hash e status de deduplicação.
 */
export async function uploadSceneMapBlob(state, fileSpec, opts = {}) {
  if (!mediaAllowed()) {
    state.mapNotice = MEDIA_DENIED_MESSAGE;
    throw new Error(MEDIA_DENIED_MESSAGE);
  }
  const store = opts.store || getDefaultVttStore();
  const { checkMapUpload, mapNoticeFor } = await import("./map-image-size.js");
  const check = checkMapUpload(fileSpec.bytes);
  if (!check.ok) {
    state.mapNotice = check.reason;
    throw new Error(check.reason);
  }
  const saved = await store.putBlob(fileSpec.bytes, fileSpec.mime || "image/png");
  const scene = getActiveScene(state);
  await dispatchCampaignOp(state, "SCENE_MAP_SET", {
    sceneId: scene.sceneId,
    floorZ: scene.activeFloorZ,
    mapBlobHash: saved.sha256,
    widthPx: fileSpec.widthPx ?? check.widthPx,
    heightPx: fileSpec.heightPx ?? check.heightPx,
  }, { store });
  state.mapNotice = mapNoticeFor(saved);
  return saved;
}

const DEFAULT_FLOOR_W = 768;
const DEFAULT_FLOOR_H = 576;

/** Colunas e linhas do andar: a última casa válida, presa ao andar pela própria geometria, mais um. */
function floorCellCount(floor) {
  const last = clampTokenToFloor(1e9, 1e9, 1, floor);
  return { cols: last.x + 1, rows: last.y + 1 };
}

function occupiedCells(floor, tokens) {
  const z = Number(floor?.z) || 0;
  const taken = new Set();
  for (const t of tokens || []) {
    if ((Number(t?.floorZ) || 0) !== z) continue;
    const size = Math.max(1, Math.trunc(Number(t.sizeCells) || 1));
    for (let i = 0; i < size * size; i += 1) taken.add(`${t.x + (i % size)},${t.y + Math.floor(i / size)}`);
  }
  return taken;
}

/**
 * Casa livre do andar mais perto de um ponto do mundo (distância de centro a centro, grade quadrada ou hex).
 * Casas cobertas por tokens do mesmo andar, inclusive os grandes, contam como ocupadas. No empate vale a primeira na
 * leitura (linha a linha, da esquerda para a direita). Sem nenhuma casa livre, a casa do ponto, presa ao andar.
 * @param {{ z?: number, widthPx?: number, heightPx?: number, grid?: object }} floor Andar.
 * @param {Array<{ x: number, y: number, sizeCells?: number, floorZ?: number }>} tokens Tokens da cena.
 * @param {{ wx: number, wy: number }} point Ponto no mundo (pixels do mapa).
 * @returns {{ x: number, y: number }} Coluna e linha da casa.
 */
export function nearestFreeCell(floor, tokens, point) {
  const grid = floor?.grid || {};
  const { cols, rows } = floorCellCount(floor);
  const taken = occupiedCells(floor, tokens);
  let best = null;
  let bestDist = Infinity;
  for (let i = 0; i < cols * rows; i += 1) {
    const x = i % cols;
    const y = Math.floor(i / cols);
    const c = cellToWorldCenter(x, y, grid);
    const dist = (c.wx - point.wx) ** 2 + (c.wy - point.wy) ** 2;
    if (dist < bestDist && !taken.has(`${x},${y}`)) [best, bestDist] = [{ x, y }, dist];
  }
  if (best) return best;
  const snap = snapWorldToCell(point.wx, point.wy, grid);
  return clampTokenToFloor(snap.x, snap.y, 1, floor);
}

/**
 * Ponto do mundo no centro do mapa que está na tela. Sem o tamanho da tela (mapa ainda não desenhado), o centro do andar.
 * @param {{ widthPx?: number, heightPx?: number }} floor Andar.
 * @param {{ panX: number, panY: number, zoom: number }|null|undefined} camera Câmera atual.
 * @param {{ w: number, h: number }|null|undefined} viewport Tamanho do mapa na tela, em pixels CSS.
 * @returns {{ wx: number, wy: number }} Ponto no mundo.
 */
export function viewCenterWorld(floor, camera, viewport) {
  const w = Number(viewport?.w) || 0;
  const h = Number(viewport?.h) || 0;
  if (w > 0 && h > 0) return screenToWorld(w / 2, h / 2, createCamera(camera || {}));
  return { wx: (Number(floor?.widthPx) || DEFAULT_FLOOR_W) / 2, wy: (Number(floor?.heightPx) || DEFAULT_FLOOR_H) / 2 };
}

/**
 * Casa onde um token novo nasce: a posição pedida, se veio inteira; se não, a casa livre do andar ativo mais perto do
 * centro do mapa que está na tela.
 * @param {{ floors: object[], activeFloorZ?: number, tokens?: object[] }} scene Cena ativa.
 * @param {{ x?: number, y?: number }|null|undefined} wanted Posição pedida (opcional).
 * @param {{ panX: number, panY: number, zoom: number }|null|undefined} camera Câmera atual.
 * @param {{ w: number, h: number }|null|undefined} viewport Tamanho do mapa na tela, em pixels CSS.
 * @returns {{ x: number, y: number }} Coluna e linha.
 */
export function spawnCellNearView(scene, wanted, camera, viewport) {
  if (Number.isFinite(wanted?.x) && Number.isFinite(wanted?.y)) return { x: wanted.x, y: wanted.y };
  const floor = scene.floors.find((f) => f.z === scene.activeFloorZ) || scene.floors[0];
  return nearestFreeCell(floor, scene.tokens, viewCenterWorld(floor, camera, viewport));
}

function resolveTokenOwner(state, layer) {
  if (layer === "gm") return state.vttKeypair?.routeId || "gm";
  return state.vttKeypair?.routeId || state.localActor || "local";
}

/**
 * Adiciona um token na cena ativa (na camada `player` ou `gm`). Sem `x` e `y`, nasce na casa livre mais perto do centro do mapa na tela.
 * @param {object} state Estado da sessão.
 * @param {{ name: string, layer?: "player"|"gm", x?: number, y?: number, color?: string, hpMax?: number, sizeCells?: number }} rawToken Dados do token.
 * @param {object} [opts={}] Opções (`store`, `viewport`: tamanho do mapa na tela `{ w, h }`).
 * @returns {Promise<object>} Cena atualizada.
 */
export async function addTokenToScene(state, rawToken, opts = {}) {
  const store = opts.store || getDefaultVttStore();
  const scene = getActiveScene(state);
  const name = String(rawToken?.name || "").trim();
  if (!name) return scene;
  const layer = rawToken.layer === "gm" && state.viewerRole === "gm" ? "gm" : "player";
  const hpMax = Math.max(1, Math.trunc(Number(rawToken.hpMax) || 20));
  await dispatchCampaignOp(state, "TOKEN_UPSERT", {
    sceneId: scene.sceneId,
    token: {
      name,
      layer,
      ...spawnCellNearView(scene, rawToken, state.camera, opts.viewport),
      color: rawToken.color,
      sizeCells: rawToken.sizeCells ?? 1,
      hpMax,
      hpCurrent: hpMax,
      ownerRouteId: resolveTokenOwner(state, layer),
    },
  }, { store });
  state.mapNotice = layer === "gm" ? `Token "${name}" adicionado à Camada do Mestre (oculto).` : `Token "${name}" adicionado ao mapa.`;
  return getActiveScene(state);
}

/**
 * Atualiza propriedades de combate de um token existente (PV, cor, tamanho, visibilidade de PV).
 * @param {object} state Estado da sessão.
 * @param {string} tokenId Identificador do token.
 * @param {object} patch Campos parciais (`hpCurrent`, `hpMax`, `hpVisible`, `color`, `sizeCells`).
 * @param {object} [opts={}] Opções (`store`).
 * @returns {Promise<object>} Cena atualizada.
 */
export async function updateTokenPropsInScene(state, tokenId, patch = {}, opts = {}) {
  const store = opts.store || getDefaultVttStore();
  const scene = getActiveScene(state);
  const tok = (scene.tokens || []).find((t) => t.tokenId === tokenId);
  if (!tok) return scene;
  const hpMax = Math.max(1, Math.trunc(Number(patch.hpMax ?? tok.hpMax) || 20));
  const rawCur = patch.hpCurrent !== undefined ? Number(patch.hpCurrent) : Number(tok.hpCurrent ?? hpMax);
  const hpCurrent = Math.max(0, Math.min(hpMax, Number.isFinite(rawCur) ? Math.trunc(rawCur) : hpMax));
  await dispatchCampaignOp(state, "TOKEN_UPSERT", {
    sceneId: scene.sceneId,
    token: {
      ...tok,
      hpMax,
      hpCurrent,
      hpVisible: patch.hpVisible || tok.hpVisible,
      color: patch.color || tok.color,
      sizeCells: patch.sizeCells ? Math.max(1, Math.min(4, Math.trunc(Number(patch.sizeCells)))) : tok.sizeCells,
    },
  }, { store });
  state.mapNotice = `Token "${tok.name}" atualizado (Vida ${hpCurrent}/${hpMax}).`;
  return getActiveScene(state);
}

/** Aviso de quem joga ao levar a peça para a névoa. @type {string} */
export const FOG_NOTICE = "A névoa cobre esse lugar. A peça ficou onde estava.";

/**
 * Na mesa de outra pessoa, avisa e segura a op que levaria a própria peça para debaixo da névoa; o Mestre a recusaria.
 * @param {object} state Estado da sessão.
 * @param {"TOKEN_MOVE"|"TOKEN_CHANGE_FLOOR"} type Tipo da op.
 * @param {object} payload Carga da op.
 * @returns {boolean} `true` quando a op não deve sair.
 */
export function stoppedByFog(state, type, payload) {
  if (state.joinMode !== "p2p_player" || !state.campaignDoc) return false;
  const stopped = judgePlayerMove(state.campaignDoc, { type, payload, actor: state.vttKeypair?.routeId }) === "fog";
  if (stopped) state.rollError = FOG_NOTICE;
  else if (state.rollError === FOG_NOTICE) state.rollError = "";
  return stopped;
}

/**
 * Move um token para a célula `(x, y)` na cena ativa e persiste/sincroniza a operação.
 * @param {object} state Estado da sessão.
 * @param {string} tokenId Identificador do token.
 * @param {number} x Nova coluna.
 * @param {number} y Nova linha.
 * @param {object} [opts={}] Opções (`store`).
 * @returns {Promise<object>} Cena atualizada.
 */
export async function moveTokenInScene(state, tokenId, x, y, opts = {}) {
  const store = opts.store || getDefaultVttStore();
  const scene = getActiveScene(state);
  const payload = { sceneId: scene.sceneId, tokenId, x, y };
  if (stoppedByFog(state, "TOKEN_MOVE", payload)) return scene;
  await dispatchCampaignOp(state, "TOKEN_MOVE", payload, { store });
  if (tokenId === "tok-lyra") state.playerPos = { x: Math.max(0, Math.min(4, x)), y: Math.max(0, Math.min(4, y)) };
  return getActiveScene(state);
}

/**
 * Desloca um token em `(dx, dy)` células (suporte acessível por teclado/botões direcionais).
 * @param {object} state Estado da sessão.
 * @param {string} tokenId Identificador do token.
 * @param {number} dx Deslocamento horizontal (`-1`, `0`, `1`).
 * @param {number} dy Deslocamento vertical (`-1`, `0`, `1`).
 * @param {object} [opts={}] Opções (`store`).
 * @returns {Promise<object>} Cena atualizada.
 */
export async function nudgeTokenInScene(state, tokenId, dx, dy, opts = {}) {
  const scene = getActiveScene(state);
  const tok = (scene.tokens || []).find((t) => t.tokenId === tokenId);
  if (!tok) return scene;
  const floor = scene.floors.find((f) => f.z === scene.activeFloorZ) || scene.floors[0];
  const next = clampTokenToFloor(tok.x + Number(dx || 0), tok.y + Number(dy || 0), tok.sizeCells, floor);
  return moveTokenInScene(state, tokenId, next.x, next.y, opts);
}

/**
 * Adiciona uma porta na grade do piso ativo (`DOOR_UPSERT`).
 * @param {object} state Estado da sessão.
 * @param {{ x1: number, y1: number, x2: number, y2: number, state?: string }} doorSpec Geometria e estado da porta.
 * @param {object} [opts={}] Opções (`store`).
 * @returns {Promise<object>} Cena atualizada.
 */
export async function addDoorToScene(state, doorSpec, opts = {}) {
  const store = opts.store || getDefaultVttStore();
  const scene = getActiveScene(state);
  await dispatchCampaignOp(state, "DOOR_UPSERT", {
    sceneId: scene.sceneId,
    floorZ: scene.activeFloorZ,
    door: doorSpec,
  }, { store });
  state.mapNotice = `Porta (${doorSpec.state || "closed"}) adicionada ao piso.`;
  return getActiveScene(state);
}

/**
 * Alterna um token entre Camada do Mestre (`gm`) e Camada dos Jogadores (`player`).
 * @param {object} state Estado da sessão.
 * @param {string} tokenId Identificador do token.
 * @param {object} [opts={}] Opções (`store`).
 * @returns {Promise<object>} Cena atualizada.
 */
export async function toggleTokenLayerInScene(state, tokenId, opts = {}) {
  const store = opts.store || getDefaultVttStore();
  const scene = getActiveScene(state);
  const tok = (scene.tokens || []).find((t) => t.tokenId === tokenId);
  if (!tok) return scene;
  const nextLayer = tok.layer === "gm" ? "player" : "gm";
  await dispatchCampaignOp(state, "TOKEN_LAYER_SET", { sceneId: scene.sceneId, tokenId, layer: nextLayer }, { store });
  state.mapNotice = nextLayer === "player"
    ? `Token "${tok.name}" revelado para os jogadores.`
    : `Token "${tok.name}" ocultado na Camada do Mestre.`;
  return getActiveScene(state);
}

/**
 * Remove um token da cena ativa.
 * @param {object} state Estado da sessão.
 * @param {string} tokenId Identificador do token.
 * @param {object} [opts={}] Opções (`store`).
 * @returns {Promise<object>} Cena atualizada.
 */
export async function removeTokenFromScene(state, tokenId, opts = {}) {
  const store = opts.store || getDefaultVttStore();
  const scene = getActiveScene(state);
  if (state.selectedTokenId === tokenId) state.selectedTokenId = "";
  await dispatchCampaignOp(state, "TOKEN_REMOVE", { sceneId: scene.sceneId, tokenId }, { store });
  return getActiveScene(state);
}

/**
 * Alterna o tipo de grade da cena ativa entre `square` e `hex`.
 * @param {object} state Estado da sessão.
 * @param {object} [opts={}] Opções (`store`).
 * @returns {Promise<object>} Cena atualizada.
 */
export async function toggleSceneGridType(state, opts = {}) {
  const store = opts.store || getDefaultVttStore();
  const scene = getActiveScene(state);
  const floor = scene.floors.find((f) => f.z === scene.activeFloorZ) || scene.floors[0];
  const nextType = floor?.grid?.type === "hex" ? "square" : "hex";
  await dispatchCampaignOp(state, "SCENE_MAP_SET", { sceneId: scene.sceneId, floorZ: scene.activeFloorZ, grid: { type: nextType } }, { store });
  return getActiveScene(state);
}

/**
 * Gera um convite P2P local (`#/dungeon/entrar/:id?gm=...#k=...`), garante campanha salva no `VttStore`
 * e ativa o par de sincronização GM com broadcast ao vivo via `BroadcastChannel`, ou pela rede quando
 * `state.mesaRede` ("Jogadores em outros celulares") está marcado: aí o link ganha a marca `&r=1`. Se a sessão trocar
 * de campanha no meio de um `await`, o convite desiste e devolve `""`: a chave, a sala e o aviso não vão para a campanha aberta agora.
 * @param {object} state Estado da sessão.
 * @param {object} [opts={}] Opções (`store`, `onSyncUpdate`, `network` para ajustar o transporte em testes).
 * @returns {Promise<string>} Link de convite gerado; `""` quando a sessão trocou de campanha no meio.
 */
export async function generateTableInvite(state, opts = {}) {
  assertTableWrite(opts.ageGate);
  const store = opts.store || getDefaultVttStore();
  const room = roomToken(state);
  const pair = await hostKeypairFor(state, opts, store);
  if (!stillInRoom(state, room)) return ""; // trocou de campanha no meio: a chave deste convite não vai para a outra
  state.vttKeypair = pair;
  const roomKey = state.roomKey || generateRoomKey();
  state.roomKey = roomKey;
  const tableId = await persistCampaignForHost(state, pair, store, room);
  if (!tableId) return "";
  if (state.viewerRole === "gm" && !hasStoredViewerRole()) saveDungeonPrefs({ viewerRole: "gm" });
  state.inviteHref = buildRoomInviteHref({ tableId, gmRouteId: pair.routeId, roomKey, rede: Boolean(state.mesaRede) });
  if (!state.syncPeer) await wireHostSyncPeer(state, opts, { pair, tableId, roomKey, store });
  if (!stillInRoom(state, { ...room, tableId })) return "";
  state.campaignNotice = hostInviteNotice(state);
  return state.inviteHref;
}

/**
 * Calcula câmera ajustada (`fit`) para enquadrar o piso inteiro no tamanho atual do `<canvas>`.
 * @param {HTMLCanvasElement|object} canvas Elemento `<canvas>`.
 * @param {object} floor Piso ativo (`widthPx`, `heightPx`).
 * @returns {{ panX: number, panY: number, zoom: number }} Câmera centralizada.
 */
export function computeFitCamera(canvas, floor) {
  const cssW = Number(canvas?.clientWidth || canvas?.width) || 768;
  const cssH = Number(canvas?.clientHeight || canvas?.height) || 420;
  const fw = Math.max(256, Number(floor?.widthPx) || 768);
  const fh = Math.max(256, Number(floor?.heightPx) || 576);
  const zoom = clampZoom(Math.min((cssW - 16) / fw, (cssH - 16) / fh, 1));
  return {
    zoom,
    panX: Math.round((cssW - fw * zoom) / 2),
    panY: Math.round((cssH - fh * zoom) / 2),
  };
}

/**
 * Agrupa os pedidos de desenho no próximo quadro: o `pointermove` chega mais vezes que a tela atualiza, e cada desenho
 * completo (mapa, grade, tokens, névoa) custa de milissegundos a dezenas deles num celular. Sem `requestAnimationFrame`
 * (testes em Node) desenha na hora.
 * @param {() => void} draw Desenho completo.
 * @returns {{ schedule: () => void, cancel: () => void }} `schedule` pede um desenho no próximo quadro; `cancel` descarta o pedido e os seguintes (o `<canvas>` saiu da tela).
 */
function createFrameScheduler(draw) {
  let id = 0;
  let dead = false;
  return {
    schedule() {
      if (dead) return undefined;
      const raf = globalThis.requestAnimationFrame;
      if (typeof raf !== "function") return draw();
      if (id) return undefined;
      id = raf(() => { id = 0; draw(); });
      return undefined;
    },
    cancel() {
      dead = true;
      if (id) globalThis.cancelAnimationFrame?.(id);
      id = 0;
    },
  };
}

function syncZoomBadge(container, zoom) {
  const el = container?.querySelector?.("[data-dungeon-zoom-label]");
  if (el) el.textContent = `${Math.round((Number(zoom) || 1) * 100)}%`;
}

function buildCanvasCallbacks(container, state, ov, draw, opts) {
  const store = opts.store || getDefaultVttStore();
  const refresh = () => opts.onStateMutated?.();
  return {
    getScene: () => getActiveScene(state),
    getCamera: () => createCamera(state.camera),
    getViewerRole: () => (state.viewerRole === "gm" ? "gm" : "player"),
    getTool: () => state.activeTool || "select",
    onCameraChange: (cam) => { state.camera = cam; state._cameraTouched = true; syncZoomBadge(container, cam.zoom); draw(); },
    onSelectToken: (tokId) => { state.selectedTokenId = tokId; ov.moveTarget = null; draw(); },
    onFloorTap: (cell) => {
      if (!tokenFichaRenderOpts(state, getActiveScene(state), ov).movePreview) return false;
      ov.moveTarget = cell;
      draw();
      return true;
    },
    onSelectCommitted: (tokId) => { state.selectedTokenId = tokId; refresh(); },
    onDragPreview: (prev) => { ov.dragPreview = prev; draw(); },
    onTokenMove: (tokId, x, y) => { moveTokenInScene(state, tokId, x, y, { store }).then(refresh); },
    onRulerChange: (r) => { ov.ruler = r; draw(); },
    onDraftStroke: (s) => { ov.draftStroke = s; draw(); },
    onFogPreview: (r) => { ov.draftFogRect = r; draw(); },
    onAoePreview: (a) => { ov.draftAoe = a; draw(); },
    onDoorToggle: (id) => { opts.onDoorToggle?.(id)?.then?.(refresh); },
    onDrawingCommit: (pts) => { opts.onDrawingCommit?.(pts)?.then?.(refresh); },
    onFogReveal: (rect) => { opts.onFogReveal?.(rect)?.then?.(refresh); },
    onAoeCommit: (aoe) => { opts.onAoeCommit?.(aoe)?.then?.(refresh); },
  };
}

function maybeApplyInitialFitCamera(container, canvas, state, scene) {
  const floor = scene.floors.find((f) => f.z === scene.activeFloorZ) || scene.floors[0];
  if (!state._cameraTouched && floor && canvas.clientWidth && canvas.clientHeight) {
    state.camera = computeFitCamera(canvas, floor);
    syncZoomBadge(container, state.camera.zoom);
  }
}

function observeCanvasResize(canvas, onResize) {
  if (typeof globalThis.ResizeObserver !== "function") return () => {};
  const ro = new globalThis.ResizeObserver(() => onResize());
  ro.observe(canvas);
  return () => ro.disconnect?.();
}

/**
 * Monta e conecta o `<canvas>` 2D da Mesa (`renderSceneToCanvas` + `attachCanvasInput` + `ResizeObserver`) de forma idempotente.
 * @param {ParentNode} container Contêiner da tela da Mesa.
 * @param {object} state Estado da sessão.
 * @param {object} [opts={}] Opções (`store`, `onStateMutated`, callbacks táticos).
 * @returns {() => void} Função para desconectar listeners e observadores do canvas atual e parar o carregamento dos retratos.
 */
export function mountSceneCanvas(container, state, opts = {}) {
  const canvas = container?.querySelector?.("#dungeon-vtt-canvas");
  if (!canvas || typeof canvas.getContext !== "function") return () => {};
  const store = opts.store || getDefaultVttStore();
  const scene = getActiveScene(state);
  maybeApplyInitialFitCamera(container, canvas, state, scene);
  const ov = { mapImage: null, dragPreview: null, draftStroke: null, draftFogRect: null, draftAoe: null, ruler: null, avatars: sharedAvatarCache(), moveTarget: null };
  /**
   * Redesenha a cena ativa no canvas com a câmera e o estado de sobreposição atuais.
   *
   * @returns {void}
   */
  const draw = () => renderSceneToCanvas(canvas, getActiveScene(state), {
    camera: createCamera(state.camera),
    viewerRole: state.viewerRole === "gm" ? "gm" : "player",
    selectedTokenId: state.selectedTokenId || "",
    notes: state.notes || [],
    ...tokenFichaRenderOpts(state, getActiveScene(state), ov),
    ...ov,
  });
  const frames = createFrameScheduler(draw);
  draw();
  resolveMapBitmap(scene, store).then((bmp) => { if (bmp) { ov.mapImage = bmp; frames.schedule(); } }).catch(() => {});
  const stop = new AbortController();
  loadTokenAvatars(scene, store, ov.avatars, stop.signal).then((n) => { if (n) frames.schedule(); }).catch(() => {});
  const detachInput = attachCanvasInput(canvas, buildCanvasCallbacks(container, state, ov, frames.schedule, opts));
  const detachResize = observeCanvasResize(canvas, () => { maybeApplyInitialFitCamera(container, canvas, state, getActiveScene(state)); frames.schedule(); });
  return () => {
    stop.abort();
    frames.cancel();
    detachInput();
    detachResize();
  };
}

/** Desconector do canvas 2D por contêiner (toques, `ResizeObserver` e quadro pendente). */
export const CANVAS_DETACHERS = new WeakMap();
/** Lente 3D viva por contêiner (o `innerHTML` do redesenho apaga o DOM, não a lente). */
export const DIORAMA_OVERLAYS = new WeakMap();
/** Valor de `data-dungeon-wired` do contêiner que saiu da tela. */
const UNMOUNTED = "off";

/**
 * Diz se o contêiner já saiu da tela: o redesenho de uma tarefa que assenta depois da saída não remonta nada.
 * @param {{dataset?: object}} container Contêiner da Mesa.
 * @returns {boolean}
 */
export function isDungeonUnmounted(container) {
  return container?.dataset?.dungeonWired === UNMOUNTED;
}

/**
 * Desmonta a tela da Mesa montada no contêiner: solta o canvas 2D (quadro pendente, toques, `ResizeObserver`), destrói
 * a lente 3D (que devolve o contexto WebGL2) e desliga o redesenho pela sincronia, se ainda for o desta tela. A sessão
 * (campanha, ficha e sincronia) continua viva para a próxima tela.
 * @param {{dataset?: object}} container Contêiner da Mesa.
 * @param {object} state Estado da sessão.
 * @param {Function} onSync Redesenho pela sincronia que esta tela registrou em `state._onSyncUpdate`.
 * @returns {void}
 */
export function unmountDungeonContainer(container, state, onSync) {
  CANVAS_DETACHERS.get(container)?.();
  CANVAS_DETACHERS.delete(container);
  DIORAMA_OVERLAYS.get(container)?.destroy();
  DIORAMA_OVERLAYS.delete(container);
  if (state._onSyncUpdate === onSync) state._onSyncUpdate = null;
  if (container.dataset) container.dataset.dungeonWired = UNMOUNTED;
}

/**
 * Fecha o que só vale dentro do subVersus: os bitmaps decodificados do mapa e dos retratos. A volta decodifica de novo.
 * A sincronia da mesa fica como está.
 * @returns {void}
 */
export function leaveDungeonArea() {
  releaseSharedAvatars();
  releaseMapBitmap();
}
