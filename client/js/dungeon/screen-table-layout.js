/**
 * @file Fragmentos de layout da Mesa (Z3 crônica/dados/handouts) — extraídos de screen-table.js.
 * @module dungeon/screen-table-layout
 */
import { escapeHtml } from "../shared/html.js";
import { dungeonIcon, renderD20DieSvg } from "./rpg-illustrations.js";
import { checkEntryText } from "./vtt-check-request.js";
import { renderCheckRollButton } from "./check-roll-ui.js";
import { renderAvatar } from "./sv-avatar.js";
import { renderTacticalGridCells } from "./screen-table-panels.js";
import { renderHandoutViewer } from "./screen-notes.js";
import { renderEntrySeal, renderFairplayStatus, isFairplayLabEnabled } from "./vtt-fairplay-selo.js";
import { renderFairplayAccess, renderFairplayPlayerAccess } from "./vtt-fairplay-acesso.js";
import { renderPlayerConnection } from "./dungeon-vtt-join.js";
import { visibleChatForViewer } from "./mesa-e1-menor.js";
import { playerRouteOf } from "./dungeon-sync-bridge.js";
import { GM_SPEAKER, GM_BADGE } from "./dungeon-state.js";

/** Atalhos de ação sugeridos na crônica da Mesa. */
export const QUICK_CHIPS = [
  "Examinar inscrições do altar",
  "Conversar com o ermitão",
  "Iluminar a água negra",
];

const ROLL_MODES = [
  { id: "normal", label: "Normal" },
  { id: "advantage", label: "Vantagem" },
  { id: "disadvantage", label: "Desvantagem" },
];

const QUICK_FORMULAS = [
  { label: "1d20+@for", formula: "1d20+@for # Ataque" },
  { label: "1d20+@des", formula: "1d20+@des # Destreza" },
  { label: "2d6+3", formula: "2d6+3 # Dano" },
  { label: "/gmroll 1d20", formula: "/gmroll 1d20 # Teste Secreto" },
];

/**
 * Diz se a entrada da crônica pode ser vista por quem olha (Mestre vê tudo; jogador só o público e o que é seu).
 * @param {object} entry Entrada da crônica.
 * @param {object} state Estado da sessão.
 * @returns {boolean} `true` quando visível.
 */
export function canViewChronicleEntry(entry, state) {
  if (state.viewerRole === "gm") return true;
  if (!entry?.visibility || entry.visibility === "public") return true;
  if (entry.visibility === "gm" && state.joinMode === "p2p_player") {
    const myId = state.vttKeypair?.routeId;
    return Boolean(myId && entry.author === myId);
  }
  return false;
}

/**
 * Entrada gravada pela rede só conta como do Mestre se o autor for o Mestre da mesa (mesma regra do redutor: sem
 * Mestre definido ou mesa só neste aparelho, vale). Entrada sem autor nunca passou pela rede: o selo veio do envio.
 * Autor "local" é o Mestre antes do convite: o convite troca a rota do Mestre, mas o que ele gravou antes fica com
 * "local", e o redutor nunca grava "local" para um jogador da rede (o autor dele é a rota que assinou a op).
 */
function isGmAuthored(entry, state) {
  const author = String(entry.author || "");
  if (!author || author === "local") return true;
  const gmId = String(state.campaignDoc?.gmRouteId || state.gmRouteId || "");
  return !gmId || gmId === "local" || author === gmId;
}

/** Fala do Mestre: nome e selo do Mestre, vindos do Mestre. Nome de ficha igual a "Mestre" não basta. */
function isGmSpeech(entry, state) {
  return entry.speaker === GM_SPEAKER && entry.badge === GM_BADGE && isGmAuthored(entry, state);
}

const LEGACY_DM_SPEAKERS = new Set(["Narrador da Mesa", "Guardião da Mesa"]);

/** Selos que só o narrador pronto e a cena inicial usavam. Rolagem, ação e qualquer outro selo ficam de fora. */
const LEGACY_DM_BADGES = new Set(["Roteiro", "Cena Inicial"]);

