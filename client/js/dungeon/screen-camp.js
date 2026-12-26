/**
 * @file Tela 1 do AI Social Dungeon: Acampamento — Campanhas Locais no topo, Notas/Backup e a chamada para a Mesa abaixo.
 * Os blocos de demonstração (mesas de exemplo, postos da fogueira, divisão entre comunidades) saíram da tela de jogo.
 * A chamada "Entrar na Mesa" só aparece com campanha aberta e leva à mesa dela; sem campanha, o botão principal é criar uma.
 */
import { escapeHtml } from "../shared/html.js";
import { renderStateCard } from "../shared/state-card.js";
import { dungeonIcon, renderCampfireSceneSvg } from "./rpg-illustrations.js";
import { renderNotesPanel } from "./screen-notes.js";
import { renderLootPanel, renderPartyPanel } from "./screen-party-panels.js";
import { isMesaRedeLabEnabled } from "./vtt-rede-escolha.js";

const SYSTEM_PRESETS = [
  { id: "d20_fantasy", label: "d20 Fantasia" },
  { id: "tormenta20", label: "Tormenta20" },
  { id: "libre", label: "Livre" },
  { id: "investigacao", label: "Investigação" },
];

function nextTurnName(state) {
  const [first, second] = state.favorites;
  return state.drf?.nextCommunityId === second.id ? second.name : first.name;
}

/**
 * Rótulos do slider de comunidades (nome, % e MB de cada uma). O bloco do slider saiu da tela de jogo; a função fica
 * para quem ainda atualiza os rótulos no lugar (`refreshFavoriteSlider`), que sem o bloco na tela não acha nada e não faz nada.
 *
 * @param {object} state Estado da sessão (`favorites`, `allocations`).
 * @returns {string} HTML interno de `.dungeon-slider-labels`.
 */
export function renderFavoriteSliderLabels(state) {
  const [first, second] = state.favorites;
  const firstMb = Math.round(state.allocations?.[0]?.allocatedDiskMb ?? 614);
  const secondMb = Math.round(state.allocations?.[1]?.allocatedDiskMb ?? 410);
  return `
          <span><strong>${escapeHtml(first.name)}</strong> · ${first.sliderWeight}% (${firstMb} MB)</span>
          <span><strong>${escapeHtml(second.name)}</strong> · ${second.sliderWeight}% (${secondMb} MB)</span>`;
}

/**
 * Atualiza, no lugar, os rótulos do slider e o chip "Próximo turno" depois de um passo do arrasto.
 *
 * @param {ParentNode} root Contêiner da tela do acampamento.
 * @param {object} state Estado da sessão já atualizado por `updateFavoriteSlider`.
 * @returns {void}
 */
export function refreshFavoriteSlider(root, state) {
  const labels = root.querySelector(".dungeon-slider-labels");
  if (labels) labels.innerHTML = renderFavoriteSliderLabels(state);
  const chip = root.querySelector("[data-dungeon-next-turn]");
  if (chip) chip.textContent = `Próximo turno: ${nextTurnName(state)}`;
}

/** Botão e aviso do teste de queda de nó: só aparecem com a flag de laboratório da Mesa em rede. */
function renderFailoverLab() {
  return `
          <button type="button" class="dungeon-btn dungeon-btn-secondary" data-dungeon="failover">${dungeonIcon("bolt", 16)}<span>Testar Queda de GPU (k-1)</span></button>`;
}

function renderFailoverNotice(state) {
  return `
        <p class="dungeon-inline-status" role="status">${escapeHtml(state.failoverNotice)}</p>`;
}

/** Nome da campanha aberta: o da lista de campanhas; se ela ainda não carregou, o nome da mesa no estado. */
function activeCampaignName(state) {
  const camp = Array.isArray(state.campaigns) ? state.campaigns.find((c) => c.id === state.campaignId) : null;
  return camp?.name || state.tableName || "";
}

/** Chamada para a mesa da campanha aberta. Sem campanha aberta não há mesa para entrar: o herói não aparece. */
function renderCampHero(state, lab) {
  if (!state.campaignId) return "";
  return `
    <section class="dungeon-hero-camp">
      <div class="dungeon-hero-art">${renderCampfireSceneSvg()}</div>
      <div class="dungeon-hero-copy">
        <span class="dungeon-eyebrow">Sua mesa</span>
        <h2>${escapeHtml(activeCampaignName(state))}</h2>
        <p class="dungeon-lead">A mesa roda no seu aparelho, sem servidor guardando a partida e sem mensalidade.</p>
        <div class="dungeon-hero-actions">
          <a class="dungeon-btn dungeon-btn-primary" href="#/dungeon/mesa/${encodeURIComponent(state.campaignId)}">${dungeonIcon("sword", 16)}<span>Entrar na Mesa →</span></a>
${lab ? renderFailoverLab() : ""}
        </div>${lab ? renderFailoverNotice(state) : ""}
      </div>
    </section>`;
}

