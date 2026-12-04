/**
 * @file Formulário "Pedir teste" do Mestre (SUB-24d): escolhe jogadores, perícia e CD e lança a op `CHECK_REQUEST` pelo
 * caminho normal da campanha. A CD sai oculta por padrão (só entra no log com a revelação) e pode ser pública; o botão "Rolar" do jogador está em `check-roll-ui.js`.
 * @module dungeon/check-request-ui
 */
import { escapeHtml } from "../shared/html.js";
import { dispatchCampaignOp } from "./dungeon-sync-bridge.js";
import { resolveSheetSystem } from "./screen-sheet-derived.js";
import { buildCheckRequestOp } from "./vtt-check-request.js";

const DEFAULT_DC = 12;

/**
 * Alvos possíveis: um por rota dona de ficha. A rota do Mestre também conta (mesa presencial com um aparelho só: as fichas
 * dos jogadores ficam na conta do Mestre, e o Mestre rola trocando para a visão Jogador). Ficha sem dono (campanha nova, antes de salvar) pertence à rota do Mestre, que é quem a criou. Fichas da mesma rota viram um item só, com os nomes juntos.
 * @param {object} state Estado da sessão.
 * @returns {Array<{ routeId: string, name: string, sheetCount: number }>} Um item por rota, na ordem das fichas.
 */
export function listCheckTargets(state) {
  const byRoute = new Map();
  const gmRouteId = String(state.campaignDoc?.gmRouteId || "");
  for (const sheet of Object.values(state.campaignDoc?.sheetsById || {})) {
    const routeId = sheet?.owner_pubkey_p256 || gmRouteId;
    if (!routeId) continue;
    const names = byRoute.get(routeId) || [];
    byRoute.set(routeId, [...names, String(sheet.attributes_lww?.name || "Aventureiro")]);
  }
  return [...byRoute].map(([routeId, names]) => ({ routeId, name: names.join(", "), sheetCount: names.length }));
}

/**
 * Perícias do pacote de sistema da ficha do Mestre (as mesmas que o jogador rola).
 * @param {object} state Estado da sessão.
 * @returns {Array<{ id: string, label: string }>} Perícias; vazio sem pacote.
 */
export function listCheckSkills(state) {
  return (resolveSheetSystem(state.sheet)?.derived.skills || []).map((s) => ({ id: s.id, label: s.label }));
}

/**
 * Mantém o formulário coerente: com CD oculta o campo de CD pública fica desativado (um único valor de CD por vez, o da
 * revelação) e "Todos" marca ou desmarca cada jogador.
 * @param {HTMLElement} target Campo que mudou.
 * @returns {boolean} `true` se o campo era do formulário de pedido.
 */
export function syncCheckRequestForm(target) {
  const form = target?.closest?.('[data-dungeon="check-request-form"]');
  if (!form) return false;
  if (target.name === "checkDcHidden") {
    const dc = form.querySelector("[name=checkDc]");
    if (dc) dc.disabled = Boolean(target.checked);
  }
  if (target.dataset && "checkAll" in target.dataset) {
    for (const box of form.querySelectorAll("[name=checkTarget]")) box.checked = Boolean(target.checked);
  }
  return true;
}

function targetsHtml(targets) {
  const all = targets.length > 1
    ? `<label class="dungeon-field-mini"><input type="checkbox" data-check-all /> <span>Todos</span></label>`
    : "";
  return all + targets.map((t) => `<label class="dungeon-field-mini"><input type="checkbox" name="checkTarget" value="${escapeHtml(t.routeId)}" /> <span>${escapeHtml(t.name)}${t.sheetCount > 1 ? ` <small class="dungeon-muted">(${t.sheetCount} fichas na mesma conta: recebem juntas)</small>` : ""}</span></label>`).join("");
}

function openRequestsHtml(state) {
  const open = Object.values(state.campaignDoc?.checkRequestsById || {}).filter((r) => r.status === "open");
  return open.map((r) => {
    const id = escapeHtml(r.requestId);
    const dcField = r.dcHidden
      ? `<label class="dungeon-field-mini"><span>CD de ${escapeHtml(r.label)}</span><input class="dungeon-input" name="revealDc" type="number" min="1" max="60" value="${DEFAULT_DC}" inputmode="numeric" /></label>`
      : `<span class="dungeon-muted">${escapeHtml(r.label)} · CD ${r.dc}</span>`;
    return `<form class="dungeon-token-edit-form" data-dungeon="check-reveal-form" data-request-id="${id}">${dcField}<button type="submit" class="dungeon-btn dungeon-btn-secondary" aria-label="Revelar ${escapeHtml(r.label)}">Revelar</button></form>`;
  }).join("");
}