/** Entrada antiga do narrador pronto: nome e selo antigos exatos, gravada pelo Mestre (inclusive como "local"). */
function isLegacyDmEntry(entry, state) {
  return LEGACY_DM_SPEAKERS.has(entry.speaker) && LEGACY_DM_BADGES.has(entry.badge) && isGmAuthored(entry, state);
}

/**
 * Cartão de uma entrada da crônica.
 * @param {object} entry Entrada da crônica.
 * @param {object} state Estado da sessão.
 * @returns {string} HTML.
 */
export function renderChronicleEntry(entry, state) {
  const gmSpeech = isGmSpeech(entry, state);
  const isDm = gmSpeech || isLegacyDmEntry(entry, state);
  const badge = entry.badge === GM_BADGE && !gmSpeech ? "Ação" : entry.badge;
  const isSecret = entry.visibility === "gm" || entry.visibility === "blind";
  const secretCls = isSecret ? " is-secret-roll" : "";
  const secretIcon = isSecret ? `${dungeonIcon("lock", 13)} ` : "";
  const metaText = entry.rollNote ? `${badge} · ${entry.rollNote}` : badge;
  return `
    <article class="dungeon-turn-card${isDm ? " is-dm" : " is-player"}${secretCls}">
      <header class="dungeon-turn-head">
        <span class="sv-turn-who">${renderAvatar(entry.speaker, isDm)}<strong>${secretIcon}${escapeHtml(entry.speaker)}</strong></span>
        <span class="dungeon-code-tag">${escapeHtml(metaText || "")}</span>
      </header>
      <p class="dungeon-turn-prose">${escapeHtml(checkEntryText(entry, state.campaignDoc || state))}</p>
      ${renderEntrySeal(entry, state)}
      ${renderCheckRollButton(entry, state)}
    </article>`;
}

function renderRollModeChips(activeMode) {
  const mode = activeMode || "normal";
  return ROLL_MODES.map((m) => {
    const cls = m.id === mode ? " is-selected" : "";
    return `<button type="button" class="dungeon-chip-btn${cls}" data-dungeon="roll-mode" data-mode="${m.id}" aria-pressed="${m.id === mode}">${escapeHtml(m.label)}</button>`;
  }).join("");
}

function renderLastFormulaSummary(state) {
  if (state.rollError) return `<p class="dungeon-alert-warn" role="alert">${escapeHtml(state.rollError)}</p>`;
  const r = state.lastFormulaRoll;
  if (!r || !r.ok) return "";
  if (state.viewerRole !== "gm" && (r.visibility === "blind" || (r.visibility === "gm" && state.joinMode !== "p2p_player"))) {
    return "";
  }
  const dice = (r.rolls || []).map((d) => (d.kept ? String(d.value) : `(${d.value})`)).join(", ");
  const tag = r.crits ? " · CRÍTICO!" : r.fumbles ? " · FALHA CRÍTICA!" : "";
  return `<p class="dungeon-inline-status" role="status">${escapeHtml(r.label || r.formula)}: [${escapeHtml(dice)}] = <strong>${escapeHtml(String(r.total))}</strong>${tag}</p>`;
}

function renderFormulaTray(state) {
  const quickBtns = QUICK_FORMULAS.map((q) => `<button type="button" class="dungeon-chip-btn" data-dungeon="roll-quick" data-formula="${escapeHtml(q.formula)}">${escapeHtml(q.label)}</button>`).join("");
  const dice3d = state.dice3dEnabled !== false;
  const dice3dLabel = dice3d ? "Dados 3D ligados" : "Dados 3D desligados";
  return `
    <div class="sv-dice-modes">
      <div class="dungeon-chips-row sv-seg" role="group" aria-label="Modo de rolagem">${renderRollModeChips(state.rollMode)}</div>
      <button type="button" class="dungeon-chip-btn${dice3d ? " is-selected" : ""}" data-dungeon="toggle-dice3d" aria-pressed="${dice3d}">${escapeHtml(dice3dLabel)}</button>
    </div>
    <form class="dungeon-action-form" data-dungeon="roll-formula-form">
      <label class="sr-only" for="dungeon-roll-input">Fórmula de dados</label>
      <div class="dungeon-input-row">
        <input id="dungeon-roll-input" class="dungeon-input" type="text" name="formula" placeholder="ex.: 2d20kh1+@for ou /gmroll 1d20" autocomplete="off" />
        <button type="submit" class="dungeon-btn dungeon-btn-primary">Rolar</button>
      </div>
      <div class="dungeon-chips-row">${quickBtns}</div>
    </form>
    ${renderLastFormulaSummary(state)}`;
}