function formatBytesMb(bytes) {
  const num = Number(bytes) || 0;
  if (num < 1024 * 1024) return `${Math.max(0, Math.round(num / 1024))} KB`;
  return `${(num / (1024 * 1024)).toFixed(1)} MB`;
}

function renderStorageMeter(usage) {
  if (!usage || !usage.isSupported) {
    return `<p class="dungeon-muted">Armazenamento local neste navegador (sem nuvem ilimitada): exporte backups <code>.voxrpg.zip</code> periodicamente.</p>`;
  }
  const pct = Math.max(0, Math.min(100, Number(usage.percentage) || 0));
  const durLabel = usage.persisted ? "proteção contra limpeza ativa" : "proteção solicitada ao criar a 1ª campanha";
  return `
    <div class="dungeon-slider-card" aria-label="Uso de disco local da Mesa">
      <div class="dungeon-hp-label">
        <span>Disco local neste aparelho (${durLabel})</span>
        <strong>${formatBytesMb(usage.usage)} / ${formatBytesMb(usage.quota)} (${pct}%)</strong>
      </div>
      <div class="dungeon-bar"><div class="dungeon-bar-fill" style="width:${pct}%"></div></div>
      <p class="dungeon-muted">Sem nuvem ilimitada: o teto real é a cota deste aparelho. Faça cópias <code>.voxrpg.zip</code> ou cifradas <code>.voxrpg.enc</code>.</p>
    </div>`;
}

/** Moldura comum dos cartões de campanha (salva ou antiga sem conta): selo, sistema, nome, contagem e ações. */
function renderCampaignCardShell(camp, { badge, actions, featured = false }) {
  return `
    <article class="dungeon-table-card${featured ? " is-featured" : ""}">
      <div class="dungeon-table-meta">${badge}<span class="dungeon-code-tag">${escapeHtml(camp.system || "d20_fantasy")}</span></div>
      <h3>${escapeHtml(camp.name)}</h3>
      <p class="dungeon-muted">${Number(camp.sheetCount) || 1} ficha(s) · ${Number(camp.chronicleCount) || 0} entrada(s) na crônica.</p>
      <div class="dungeon-card-actions">${actions}</div>
    </article>`;
}

/**
 * Na sessão de convidado nenhuma campanha do aparelho está ativa. Se uma delas tem o id da mesa visitada, o endereço da
 * Mesa leva à do Mestre: o cartão fica só com "Abrir Campanha", menos na aba anfitriã que abriu o próprio convite.
 */
function campaignCardScope(state) {
  if (state.joinMode !== "p2p_player") return { activeId: state.campaignId, visitedId: "" };
  return { activeId: "", visitedId: state._hostSeat === state.campaignId ? "" : state.campaignId };
}

function renderSavedCampaignCard(camp, { activeId, visitedId }, pendingDeleteId) {
  const isActive = camp.id === activeId;
  const isConfirming = camp.id === pendingDeleteId;
  const badge = isActive
    ? `<span class="dungeon-badge-ok">Ativa neste aparelho</span>`
    : `<span class="dungeon-code-tag">Salva localmente</span>`;
  const openLabel = isActive ? "Recarregar" : "Abrir Campanha";
  const deleteControl = isConfirming
    ? `<p class="dungeon-delete-warning" role="alert">Isto apaga a campanha neste aparelho e não dá para desfazer.</p><button type="button" class="dungeon-btn dungeon-btn-danger" data-dungeon="confirm-delete-campaign" data-campaign-id="${escapeHtml(camp.id)}" aria-label="Confirmar exclusão de ${escapeHtml(camp.name)}">Confirmar exclusão</button><button type="button" class="dungeon-btn dungeon-btn-ghost" data-dungeon="cancel-delete-campaign">Cancelar</button>`
    : `<button type="button" class="dungeon-btn dungeon-btn-ghost" data-dungeon="arm-delete-campaign" data-campaign-id="${escapeHtml(camp.id)}" aria-label="Excluir ${escapeHtml(camp.name)}">Excluir</button>`;
  const play = camp.id === visitedId ? "" : `<a class="dungeon-btn dungeon-btn-play" href="#/dungeon/mesa/${encodeURIComponent(camp.id)}">Jogar na Mesa →</a>`;
  const actions = `
        ${play}
        <button type="button" class="dungeon-btn dungeon-btn-secondary" data-dungeon="open-campaign" data-campaign-id="${escapeHtml(camp.id)}" aria-label="${openLabel} ${escapeHtml(camp.name)}">${openLabel}</button>
        ${deleteControl}`;
  return renderCampaignCardShell(camp, { badge, actions, featured: isActive });
}

