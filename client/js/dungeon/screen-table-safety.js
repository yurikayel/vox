/**
 * @file Telas do kit de segurança da mesa (MVP-29): barra para todos (carta X, denunciar, linhas e véus, pausa, aviso 13–17)
 * e painel do Mestre (linhas, pausa, silenciar, expulsar). Alvos de toque de 44 px e rótulos em todos os botões.
 * @module dungeon/screen-table-safety
 */
import { escapeHtml } from "../shared/html.js";
import { normalizeSafetyState } from "./vtt-safety-reducer.js";
import { renderTeenNoticeHtml } from "./mesa-e1-menor.js";
import { peerFingerprint } from "./vtt-fairplay-nome.js";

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

/** Pedido de entrada: nome anunciado (não confiável), trecho do identificador e aviso quando o nome repete o de alguém da mesa. */
function renderDoorRow({ routeId, name }, tableNames) {
  const id = escapeHtml(routeId);
  const who = escapeHtml(name || "Sem nome");
  const mark = `<code class="dungeon-muted">${escapeHtml(peerFingerprint(routeId))}</code>`;
  const same = name && tableNames.has(name.toLowerCase()) ? ` <strong class="dungeon-fairplay-dup" role="alert">Mesmo nome de alguém da mesa. Confira o identificador.</strong>` : "";
  return `<li>${who} ${mark}${same}
    <button type="button" class="dungeon-chip-btn sv-safety-btn" data-dungeon="safety-admit" data-route-id="${id}" aria-label="Deixar entrar: ${who}, identificador ${escapeHtml(peerFingerprint(routeId))}">Deixar entrar</button>
    <button type="button" class="dungeon-chip-btn sv-danger sv-safety-btn" data-dungeon="safety-refuse" data-route-id="${id}" aria-label="Recusar a entrada de ${who}">Recusar</button></li>`;
}

/**
 * Fila "pedindo para entrar" do Mestre (admissão manual). Vazia quando a porta está aberta e ninguém espera.
 * @param {object} state Estado da sessão (`tablePendingPeers` e os nomes de quem já está na mesa).
 * @param {{admission: string}} safety Bloco `safety` normalizado.
 * @returns {string} HTML.
 */
export function renderDoorQueue(state, safety) {
  const waiting = state.tablePendingPeers || [];
  if (safety.admission !== "manual" && !waiting.length) return "";
  const waitingIds = new Set(waiting.map((p) => p.routeId));
  const tableNames = new Set(peerRows(state).filter(([id]) => !waitingIds.has(id)).map(([, n]) => String(n || "").toLowerCase()).filter(Boolean));
  const rows = waiting.map((p) => renderDoorRow(p, tableNames)).join("");
  return `<h3>Pedindo para entrar</h3>
      ${rows ? `<ul class="dungeon-clean-list" aria-label="Pedidos de entrada na mesa" aria-live="polite">${rows}</ul>` : `<p class="dungeon-muted">Ninguém esperando. Quem abrir o convite aparece aqui e só entra quando você deixar.</p>`}`;
}

/** Explica o que expulsar faz e como a entrada na mesa está agora (porta aberta ou fechada). */
function expelHelp(safety) {
  const door = safety.admission === "manual"
    ? "A entrada desta mesa é por aprovação: quem abrir o convite espera você deixar entrar."
    : "Daqui em diante, quem tentar entrar precisa da sua aprovação.";
  return `<p class="dungeon-muted">Expulsar tira a pessoa da mesa. ${door} O nome que aparece no pedido é escolhido por quem pede: confira o identificador. Em abas do mesmo navegador, quem foi expulso ainda pode ver o que trafega; para um corte total, abra uma mesa nova.</p>`;
}

/**
 * Painel do Mestre: linhas e véus em dois campos, pausa, fila de entrada, silenciar e expulsar. Vazio fora da visão do Mestre.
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
      ${renderDoorQueue(state, safety)}
      ${expelHelp(safety)}
      ${rows ? `<ul class="dungeon-clean-list" aria-label="Jogadores da mesa">${rows}</ul>` : `<p class="dungeon-muted">Nenhum jogador conectado ainda.</p>`}
    </section>`;
}
