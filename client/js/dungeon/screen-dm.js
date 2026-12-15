/**
 * @file Tela 4 do AI Social Dungeon: Escudo do Mestre Sovereign (#/dungeon/mestre/:id). Os painéis de demonstração
 * (narrador de roteiro fixo, sugestões do co-mestre, cofre de partes e inspetor de papéis) saíram da tela de jogo.
 * Com "Jogadores em outros celulares" marcado, o convite mostra também o QR do link (gerado no aparelho, só em memória).
 */
import { encodeVoxUrl, modulesToSvg } from "../qr-url.js";
import { escapeHtml } from "../shared/html.js";
import { buildFullInviteUrl } from "./dungeon-dom-focus.js";
import { renderDmRollPanel } from "./dm-roll-panel.js";
import { renderFirstTablePanel } from "./first-table-checklist.js";
import { dungeonIcon } from "./rpg-illustrations.js";
import { renderDmNotesPanel } from "./screen-notes.js";
import { renderSavesPanel } from "./screen-party-panels.js";
import { renderCompactWorldClock } from "./screen-table-panels.js";

/** Instrução abaixo do QR do convite em rede. */
export const MESA_CONVITE_QR_DICA = "Todos no mesmo Wi-Fi funciona melhor. Na primeira vez do dia pode levar até 1 minuto.";

/** Último QR desenhado, só na memória desta aba: o link leva a chave da sala e não vai para nenhum armazenamento. */
let lastQr = { url: "", svg: "" };

/**
 * SVG do QR do link de convite, gerado no aparelho (sem serviço externo). Link que não cabe no QR devolve `""`.
 * @param {string} url Link completo do convite.
 * @returns {string} SVG do QR, ou `""`.
 */
function inviteQrSvg(url) {
  if (lastQr.url === url) return lastQr.svg;
  let svg = "";
  try {
    svg = modulesToSvg(encodeVoxUrl(url).modules);
  } catch {
    svg = ""; // link longo demais para o QR: fica o "Copiar link"
  }
  lastQr = { url, svg };
  return svg;
}

/** QR do convite para o jogador apontar a câmera, com a instrução logo abaixo. */
function renderInviteQr(fullUrl) {
  const svg = inviteQrSvg(fullUrl);
  if (!svg) return "";
  return `<figure class="sv-mesa-convite-qr">
    <div class="sv-mesa-convite-qr-img" role="img" aria-label="QR do convite. O jogador aponta a câmera do celular aqui.">${svg}</div>
    <figcaption>Aponte a câmera do celular do jogador para este QR.</figcaption>
    <p class="dungeon-muted">${MESA_CONVITE_QR_DICA}</p>
  </figure>`;
}

function renderInviteBox(fullUrl, rede) {
  if (!fullUrl) {
    return `<p class="dungeon-muted">Gere um link de convite para sincronizar a sala com outros aparelhos, sem servidor guardando a partida. O link já leva a chave da sala; mande só para quem vai jogar.</p>`;
  }
  return `${rede ? renderInviteQr(fullUrl) : ""}<div class="dungeon-invite-row">
    <pre class="dungeon-prompt-preview">${escapeHtml(fullUrl)}</pre>
    <button type="button" class="dungeon-btn dungeon-btn-secondary" data-dungeon="copy-invite">Copiar link</button>
  </div>`;
}

/** "Jogadores em outros celulares": caixa de marcar (alvo de 44 px) que liga a mesa em rede e põe a marca no link. */
function renderMesaRedeOption(state) {
  const checked = state.mesaRede ? " checked" : "";
  return `<label class="sv-mesa-rede-opcao"><input type="checkbox" data-dungeon="hud-op" data-hud-op="mesa-rede"${checked} /> <span>Jogadores em outros celulares</span></label>
    <p class="dungeon-muted">Marque se cada jogador vai usar o próprio celular. A mesa liga pela internet; a primeira conexão do dia pode levar até 1 minuto.</p>`;
}