/** Cartão de campanha antiga sem conta: não abre nem exclui; só oferece trazer para a conta ativa, com confirmação. */
function renderUnclaimedCampaignCard(camp, pendingClaimId) {
  const id = escapeHtml(camp.id);
  const name = escapeHtml(camp.name);
  const control = camp.id === pendingClaimId
    ? `<p class="dungeon-delete-warning" role="alert">"${name}" vai aparecer só nesta conta, e as outras contas deste aparelho deixam de ver esta campanha. Não dá para desfazer por aqui.</p><button type="button" class="dungeon-btn dungeon-btn-secondary" data-dungeon="confirm-claim-campaign" data-campaign-id="${id}" aria-label="Confirmar que ${name} é desta conta">Confirmar, é desta conta</button><button type="button" class="dungeon-btn dungeon-btn-ghost" data-dungeon="cancel-claim-campaign">Cancelar</button>`
    : `<button type="button" class="dungeon-btn dungeon-btn-secondary" data-dungeon="arm-claim-campaign" data-campaign-id="${id}" aria-label="Trazer ${name} para esta conta">Trazer para esta conta</button>`;
  return renderCampaignCardShell(camp, { badge: `<span class="dungeon-code-tag">Sem conta</span>`, actions: control });
}

function renderUnclaimedCampaigns(state) {
  if (!state.unclaimedCampaigns?.length) return "";
  return `
      <div class="dungeon-action-form" role="group" aria-label="Campanhas antigas sem conta">
        <span class="dungeon-eyebrow">Campanhas antigas sem conta</span>
        <p class="dungeon-muted">Estas campanhas foram salvas neste aparelho antes de a Mesa separar as campanhas por conta. Elas continuam guardadas aqui. Se uma delas é sua, traga para esta conta para abrir e jogar.</p>
        <div class="dungeon-tables-grid">${state.unclaimedCampaigns.map((c) => renderUnclaimedCampaignCard(c, state.pendingClaimId)).join("")}</div>
      </div>`;
}

function renderCalendarPanel(state) {
  const label = state.worldDateLabel || "Calendário disponível ao abrir uma campanha.";
  return `
    <details class="sv-camp-details" data-dungeon-details="camp-rest">
      <summary>Descanso e tempo do mundo</summary>
      <div class="dungeon-action-form" aria-label="Calendário do mundo">
      <span class="dungeon-eyebrow">Tempo do Mundo</span>
      <p class="dungeon-inline-status" role="status">${escapeHtml(label)}</p>
      <div class="dungeon-card-actions">
        <button type="button" class="dungeon-btn dungeon-btn-ghost" data-dungeon="calendar-round">+1 Rodada (6s)</button>
        <button type="button" class="dungeon-btn dungeon-btn-ghost" data-dungeon="calendar-10m">+10 min</button>
        <button type="button" class="dungeon-btn dungeon-btn-ghost" data-dungeon="calendar-short-rest">Descanso Curto</button>
        <button type="button" class="dungeon-btn dungeon-btn-ghost" data-dungeon="calendar-long-rest">Descanso Longo</button>
      </div>
      </div>
    </details>`;
}

function renderPendingRestore({ whose, name }) {
  if (whose) return `
      <p class="dungeon-muted">A ficha &quot;${escapeHtml(name)}&quot; é de ${escapeHtml(whose)}. O que fazer com o arquivo?</p>
      <div class="dungeon-card-actions" role="group" aria-label="Onde pôr a ficha do arquivo">
        <button type="button" class="dungeon-btn dungeon-btn-primary" data-dungeon="confirm-restore" data-pick="new">Criar outra ficha, só do Mestre</button>
        <button type="button" class="dungeon-btn dungeon-btn-secondary" data-dungeon="confirm-restore">Trocar a ficha de ${escapeHtml(whose)}</button>
        <button type="button" class="dungeon-btn dungeon-btn-ghost" data-dungeon="confirm-restore" data-pick="skip">Não importar</button>
      </div>`;
  return `
      <div class="dungeon-card-actions" role="group" aria-label="Confirmar restauração">
        <button type="button" class="dungeon-btn dungeon-btn-secondary" data-dungeon="confirm-restore">Substituir pela cópia do arquivo</button>
      </div>`;
}

