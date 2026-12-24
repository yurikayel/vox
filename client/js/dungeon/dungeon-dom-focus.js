/**
 * @file Utilitários de foco acessível, preservação de `<details>`, scroll da crônica, cópia de convite e overlay 3D pós-redraw.
 * @module dungeon/dungeon-dom-focus
 */

/**
 * Monta URL completa de convite P2P preservando origem/caminho quando disponível no navegador.
 * @param {string} inviteHref Hash relativo `#/dungeon/entrar/...`.
 * @returns {string} URL completa ou hash relativo em ambiente sem `location`.
 */
export function buildFullInviteUrl(inviteHref) {
  const raw = String(inviteHref || "").trim();
  if (!raw) return "";
  const loc = globalThis.location;
  if (loc?.origin && loc.origin !== "null") {
    return `${loc.origin}${loc.pathname || "/"}${raw}`;
  }
  return raw;
}

/**
 * Copia o link completo de convite P2P para a área de transferência do navegador.
 * @param {object} state Estado da sessão dungeon.
 * @returns {Promise<boolean>} `true` quando copiado com sucesso.
 */
export async function copyInviteLinkToClipboard(state) {
  const url = buildFullInviteUrl(state.inviteHref);
  if (!url) return false;
  try {
    if (typeof globalThis.navigator?.clipboard?.writeText === "function") {
      await globalThis.navigator.clipboard.writeText(url);
      state.campaignNotice = "Link de convite copiado para a área de transferência.";
      return true;
    }
  } catch {
    /* fallback abaixo */
  }
  state.campaignNotice = "Selecione e copie o link de convite manualmente.";
  return false;
}

/**
 * Seletor estável do controle que tem o foco (`#id`, ou `[data-dungeon=…]` com os atributos que o identificam e a zona),
 * para reencontrá-lo depois que a tela é redesenhada.
 * @param {HTMLElement|object|null} el Controle com o foco.
 * @returns {string} Seletor CSS, ou `""` se o elemento não tem como ser reencontrado.
 */
export function buildFocusSelector(el) {
  if (!el || typeof el !== "object") return "";
  if (el.id) return `#${el.id}`;
  const action = el.dataset?.dungeon;
  if (!action) return "";
  const attrs = [
    ["data-token-id", el.dataset.tokenId],
    ["data-item-id", el.dataset.itemId],
    ["data-ability", el.dataset.ability],
    ["data-action-id", el.dataset.actionId],
    ["data-mode", el.dataset.mode],
    ["data-tool", el.dataset.tool],
    ["data-condition-id", el.dataset.conditionId],
    ["data-floor-z", el.dataset.floorZ],
    ["data-note-id", el.dataset.noteId],
    ["data-preset", el.dataset.preset],
    ["data-favorite-key", el.dataset.favoriteKey],
    ["data-focus-zone", el.dataset.focusZone],
  ].filter(([, v]) => v !== undefined && v !== "");
  const suffix = attrs.map(([k, v]) => `[${k}="${String(v).replace(/"/g, "")}"]`).join("");
  return `[data-dungeon="${action}"]${suffix}`;
}

function captureActiveDraft(active, inside) {
  if (!inside || !active?.id || typeof active.value !== "string" || active.type === "password") return null;
  return { id: active.id, value: active.value };
}

function captureDetailsMap(container) {
  const detailsMap = {};
  if (typeof container?.querySelectorAll !== "function") return detailsMap;
  for (const det of container.querySelectorAll("details[data-dungeon-details]")) {
    const key = det.dataset?.dungeonDetails;
    if (key) detailsMap[key] = Boolean(det.open);
  }
  for (const radio of container.querySelectorAll("input[data-dungeon-tab]")) detailsMap[`tab:${radio.id}`] = Boolean(radio.checked);
  return detailsMap;
}

/**
 * Captura foco atual, rascunho digitado e estado aberto/fechado dos `<details>` antes de redesenhar o contêiner.
 * @param {HTMLElement|object} container Contêiner raiz do Dungeon.
 * @returns {{ focusSel: string, activeDraft: { id: string, value: string }|null, detailsMap: Record<string, boolean>, prevTurns: number }} Snapshot leve.
 */