function renderP2pInvitePanel(state) {
  const tokens = state.scene?.tokens || [];
  const gmCount = tokens.filter((t) => t.layer === "gm").length;
  const playerCount = tokens.filter((t) => t.layer === "player").length;
  const isGm = state.viewerRole === "gm";
  const roleLabel = isGm ? "Mestre (vê Camada GM)" : "Prévia Jogador (Zero-Spoiler)";
  const peers = Number(state.connectedPeersCount) || 0;
  const notice = state.campaignNotice ? `<p class="dungeon-inline-status">${escapeHtml(state.campaignNotice)}</p>` : "";
  return `
    <section class="dungeon-panel" aria-label="Camada do Mestre e convite P2P">
      <div class="dungeon-section-head">
        <div>
          <span class="dungeon-eyebrow">Mesa Soberana E2 · Zero-Spoiler</span>
          <h2>Camada do Mestre &amp; Convite P2P</h2>
        </div>
        <span class="dungeon-code-tag">${gmCount} oculto(s) GM · ${playerCount} visível(is) · ${peers} conectado(s)</span>
      </div>
      <div class="dungeon-card-actions">
        <button type="button" class="dungeon-btn dungeon-btn-secondary" data-dungeon="toggle-viewer-role" aria-label="Papel atual: ${escapeHtml(roleLabel)}. Ative para trocar de papel">Papel atual: ${escapeHtml(roleLabel)}</button>
        <button type="button" class="dungeon-btn dungeon-btn-primary" data-dungeon="generate-invite">Gerar Convite da Mesa (P2P)</button>
      </div>
      ${renderMesaRedeOption(state)}
      ${notice}
      ${renderInviteBox(buildFullInviteUrl(state.inviteHref), Boolean(state.mesaRede))}
    </section>`;
}

function renderGmNotesPanel(state) {
  const notes = (state.notes || []).filter((n) => n.gmSecretMarkdown);
  const sheetSecret = state.sheet?.sheet_meta?.notes_gm || "";
  if (!notes.length && !sheetSecret) return "";
  const items = [
    ...(sheetSecret ? [`<article class="dungeon-lore-card"><h3>Segredo da ficha (${escapeHtml(state.sheet.name)})</h3><p class="dungeon-muted">${escapeHtml(sheetSecret)}</p></article>`] : []),
    ...notes.map((n) => `<article class="dungeon-lore-card"><h3>${escapeHtml(n.title)}</h3><p class="dungeon-muted">${escapeHtml(n.gmSecretMarkdown)}</p></article>`),
  ].join("");
  return `<section class="dungeon-panel" aria-label="Segredos Obsidian do Mestre"><span class="dungeon-eyebrow">Camada do Mestre · Obsidian %%segredos%%</span><h2>Notas Secretas do Mestre</h2><div class="dungeon-lore-grid">${items}</div></section>`;
}

/** Aviso no lugar do Escudo para o jogador remoto: segredos, notas e convite do Mestre não chegam a ser montados. */
function renderDmScreenLocked() {
  return `<section class="dungeon-panel" role="status"><span class="dungeon-eyebrow">Escudo do Mestre</span><h2>Reservado ao Mestre</h2><p class="dungeon-muted">Esta tela fica só no aparelho do Mestre. Volte para a Mesa para jogar.</p></section>`;
}

/**
 * Renderiza a Tela 4 (Escudo do Mestre): convite P2P, relógio, salvaguardas, rolagens do Mestre, notas e segredos.
 *
 * @param {object} state Estado atual da sessão AI Social Dungeon.
 * @returns {string} HTML interno para a moldura `.dungeon-sanctum`.
 */
export function renderDmScreen(state) {
  if (state.joinMode === "p2p_player") return renderDmScreenLocked();
  return `
    <section class="dungeon-zero-spoiler-bar" role="status">
      <span class="dungeon-spoiler-icon">${dungeonIcon("lock", 18)}</span>
      <div>
        <strong>Escudo do Mestre — fica só neste aparelho</strong>
        <p class="dungeon-muted">O Escudo do Mestre fica protegido no seu aparelho e nunca é replicado aos feeds públicos da Vox.</p>
      </div>
    </section>
    ${renderFirstTablePanel(state)}
    ${renderP2pInvitePanel(state)}
    ${renderCompactWorldClock(state, true)}
    ${renderSavesPanel(state)}
    ${renderDmRollPanel(state)}
    ${renderGmNotesPanel(state)}
    ${renderDmNotesPanel(state)}`;
}