/**
 * Diz se a ficha ativa é de outra pessoa da mesa: tem dono (declarado ou por token) que não é o Mestre. Ficha sem
 * dono, ou gravada como "local" antes do convite, é do Mestre que a criou.
 * @param {object} state Estado da sessão.
 * @returns {boolean} `true` quando a ficha ativa é de um jogador.
 */
export function isOtherPersonSheet(state) {
  return Boolean(playerRouteOf(state, state.sheet?.character_id));
}

/**
 * Quem o seletor "Quem fala" mostra escolhido (e o envio usa): a escolha guardada ou, sem escolha, a ficha. Com a ficha de um jogador
 * ativa, o padrão é o Mestre; a ficha só vale se o Mestre a escolheu com essa mesma ficha ativa, para ele não falar
 * pelo personagem de outra pessoa sem perceber.
 * @param {object} state Estado da sessão (`actionAuthor`, `actionAuthorSheetId`).
 * @returns {"gm"|"sheet"} Quem assina.
 */
export function chosenActionAuthor(state) {
  if (state.actionAuthor === "gm") return "gm";
  if (!isOtherPersonSheet(state)) return "sheet";
  const chosenHere = state.actionAuthor === "sheet" && state.actionAuthorSheetId === state.sheet?.character_id;
  return chosenHere ? "sheet" : "gm";
}

/**
 * Na visão de Mestre com ficha ativa, escolhe quem assina a frase: a ficha ou o Mestre (padrão em `chosenActionAuthor`);
 * a escolha fica até o Mestre trocar. Ficha de jogador aparece marcada, para o Mestre ver que assina pelo personagem dele.
 */
function renderActionAuthorPicker(state, compact) {
  const sheetName = String(state.sheet?.name || "").trim();
  if (state.viewerRole !== "gm" || state.joinMode === "p2p_player" || !sheetName) return "";
  const asGm = chosenActionAuthor(state) === "gm";
  const sheetLabel = isOtherPersonSheet(state) ? `${sheetName} (ficha de jogador)` : sheetName;
  return `
        <div class="dungeon-input-row">
          <label${compact ? ' class="sr-only"' : ""} for="dungeon-action-author">Quem fala</label>
          <select id="dungeon-action-author" class="dungeon-input" name="actionAuthor">
            <option value="sheet"${asGm ? "" : " selected"}>${escapeHtml(sheetLabel)}</option>
            <option value="gm"${asGm ? " selected" : ""}>${GM_SPEAKER}</option>
          </select>
        </div>`;
}

/**
 * Campo de fala da Mesa (um por tela: os ids são únicos). Na primeira tela do celular vai compacto, sem os atalhos de frase.
 * @param {object} state Estado da sessão.
 * @param {{ compact?: boolean, chips?: string }} [opts] `chips`: HTML posto antes do campo.
 * @returns {string} HTML do formulário.
 */
export function renderActionForm(state, { compact = false, chips = "" } = {}) {
  const actorFirst = String(state.sheet?.name || "seu personagem").split(/[,\s]+/)[0] || "seu personagem";
  const hint = state.viewerRole === "gm" ? "O que acontece?" : "O que você diz ou faz?";
  return `
      <form class="dungeon-action-form${compact ? " sv-fala" : ""}" data-dungeon="action-form">
        ${chips}
        ${renderActionAuthorPicker(state, compact)}
        <label class="sr-only" for="dungeon-action-input">O que você faz neste turno?</label>
        <div class="dungeon-input-row">
          <input id="dungeon-action-input" class="dungeon-input" type="text" name="actionText" placeholder="${compact ? hint : `Descreva o que ${escapeHtml(actorFirst)} faz agora (ou /roll 1d20)...`}" autocomplete="off" />
          <button type="submit" class="dungeon-btn dungeon-btn-primary" data-dungeon="submit-action">${compact ? "Falar" : "Declarar Ação →"}</button>
        </div>
      </form>`;
}