export function captureUiViewState(container) {
  const doc = container?.ownerDocument || globalThis.document;
  const active = doc?.activeElement;
  const inside = Boolean(active && typeof container?.contains === "function" && container.contains(active));
  const prevTurns = typeof container?.querySelectorAll === "function"
    ? container.querySelectorAll(".dungeon-turn-card").length
    : 0;
  return {
    focusSel: inside ? buildFocusSelector(active) : "",
    activeDraft: captureActiveDraft(active, inside),
    detailsMap: captureDetailsMap(container),
    prevTurns,
  };
}

function restoreDetailsStates(container, detailsMap) {
  if (!detailsMap || typeof container.querySelectorAll !== "function") return;
  for (const det of container.querySelectorAll("details[data-dungeon-details]")) {
    const key = det.dataset?.dungeonDetails;
    if (key && key in detailsMap) det.open = detailsMap[key];
  }
  for (const radio of container.querySelectorAll("input[data-dungeon-tab]")) {
    const key = `tab:${radio.id}`;
    if (key in detailsMap) radio.checked = detailsMap[key];
  }
}

function autoScrollChronicle(container, prevTurns) {
  const list = container.querySelector(".dungeon-chronicle-list");
  if (!list || typeof list.scrollHeight !== "number" || typeof container.querySelectorAll !== "function") return;
  const curTurns = container.querySelectorAll(".dungeon-turn-card").length;
  if (curTurns > (prevTurns || 0)) list.scrollTop = list.scrollHeight;
}

function restoreActiveDraft(container, activeDraft, preserveDraft) {
  if (!preserveDraft || !activeDraft?.id) return;
  const input = container.querySelector(`#${activeDraft.id}`);
  if (input && typeof input.value === "string" && !input.value) input.value = activeDraft.value;
}

/**
 * Restaura estado de `<details>`, rascunho de entrada, foco de teclado e auto-scroll da crônica após redesenhar.
 * @param {HTMLElement|object} container Contêiner raiz do Dungeon.
 * @param {{ focusSel?: string, activeDraft?: { id: string, value: string }|null, detailsMap?: Record<string, boolean>, prevTurns?: number }} snap Snapshot capturado.
 * @param {string} [focusOverride=""] Seletor explícito prioritário.
 * @param {boolean} [preserveDraft=false] Se `true`, preserva texto ainda não submetido no input focado.
 * @returns {void}
 */
export function restoreUiViewState(container, snap = {}, focusOverride = "", preserveDraft = false) {
  if (!container || typeof container.querySelector !== "function") return;
  restoreDetailsStates(container, snap.detailsMap);
  autoScrollChronicle(container, snap.prevTurns);
  restoreActiveDraft(container, snap.activeDraft, preserveDraft);
  const sel = focusOverride || snap.focusSel || "";
  if (!sel) return;
  try {
    (container.querySelector(sel) || container.querySelector(withoutFocusZone(sel)))?.focus?.();
  } catch {
    /* seletor opcional */
  }
}

/**
 * Para onde vai o foco quando o botão `el` (um × da lista) some no redesenho: o × do vizinho seguinte; se `el` era o último,
 * o do anterior; se a lista esvaziou, o título da seção (`headingSel`, com `tabindex="-1"`). Lê o DOM de antes da remoção.
 * @param {HTMLElement|object} container Contêiner raiz do Dungeon.
 * @param {HTMLElement|object} el Botão de remover que foi acionado.
 * @param {string} headingSel Seletor do título da seção, reserva quando não sobra vizinho.
 * @returns {string} Seletor do próximo foco.
 */
export function neighborFocusSelector(container, el, headingSel) {
  const action = el?.dataset?.dungeon;
  if (!action || typeof container?.querySelectorAll !== "function") return headingSel;
  const peers = Array.from(container.querySelectorAll(`[data-dungeon="${action}"]`));
  const at = peers.indexOf(el);
  const neighbor = at < 0 ? null : peers[at + 1] || peers[at - 1];
  return (neighbor && buildFocusSelector(neighbor)) || headingSel;
}