/**
 * HTML do painel "Pedir teste" (só Mestre). Sem jogador na mesa ou sem perícia, explica em vez de mostrar o formulário.
 * @param {object} state Estado da sessão.
 * @param {boolean} isGm `true` em visão Mestre.
 * @returns {string} HTML ou vazio.
 */
export function renderCheckRequestForm(state, isGm) {
  if (!isGm) return "";
  const targets = listCheckTargets(state);
  const skills = listCheckSkills(state);
  const notice = state.checkRequestNotice ? `<p class="dungeon-inline-status" role="status">${escapeHtml(state.checkRequestNotice)}</p>` : "";
  const body = !targets.length || !skills.length
    ? `<p class="dungeon-muted">Precisa de um jogador com ficha na mesa e de uma perícia no sistema.</p>`
    : `<form class="dungeon-token-edit-form" data-dungeon="check-request-form">
        <fieldset class="dungeon-field-mini"><legend>Jogadores</legend>${targetsHtml(targets)}</fieldset>
        <label class="dungeon-field-mini"><span>Perícia</span><select class="dungeon-input" name="checkSkill">${skills.map((s) => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.label)}</option>`).join("")}</select></label>
        <label class="dungeon-field-mini"><input type="checkbox" name="checkDcHidden" checked /> <span>CD oculta até revelar</span></label>
        <label class="dungeon-field-mini"><span>CD pública (desligada com CD oculta)</span><input class="dungeon-input" name="checkDc" type="number" min="1" max="60" value="${DEFAULT_DC}" inputmode="numeric" disabled /></label>
        <button type="submit" class="dungeon-btn dungeon-btn-secondary">Pedir teste</button>
      </form>`;
  return `
    <details class="dungeon-audit" data-dungeon-details="check-request">
      <summary>Pedir teste aos jogadores</summary>
      ${body}${openRequestsHtml(state)}${notice}
    </details>`;
}

/**
 * Revela a CD de um pedido aberto (`CHECK_REVEAL`); com CD oculta, a CD digitada só entra no log aqui.
 * @param {object} state Estado da sessão.
 * @param {string} requestId Id do pedido.
 * @param {number|string} dc CD digitada (ignorada se o pedido já tem CD pública).
 * @param {{ store?: object }} [opts={}] Opções (`store`).
 * @returns {Promise<boolean>} `true` quando a revelação foi lançada.
 */
export async function submitCheckReveal(state, requestId, dc, opts = {}) {
  const request = state.campaignDoc?.checkRequestsById?.[requestId];
  const n = Number(dc);
  if (request?.status !== "open" || (request.dcHidden && !(Number.isInteger(n) && n >= 1 && n <= 60))) {
    state.checkRequestNotice = "Informe uma CD de 1 a 60 para revelar.";
    return false;
  }
  await dispatchCampaignOp(state, "CHECK_REVEAL", request.dcHidden ? { requestId, dc: n } : { requestId }, { store: opts.store });
  state.checkRequestNotice = `CD revelada: ${request.label}.`;
  return true;
}

/**
 * Lê o formulário e lança o pedido. Campo inválido (nenhum jogador, CD fora de 1–60) só avisa; nada é gravado.
 * @param {object} state Estado da sessão.
 * @param {{ targets: string[], skillId: string, dc: number|string, dcHidden?: boolean }} fields Valores lidos do formulário.
 * @param {{ store?: object }} [opts={}] Opções (`store`).
 * @returns {Promise<boolean>} `true` quando o pedido foi aplicado.
 */
export async function submitCheckRequest(state, fields, opts = {}) {
  const label = listCheckSkills(state).find((s) => s.id === fields.skillId)?.label || fields.skillId;
  const requestId = `req-${globalThis.crypto.randomUUID()}`;
  const op = buildCheckRequestOp({ requestId, skillId: fields.skillId, label, targets: fields.targets, dcHidden: fields.dcHidden === true, dc: fields.dc, rollVisibility: "public" });
  if (!op) {
    state.checkRequestNotice = "Escolha ao menos um jogador (até 8) e uma CD de 1 a 60.";
    return false;
  }
  await dispatchCampaignOp(state, op.type, op.payload, { store: opts.store });
  state.checkRequestNotice = `Pedido enviado: ${label} · ${op.payload.dcHidden ? "CD oculta" : `CD ${op.payload.dc}`}.`;
  return true;
}