/** E1: a faixa 13–17 não vê a fala de desconhecido (adulto vê tudo). */
function visibleForMinor(state, entries) {
  return visibleChatForViewer(entries, { gmRouteId: state.campaignDoc?.gmRouteId || state.gmRouteId, selfRouteId: state.vttKeypair?.routeId || state.localActor });
}

/**
 * Entradas da crônica que quem olha pode ver: o segredo do Mestre fica fora para o jogador, e a faixa 13–17 não vê a
 * fala de desconhecido. Mesmo filtro para a crônica longa e para a gaveta perto do mapa.
 * @param {object} state Estado da sessão.
 * @returns {object[]} Entradas visíveis, na ordem da crônica.
 */
export function visibleChronicle(state) {
  return visibleForMinor(state, (state.chronicle || []).filter((e) => canViewChronicleEntry(e, state)));
}

/**
 * Coluna de crônica + entrada de ação do turno (com filtro Zero-Spoiler em visão Jogador).
 *
 * @param {object} state Estado da sessão dungeon.
 * @param {{ withoutForm?: boolean }} [opts] `withoutForm`: o campo de fala já está na primeira tela do celular.
 * @returns {string} HTML interno.
 */
export function renderChronicleColumn(state, opts = {}) {
  const turnsHtml = visibleChronicle(state).map((e) => renderChronicleEntry(e, state)).join("");
  const fairplayOn = state.fairplayLabEnabled || isFairplayLabEnabled();
  const unclosedHtml = `${renderPlayerConnection(state)}${fairplayOn ? `${renderFairplayAccess(state)}${renderFairplayStatus(state)}` : renderFairplayPlayerAccess(state)}`;
  const chips = `<div class="dungeon-chips-row">${QUICK_CHIPS.map((txt) => `<button type="button" class="dungeon-chip-btn" data-dungeon="chip" data-text="${escapeHtml(txt)}">${escapeHtml(txt)}</button>`).join("")}</div>`;
  return `
    <section class="dungeon-chronicle-col" aria-label="Crônica da Mesa">
      ${unclosedHtml}
      <div class="dungeon-chronicle-list">${turnsHtml}</div>
      ${opts.withoutForm ? chips : renderActionForm(state, { chips })}
    </section>`;
}

/** Botão "Só para o Mestre" da Mesa: a próxima rolagem (d20, fórmula, atalho ou teste pedido) sai só para o Mestre. */
function renderSecretToggle(state) {
  const on = Boolean(state.rollSecret);
  const hint = on ? "A próxima rolagem sai só para o Mestre." : "Vale para a próxima rolagem, uma por vez.";
  return `<button type="button" class="dungeon-chip-btn${on ? " is-selected" : ""}" data-dungeon="roll-secret" aria-pressed="${on}" aria-describedby="sv-mesa-secret-hint">Só para o Mestre</button><span id="sv-mesa-secret-hint" class="dungeon-muted sv-secret-hint">${hint}</span>`;
}

/**
 * Bandeja de dados da Mesa: dado deste aparelho, "Rolar d20", "Só para o Mestre", modo de rolagem, fórmula e atalhos.
 * @param {object} state Estado da sessão dungeon.
 * @param {string} [between=""] HTML posto logo abaixo dos botões de rolar (a gaveta põe ali as últimas linhas da
 *   crônica, para que o resultado fique à vista de quem acabou de rolar).
 * @returns {string} HTML da bandeja (uma por tela: os ids do formulário são únicos).
 */