/** Título da lista de ações da Ficha (`tabindex="-1"`): para onde vai o foco quando a última ação some. */
export const ACTIONS_HEADING_SELECTOR = '[data-actions-focus]';
/** Título da Mochila da Ficha (`tabindex="-1"`): para onde vai o foco quando o último item some. */
export const BACKPACK_HEADING_SELECTOR = '[data-backpack-focus]';

/**
 * Ações cujo foco depende do que há ao redor do botão: `(botão, contêiner) => seletor`, calculado antes da ação, quando o
 * botão ainda está na tela. Complementa `FOCUS_AFTER_ACTION` (seletores fixos); o controlador consulta os dois.
 */
export const NEIGHBOR_FOCUS_RULES = {
  "remove-action": (el, container) => neighborFocusSelector(container, el, ACTIONS_HEADING_SELECTOR),
  "inv-remove": (el, container) => neighborFocusSelector(container, el, BACKPACK_HEADING_SELECTOR),
};

/**
 * O mesmo seletor sem a zona (`[data-focus-zone="…"]`): reserva para quando o controle sumiu da zona no redesenho
 * (equipar tira a célula da grade; desequipar tira o chip) e o foco deve ir ao mesmo item em outra zona, não ao `body`.
 * @param {string} sel Seletor gravado por `captureUiViewState`.
 * @returns {string} Seletor sem a zona (igual a `sel` se não havia zona).
 */
export function withoutFocusZone(sel) {
  return sel.replace(/\[data-focus-zone="[^"]*"\]/, "");
}

/**
 * Diz se o dado 3D aparece para a rolagem. A rolagem "Só para o Mestre" (`gm` ou `blind`) não aparece: o dado 3D toma a
 * tela, e na mesa num aparelho só quem está em volta veria o resultado.
 * @param {object} rollResult Resultado de `rollDiceFormula` (ou `{ ok, attack }`).
 * @param {boolean} enabled Preferência de dados 3D ativa.
 * @returns {boolean} `true` quando o dado 3D deve aparecer.
 */
export function isRollShownIn3d(rollResult, enabled) {
  const payload = rollResult?.attack?.ok ? rollResult.attack : rollResult;
  if (!enabled || !payload?.ok) return false;
  return payload.visibility !== "gm" && payload.visibility !== "blind";
}

/**
 * Dispara o overlay de dados 3D sob demanda após o redesenho da tela (evitando destruição imediata); a rolagem secreta
 * não ganha dado 3D (`isRollShownIn3d`).
 * @param {HTMLElement|object} container Contêiner raiz.
 * @param {object} rollResult Resultado de `rollDiceFormula` (ou `{ ok, attack }`).
 * @param {boolean} enabled Preferência de dados 3D ativa.
 * @returns {Promise<void>}
 */
export async function showDice3dAfterRedraw(container, rollResult, enabled) {
  const payload = rollResult?.attack?.ok ? rollResult.attack : rollResult;
  if (!isRollShownIn3d(rollResult, enabled)) return;
  try {
    const mod = await import("./dice-3d.js");
    mod.mountDice3dOverlay(container, payload);
  } catch {
    /* overlay opcional */
  }
}

/**
 * Entrega o artefato exportado: pelo callback do chamador, ou baixando por um link temporário.
 * @param {{ bytes: Uint8Array, mime: string, filename: string }} artifact Arquivo pronto.
 * @param {Function} [onDownload] Callback que assume a entrega (testes e janelas sem DOM).
 * @returns {*} Retorno do callback, ou `undefined` ao baixar.
 */
export function triggerBrowserDownload(artifact, onDownload) {
  if (typeof onDownload === "function") return onDownload(artifact);
  if (typeof document === "undefined" || typeof URL?.createObjectURL !== "function") return undefined;
  const blob = new Blob([artifact.bytes], { type: artifact.mime });
  const href = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = href;
  a.download = artifact.filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(href), 1500);
  return undefined;
}
