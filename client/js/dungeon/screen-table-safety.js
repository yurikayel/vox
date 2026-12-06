/**
 * @file Telas do kit de segurança da mesa (MVP-29): barra para todos (carta X, denunciar, linhas e véus, pausa, aviso 13–17)
 * e painel do Mestre (linhas, pausa, silenciar, expulsar). Alvos de toque de 44 px e rótulos em todos os botões.
 * @module dungeon/screen-table-safety
 */
import { escapeHtml } from "../shared/html.js";
import { normalizeSafetyState } from "./vtt-safety-reducer.js";
import { renderTeenNoticeHtml } from "./mesa-e1-menor.js";

function renderLinesList(lines) {
  if (!lines.length) return `<p class="dungeon-muted">O Mestre ainda não definiu linhas e véus.</p>`;
  const item = (l) => `<li><strong>${l.kind === "linha" ? "Linha" : "Véu"}:</strong> ${escapeHtml(l.text)}</li>`;
  return `<ul class="sv-safety-lines" aria-label="Linhas e véus da mesa">${lines.map(item).join("")}</ul>`;
}

/**
 * Barra de segurança da mesa, para todos os papéis.
 * @param {object} state Estado da sessão (usa `campaignDoc.safety`).
 * @param {{adolescente?: boolean}} [ctx] `adolescente`: mostra o aviso da faixa 13–17.
 * @returns {string} HTML.
 */
export function renderSafetyBar(state, { adolescente = false } = {}) {
  const safety = normalizeSafetyState(state?.campaignDoc?.safety);
  const pause = safety.paused ? `<p class="dungeon-alert-warn" role="status"><strong>Mesa em pausa.</strong> O Mestre pausou a sessão; só a Carta X segue ativa.</p>` : "";
  const xcard = safety.xCard.count > 0 ? `<p class="dungeon-alert-warn" role="status">Alguém pediu uma pausa. Sem perguntar quem. Mestre, mude o rumo da cena ou faça uma pausa curta.</p>` : "";
  const me = state?.vttKeypair?.routeId || "";
  const own = safety.expelled.includes(me) ? "Você saiu desta mesa." : safety.muted.includes(me) ? "O Mestre pausou sua fala por enquanto." : "";
  const ownHtml = me && own ? `<p class="dungeon-alert-warn" role="status">${own}</p>` : "";
  return `
    <section id="mesa-seguranca" class="dungeon-panel sv-safety-bar" aria-label="Segurança da mesa" data-dungeon-zone="safety">
      <h2>Segurança da mesa</h2>
      ${pause}${xcard}${ownHtml}
      <div class="sv-safety-actions">
        <button type="button" class="dungeon-btn dungeon-btn-secondary sv-safety-btn" data-dungeon="safety-xcard" aria-label="Carta X: pedir para parar a cena">Carta X</button>
        <button type="button" class="dungeon-btn dungeon-btn-ghost sv-safety-btn" data-dungeon="safety-report" aria-label="Denunciar um problema na mesa">Denunciar</button>
      </div>
      ${renderLinesList(safety.lines)}
    </section>
    <button type="button" class="dungeon-btn dungeon-btn-secondary sv-report-fab sv-xcard-fab" data-dungeon="safety-xcard" aria-label="Carta X: pedir para parar a cena">Carta X</button>
    <button type="button" class="dungeon-btn dungeon-btn-secondary sv-report-fab" data-dungeon="safety-report" aria-label="Denunciar um problema na mesa">Denunciar</button>
    ${adolescente ? renderTeenNoticeHtml() : ""}`;
}

function peerRows(state) {
  const names = { ...(state.syncPeer?.getPeerNames?.() || {}) };
  for (const t of state.scene?.tokens || []) if (t.ownerRouteId && !names[t.ownerRouteId]) names[t.ownerRouteId] = t.name;
  return Object.entries(names);
}

function renderPlayerRow([routeId, name], safety, armed) {
  const id = escapeHtml(routeId);
  const who = escapeHtml(name || routeId);
  if (safety.expelled.includes(routeId)) return `<li>${who} <span class="dungeon-muted">(expulso)</span></li>`;
  const muted = safety.muted.includes(routeId);
  const expel = armed === routeId ? "Confirmar expulsão" : "Expulsar";
  return `<li>${who}
    <button type="button" class="dungeon-chip-btn sv-safety-btn" data-dungeon="safety-mute" data-route-id="${id}" aria-pressed="${muted}" aria-label="${muted ? "Reativar a fala de" : "Silenciar"} ${who}">${muted ? "Silenciado" : "Silenciar"}</button>
    <button type="button" class="dungeon-chip-btn sv-danger sv-safety-btn" data-dungeon="safety-expel" data-route-id="${id}" aria-label="${expel}: ${who}">${expel}</button></li>`;
}

/**
 * Painel do Mestre: linhas e véus em dois campos, pausa, silenciar e expulsar. Vazio fora da visão do Mestre.
 * @param {object} state Estado da sessão.
 * @returns {string} HTML.
 */
export function renderSafetyGmPanel(state) {
  if (state?.viewerRole !== "gm" || state.joinMode === "p2p_player") return "";
  const safety = normalizeSafetyState(state.campaignDoc?.safety);
  const text = (kind) => safety.lines.filter((l) => l.kind === kind).map((l) => l.text).join("\n");
  const rows = peerRows(state).map((p) => renderPlayerRow(p, safety, state.safetyExpelArm)).join("");
  return `
    <section class="dungeon-panel sv-safety-gm" aria-label="Controles de segurança do Mestre">
      <span class="dungeon-eyebrow">Sessão zero</span><h2>Linhas, véus e moderação</h2>
      <form class="dungeon-action-form" data-dungeon="safety-lines-form">
        <label for="sv-safety-lines">O que não pode aparecer na mesa (um por linha)</label>
        <textarea id="sv-safety-lines" class="dungeon-input" name="linhas" rows="3" maxlength="1300">${escapeHtml(text("linha"))}</textarea>
        <label for="sv-safety-veils">O que pode existir, mas fora de cena (um por linha)</label>
        <textarea id="sv-safety-veils" class="dungeon-input" name="veus" rows="3" maxlength="1300">${escapeHtml(text("veu"))}</textarea>
        <button type="submit" class="dungeon-btn dungeon-btn-secondary sv-safety-btn">Salvar linhas e véus</button>
      </form>
      <button type="button" class="dungeon-btn dungeon-btn-ghost sv-safety-btn" data-dungeon="safety-pause" aria-pressed="${safety.paused}">${safety.paused ? "Retomar a sessão" : "Pausar a sessão"}</button>
      <p class="dungeon-muted">Expulsar faz a pessoa deixar de receber a mesa e bloqueia tudo o que ela envia. Ela ainda tem o convite: com outra conta pode tentar entrar de novo. Para um corte total, abra uma mesa nova.</p>
      ${rows ? `<ul class="dungeon-clean-list" aria-label="Jogadores da mesa">${rows}</ul>` : `<p class="dungeon-muted">Nenhum jogador conectado ainda.</p>`}
    </section>`;
}