export function renderDiceTray(state, between = "") {
  return `
      <div class="dungeon-panel dungeon-dice-tray sv-dice">
        <div class="sv-dice-head">
          <div class="dungeon-d20-stage">${renderD20DieSvg(state.lastRoll.value, state.lastRoll.committed)}</div>
          <div class="sv-dice-result">
            <span class="dungeon-eyebrow">Dado deste aparelho</span>
            <h2>Bandeja de Dados</h2>
            <p class="dungeon-muted">Resultado atual: <strong>d20 = ${escapeHtml(String(state.lastRoll.value))}</strong> · sorteado neste aparelho, sem viés.</p>
          </div>
        </div>
        <div class="dungeon-card-actions sv-dice-actions">
          <button type="button" class="dungeon-btn dungeon-btn-secondary" data-dungeon="roll-d20" data-focus-zone="bandeja">${dungeonIcon("casino", 16)}<span>Rolar d20</span></button>
          ${renderSecretToggle(state)}
        </div>
        ${between}
        ${renderFormulaTray(state)}
      </div>`;
}

/**
 * Aside com bandeja de dados e mini-grade 5×5 (recolhida por padrão para não competir com o Mapa 2D).
 *
 * @param {object} state Estado da sessão dungeon.
 * @param {{ hideTacticalDemo?: boolean, withoutTray?: boolean }} [opts] Opções: `withoutTray` deixa a bandeja de fora
 *   (na tela da Mesa ela mora na gaveta perto do mapa).
 * @returns {string} HTML interno.
 */
export function renderDiceAside(state, opts = {}) {
  const gridCells = renderTacticalGridCells(state.playerPos);
  const tactical = opts.hideTacticalDemo
    ? ""
    : `<details class="dungeon-panel dungeon-tactical-box" data-dungeon-details="legacy-grid">
        <summary>Mini-grade da Cripta (5×5 · compatibilidade do Cofre)</summary>
        <div class="dungeon-tactical-grid">${gridCells}</div>
        <p class="dungeon-muted"><code>LY</code> Você · <code>AL</code> Altar [3,1] · <code>SA</code> Saída [0,4]</p>
      </details>`;
  return `
    <aside class="dungeon-dice-col">
      ${opts.withoutTray ? "" : renderDiceTray(state)}
      ${tactical}
    </aside>`;
}

/** Quantas linhas recentes da crônica a gaveta perto do mapa mostra. */
export const GAVETA_LINES = 3;

/**
 * Barra da primeira tela do celular: a última fala visível (com o erro do dado, se houver, em linha própria), o campo de fala e "Rolar d20". A
 * Carta X e Denunciar, fixas, ocupam os lados da linha de Rolar (`sv-mesa-cartas.css`).
 * @param {object} state Estado da sessão dungeon.
 * @returns {string} HTML da barra.
 */
export function renderTalkBar(state) {
  const secret = state.rollSecret ? `${dungeonIcon("lock", 13)}<span class="sr-only">, só para o Mestre</span>` : "";
  return `
      ${state.rollError ? `<p class="sv-ultima-fala sv-aviso-dado">${escapeHtml(state.rollError)}</p>` : ""}
      <p class="sv-ultima-fala">${renderLastLine(state)}</p>
      <div class="sv-barra-fala">${renderActionForm(state, { compact: true })}
      <div class="sv-linha-acoes"><button type="button" class="dungeon-btn dungeon-btn-secondary" data-dungeon="roll-d20" data-focus-zone="barra"><span>Rolar d20</span>${secret}</button></div></div>`;
}

const isSecretEntry = (entry) => entry.visibility === "gm" || entry.visibility === "blind";
const secretMark = (entry) => (isSecretEntry(entry) ? `${dungeonIcon("lock", 13)}<span class="sr-only">Só para o Mestre:</span> ` : "");

/** A última fala numa linha: o nome até a vírgula e, na rolagem, o total num elemento próprio, que as reticências não cortam. */
function renderLastLine(state) {
  const last = visibleChronicle(state).at(-1);
  if (!last) return "A crônica ainda está vazia.";
  const text = checkEntryText(last, state.campaignDoc || state);
  const [, before, total, tag] = (String(last.badge).startsWith("Rolagem") && /^(.*) = (-?\d+)(\D*)$/s.exec(text)) || [null, text, "", ""];
  const totalHtml = total ? `<strong class="sv-fala-total">= ${total}</strong>` : "";
  return `${secretMark(last)}<span class="sv-fala-texto"><strong>${escapeHtml(String(last.speaker).split(",")[0])}</strong> ${escapeHtml(before + tag)}</span>${totalHtml}`;
}