function renderBackupControls(state) {
  return `
    <div class="dungeon-action-form">
      <span class="dungeon-eyebrow">Backup Portátil &amp; Obsidian</span>
      <div class="dungeon-card-actions">
        <button type="button" class="dungeon-btn dungeon-btn-secondary" data-dungeon="export-voxrpg">Exportar .voxrpg.zip</button>
        <button type="button" class="dungeon-btn dungeon-btn-ghost" data-dungeon="export-chronicle-md">Exportar Crônica .md</button>
        <button type="button" class="dungeon-btn dungeon-btn-ghost" data-dungeon="export-voxrpg-enc">Exportar Cifrado (.voxrpg.enc)</button>
      </div>
      <div class="dungeon-input-row">
        <label class="sr-only" for="dungeon-backup-passphrase">Senha do backup cifrado</label>
        <input id="dungeon-backup-passphrase" class="dungeon-input" type="password" autocomplete="off" placeholder="Senha do backup (mín. 12 caracteres) para cifrar/abrir .voxrpg.enc" />
      </div>
      <div class="dungeon-input-row dungeon-import-row">
        <label for="dungeon-import-file" class="dungeon-btn dungeon-btn-secondary dungeon-file-trigger">Importar .voxrpg.zip, .voxrpg.enc, .md ou .canvas</label>
        <input id="dungeon-import-file" class="sr-only" type="file" accept=".zip,.enc,.md,.canvas,application/zip,application/json,text/markdown" data-dungeon="import-file" />
      </div>${state.pendingRestore ? renderPendingRestore(state.pendingRestore) : ""}
    </div>`;
}

function renderSavedCampaignsGrid(state, list) {
  if (!list.length) {
    return renderStateCard({ kind: "empty", text: "Nenhuma campanha salva ainda neste aparelho. Crie sua primeira campanha acima ou importe um pacote .voxrpg.zip, nota .md ou quadro .canvas." });
  }
  return `<div class="dungeon-tables-grid">${list.map((c) => renderSavedCampaignCard(c, campaignCardScope(state), state.pendingDeleteId)).join("")}</div>`;
}

function renderCampaignsSection(state) {
  const list = Array.isArray(state.campaigns) ? state.campaigns : [];
  const loading = !list.length && !state.persistenceReady && !state.persistenceUnavailable; // antes da leitura do disco, "0 campanhas" seria mentira
  const noticeHtml = state.campaignNotice ? `<p class="dungeon-inline-status">${escapeHtml(state.campaignNotice)}</p>` : "";
  const presetOpts = SYSTEM_PRESETS.map((p) => `<option value="${p.id}">${escapeHtml(p.label)}</option>`).join("");
  return `
    <section class="dungeon-panel" aria-label="Campanhas salvas localmente">
      <div class="dungeon-section-head">
        <div>
          <span class="dungeon-eyebrow">Mesa Soberana · Persistência Local</span>
          <h1>Suas Campanhas neste Aparelho</h1>
        </div>
        <span class="dungeon-code-tag">${loading ? "Carregando campanhas…" : `${list.length} campanha(s) salva(s)`}</span>
      </div>
      <form class="dungeon-action-form" data-dungeon="create-campaign-form">
        <div class="dungeon-input-row">
          <label class="sr-only" for="dungeon-campaign-name">Nome da nova campanha</label>
          <input id="dungeon-campaign-name" class="dungeon-input" type="text" name="campaignName" maxlength="80" placeholder="Nome da campanha (ex.: Crônicas de Vila Nova)" autocomplete="off" />
          <label class="sr-only" for="dungeon-campaign-system">Sistema / preset da campanha</label>
          <select id="dungeon-campaign-system" class="dungeon-input dungeon-select-preset">${presetOpts}</select>
          <button type="submit" class="dungeon-btn ${state.campaignId ? "dungeon-btn-secondary" : "dungeon-btn-primary"}">Criar Campanha</button>
        </div>
      </form>
      ${noticeHtml}
      ${loading ? renderStateCard({ kind: "loading", text: "Carregando campanhas deste aparelho…" }) : renderSavedCampaignsGrid(state, list) + renderUnclaimedCampaigns(state)}
      ${state.campaignId ? renderCalendarPanel(state) : ""}
      ${renderStorageMeter(state.storageUsage)}
      ${renderBackupControls(state)}
    </section>`;
}

/**
 * Renderiza a Tela 1 (Acampamento): campanhas locais, notas, grupo e, com campanha aberta, a chamada para entrar na Mesa dela.
 *
 * @param {object} state Estado atual da sessão AI Social Dungeon.
 * @param {{lab?: boolean}} [opts] `lab`: força o teste de queda de nó ligado ou desligado (padrão: a flag `vox.lab.mesa-rede`).
 * @returns {string} HTML interno para a moldura `.dungeon-sanctum`.
 */
export function renderCampScreen(state, opts = {}) {
  const lab = opts.lab ?? isMesaRedeLabEnabled();
  return `
    ${renderCampaignsSection(state)}
    ${state.campaignId ? renderNotesPanel(state) : ""}
    ${state.campaignId ? renderPartyPanel(state) + renderLootPanel(state) : ""}
    ${renderCampHero(state, lab)}`;
}