function renderGavetaLine(entry, state) {
  const secret = isSecretEntry(entry);
  return `<li${secret ? ' class="is-secret-roll"' : ""}>${secretMark(entry)}<strong>${escapeHtml(entry.speaker)}</strong> ${escapeHtml(checkEntryText(entry, state.campaignDoc || state))}</li>`;
}

/**
 * Gaveta "Dados e crônica" logo abaixo do mapa e dos atalhos dele (o HUD segue colado ao mapa): a bandeja de dados com as últimas linhas visíveis da crônica logo abaixo
 * dos botões de rolar, ao alcance no celular sem rolar para longe do mapa. Recolhível; o aberto ou fechado sobrevive ao redesenho (`data-dungeon-details`).
 * @param {object} state Estado da sessão dungeon.
 * @returns {string} HTML da gaveta.
 */
export function renderTableGaveta(state) {
  const lines = visibleChronicle(state).slice(-GAVETA_LINES);
  const log = lines.length
    ? `<ol class="sv-gaveta-linhas" aria-label="Últimas linhas da crônica">${lines.map((e) => renderGavetaLine(e, state)).join("")}</ol>`
    : `<p class="dungeon-muted sv-gaveta-vazia">A crônica ainda está vazia.</p>`;
  return `
    <details class="sv-mesa-gaveta" data-dungeon-details="mesa-gaveta" data-dungeon-zone="mesaGaveta" open>
      <summary>Dados e crônica</summary>
      ${renderDiceTray(state, log)}
    </details>`;
}

function renderDiceSegment(dice) {
  return `
      <details class="dungeon-drawer-segment" data-dungeon-details="z3-dice" open>
        <summary>Bandeja de dados</summary>
        ${dice}
      </details>`;
}

/**
 * Zona Z3: drawer colapsável (crônica, dados e handouts) para sessão jogador; grade 2 colunas + handouts para GM.
 *
 * @param {object} state Estado da sessão.
 * @param {boolean} [playerSession=false] Se true, usa layout drawer; se false, grade 2 colunas.
 * @param {{ diceNearMap?: boolean, withoutForm?: boolean }} [opts] `diceNearMap`: a bandeja já está na gaveta perto do mapa e
 *   sai daqui; `withoutForm`: o campo de fala já está na primeira tela.
 * @returns {string} HTML do bloco Z3.
 */
export function renderZ3SessionBlock(state, playerSession = false, opts = {}) {
  const chronicle = renderChronicleColumn(state, opts);
  const dice = renderDiceAside(state, { hideTacticalDemo: playerSession, withoutTray: opts.diceNearMap });
  const handouts = renderHandoutViewer(state);
  const hasShared = (state.notes || []).some((n) => n.visibility === "shared" || n.visibility === "public");
  if (!playerSession) {
    const gmHandouts = hasShared
      ? `<details class="dungeon-drawer-segment dungeon-drawer-handouts" data-dungeon-details="z3-handouts" open><summary>Handouts compartilhados</summary>${handouts}</details>`
      : "";
    return `<div class="dungeon-table-layout">${chronicle}${dice}</div>${gmHandouts}`;
  }
  return `
    <div class="dungeon-z3-drawer" data-dungeon-zone="narrativeRoll">
      <details class="dungeon-drawer-segment" data-dungeon-details="z3-chronicle" open>
        <summary>Crônica da mesa</summary>
        ${chronicle}
      </details>
      ${opts.diceNearMap ? "" : renderDiceSegment(dice)}
      <details class="dungeon-drawer-segment dungeon-drawer-handouts" data-dungeon-details="z3-handouts"${hasShared ? " open" : ""}>
        <summary>Handouts</summary>
        ${handouts}
      </details>
    </div>`;
}
