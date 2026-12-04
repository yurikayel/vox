/**
 * @file Tela 3 do AI Social Dungeon: Grimório da Ficha & Crônica @tag (#/dungeon/ficha/:charId).
 */
import { escapeHtml } from "../shared/html.js";
import { renderStateCard } from "../shared/state-card.js";
import { projectCharacterPools } from "../rpg-sheet-and-lore.js";
import { abilityModifier } from "./dice-engine.js";
import { dungeonIcon, renderHeroPortraitSvg } from "./rpg-illustrations.js";
import { renderLevelUpWizard, renderSheetEditPanel } from "./screen-sheet-levelup.js";
import { renderDerivedStrip, resolveSheetSystem } from "./screen-sheet-derived.js";
import { renderPlayTab, renderSheetTabs, splitSheetActions } from "./screen-sheet-tabs.js";
import { renderInventoryPanel } from "./screen-sheet-inventory.js";
import { ACTION_ERROR_ID } from "./action-form-issue.js";

const ABILITY_META = [
  { key: "str", short: "FOR", label: "Força" },
  { key: "dex", short: "DES", label: "Destreza" },
  { key: "con", short: "CON", label: "Constituição" },
  { key: "int", short: "INT", label: "Inteligência" },
  { key: "wis", short: "SAB", label: "Sabedoria" },
  { key: "cha", short: "CAR", label: "Carisma" },
];

const SHEET_ROLL_MODES = [
  { id: "normal", label: "Normal" },
  { id: "advantage", label: "Vantagem" },
  { id: "disadvantage", label: "Desvantagem" },
];

function formatMod(score) {
  const mod = abilityModifier(score);
  return mod >= 0 ? `+${mod}` : String(mod);
}

function derivePortraitCode(sheet) {
  const src = String(sheet?.role_title || sheet?.attributes_lww?.class_name || sheet?.name || "AVT").trim();
  const letters = src.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z]/gi, "");
  return (letters.slice(0, 3) || "AVT").toUpperCase();
}

/**
 * O pacote tem algum atributo da lista de botões (GURPS e pacote desconhecido não têm).
 * @param {{derived: {abilities: object[]}}|null} sys Pacote e derivados da ficha (`resolveSheetSystem`).
 * @returns {boolean} `true` se o cabeçalho mostra botão de atributo.
 */
export function hasAbilityButtons(sys) {
  const derived = sys?.derived.abilities || [];
  return ABILITY_META.some((item) => derived.some((a) => a.id === item.key));
}

function renderAbilityButtons(sheet) {
  const ab = sheet.attributes_lww?.abilities || {};
  const derived = resolveSheetSystem(sheet)?.derived.abilities || [];
  const own = ABILITY_META.filter((item) => derived.some((a) => a.id === item.key));
  return own.map((item) => {
    const score = Number(ab[item.key]) || 10;
    const mod = derived.find((a) => a.id === item.key)?.modifier;
    const shown = mod === undefined ? formatMod(score) : mod >= 0 ? `+${mod}` : String(mod);
    return `<button type="button" class="dungeon-choice-card dungeon-attr-box" data-dungeon="roll-ability" data-ability="${item.key}" aria-label="Rolar teste de ${item.label}"><strong>${score} (${shown})</strong><span>${item.short} · Rolar</span></button>`;
  }).join("");
}

/**
 * Cabeçalho da ficha: retrato, nome, classe e nível.
 * @param {object} sheet Ficha ativa.
 * @returns {string} HTML.
 */
export function renderSheetHero(sheet) {
  const attrs = sheet.attributes_lww || {};
  const level = Number(attrs.level) || 1;
  const sys = resolveSheetSystem(sheet);
  const ac = sys?.derived.armored ? sys.derived.armorClass : Number(attrs.armor_class) || 10;
  const buttons = renderAbilityButtons(sheet);
  const hint = buttons ? " — clique em um atributo para rolar direto na crônica." : "";
  const subtitle = sheet.role_title || attrs.class_name || "Aventureiro";
  return `
    <section class="dungeon-sheet-hero">
      <div class="dungeon-portrait-box">${renderHeroPortraitSvg(derivePortraitCode(sheet))}</div>
      <div class="dungeon-hero-copy">
        <span class="dungeon-eyebrow">Ficha guardada neste aparelho, funciona sem internet · Nível ${level} · CA ${ac}</span>
        <h1>${escapeHtml(sheet.name)}</h1>
        <p class="dungeon-muted">${escapeHtml(subtitle)}${hint}</p>
        <button type="button" class="dungeon-btn dungeon-btn-secondary" data-dungeon="level-up-open">Subir de Nível</button>
        <div class="dungeon-attr-row">${buttons}</div>
      </div>
    </section>`;
}

/**
 * Formulário "Adicionar ação". Com `issue`, o erro aparece logo abaixo dos campos (dentro do formulário, onde a pessoa está
 * olhando) e cada campo inválido o aponta por `aria-describedby` e `aria-invalid`.
 * @param {{ message: string, fields?: string[] }|null} [issue] Erro da última tentativa de adicionar.
 * @returns {string} HTML do formulário.
 */
function renderAddActionForm(issue = null) {
  const bad = (field) => (issue?.fields?.includes(field) ? ` aria-invalid="true" aria-describedby="${ACTION_ERROR_ID}"` : "");
  const alert = issue ? `<p id="${ACTION_ERROR_ID}" class="dungeon-alert-warn" role="alert">${escapeHtml(issue.message)}</p>` : "";
  return `
    <form class="dungeon-action-form" data-dungeon="add-action-form">
      <div class="dungeon-input-row">
        <label class="sr-only" for="dungeon-action-label">Nome da ação</label>
        <input id="dungeon-action-label" class="dungeon-input" type="text" maxlength="60" placeholder="Nova ação (ex.: Arco Longo)" autocomplete="off"${bad("label")} />
        <label class="sr-only" for="dungeon-action-formula">Fórmula da rolagem</label>
        <input id="dungeon-action-formula" class="dungeon-input" type="text" maxlength="80" placeholder="Rolagem (ex.: 1d20+@des+@prof)" autocomplete="off"${bad("roll")} />
        <label class="sr-only" for="dungeon-action-damage">Fórmula de dano opcional</label>
        <input id="dungeon-action-damage" class="dungeon-input" type="text" maxlength="80" placeholder="Dano opcional (ex.: 1d8+@des)" autocomplete="off"${bad("damage")} />
        <button type="submit" class="dungeon-btn dungeon-btn-secondary">Adicionar Ação</button>
      </div>
      ${alert}
    </form>`;
}

function renderRollStatusBanner(state) {
  if (state.rollError) return `<p class="dungeon-alert-warn" role="alert">${escapeHtml(state.rollError)}</p>`;
  const last = state.lastFormulaRoll;
  if (!last?.ok) return "";
  const secret = last.visibility === "gm" ? ` <span class="dungeon-secret-tag"><span aria-hidden="true">🔒</span> Só para o Mestre</span>` : "";
  return `<p class="dungeon-inline-status" role="status">Última rolagem (${escapeHtml(last.label || last.formula)}): <strong>${escapeHtml(String(last.total))}</strong>${secret}</p>`;
}

/** Chip "Só para o Mestre": a próxima rolagem (teste, ataque, dano ou fórmula) sai só para o autor e o Mestre. */
function renderSecretChip(state) {
  const on = Boolean(state.rollSecret);
  return `<button type="button" class="dungeon-chip-btn${on ? " is-selected" : ""}" data-dungeon="roll-secret" aria-pressed="${on}" aria-describedby="dungeon-secret-hint">Só para o Mestre</button>`;
}

function renderRollModes(state) {
  const mode = state.rollMode || "normal";
  const chips = SHEET_ROLL_MODES.map((m) => {
    const cls = m.id === mode ? " is-selected" : "";
    return `<button type="button" class="dungeon-chip-btn${cls}" data-dungeon="roll-mode" data-mode="${m.id}" aria-pressed="${m.id === mode}">${escapeHtml(m.label)}</button>`;
  }).join("");
  const hint = `<span id="dungeon-secret-hint" class="dungeon-muted">Vale para a próxima rolagem (teste, ataque, dano ou fórmula), uma por vez.</span>`;
  return `<div class="dungeon-chips-row" role="group" aria-label="Modo de rolagem">${chips}${renderSecretChip(state)}</div>${hint}${renderRollStatusBanner(state)}`;
}

function renderActionCard(act) {
  const dmg = act.damage ? ` · Dano ${escapeHtml(act.damage)}` : "";
  const id = escapeHtml(act.id);
  return `
      <div class="dungeon-action-card-wrap">
        <button type="button" class="dungeon-choice-card" data-dungeon="roll-action" data-action-id="${id}"><strong>${escapeHtml(act.label)}</strong><span>${escapeHtml(act.roll)}${dmg}</span></button>
        <button type="button" class="dungeon-chip-btn dungeon-action-remove" data-dungeon="remove-action" data-action-id="${id}" aria-label="Remover ação ${escapeHtml(act.label)}">×</button>
      </div>`;
}

/**
 * Painel de atributos (testes e salvaguardas) da ficha ativa.
 * @param {object} state Estado da sessão.
 * @returns {string} HTML.
 */
export function renderAbilitiesPanel(state) {
  const { abilities } = splitSheetActions(state.sheet?.sheet_meta?.clickable_actions || []);
  const cards = abilities.map(renderActionCard).join("");
  return `
    <section class="dungeon-panel" aria-label="Ataques e habilidades da ficha">
      <span class="dungeon-eyebrow">Ficha clicável · Dados justos</span>
      <h2 tabindex="-1" data-actions-focus>Ataques e Habilidades</h2>
      <div class="dungeon-brain-grid">${cards || renderStateCard({ kind: "empty", text: "Nenhuma ação clicável cadastrada nesta ficha." })}</div>
      ${renderAddActionForm(state.actionFormIssue)}
    </section>`;
}

function renderResourceMeters(sheet, projected) {
  const pools = projected.pools;
  const hpMax = sheet.pools_base?.hp_max || 24;
  const slotMax = Number(sheet.pools_base?.spell_slots_max?.l1) || 3;
  const conflictHtml = projected.overdraftConflicts.length
    ? `<p class="dungeon-alert-warn" role="status"><strong>Proteção contra gasto além do saldo:</strong> ${projected.overdraftConflicts.length} tentativa(s) de gastar mais do que havia foram travadas em 0.</p>`
    : "";
  return `
    <section class="dungeon-panel">
      <div class="dungeon-section-head">
        <div>
          <span class="dungeon-eyebrow">Recursos da Expedição</span>
          <h2>Vida, Moedas e Magia</h2>
        </div>
        <div class="dungeon-card-actions">
          <button type="button" class="dungeon-btn dungeon-btn-ghost" data-dungeon="hp-minus">-1 PV</button>
          <button type="button" class="dungeon-btn dungeon-btn-ghost" data-dungeon="hp-plus">+1 PV</button>
          <button type="button" class="dungeon-btn dungeon-btn-secondary" data-dungeon="spend-10">Comprar Poção (-10 moedas)</button>
        </div>
      </div>
      <div class="dungeon-meters-grid">
        <div class="dungeon-meter-card"><span>Vida Total</span><strong>${pools.hp_current ?? hpMax} / ${hpMax} PV</strong></div>
        <div class="dungeon-meter-card"><span>Moedas de Ouro</span><strong>${pools.currency_gp ?? 0}</strong></div>
        <div class="dungeon-meter-card"><span>Espaços de Magia (1º)</span><strong>${pools.spell_slot_l1 ?? slotMax} / ${slotMax}</strong></div>
      </div>
      ${conflictHtml}
    </section>`;
}

function renderLoreCard(node) {
  const badgeCls = node.verified ? "is-verified" : node.disputed ? "is-disputed" : "is-rumor";
  const badgeLabel = node.verified ? "Fato Confirmado" : node.disputed ? "Contestado pela Mesa" : "Boato de Taverna";
  const icon = node.verified ? dungeonIcon("verified", 16) : dungeonIcon("beer", 16);
  const witnessesLabel = node.attestations.length === 1 ? "testemunha" : "testemunhas";
  const actionsHtml = node.verified
    ? `<span class="dungeon-muted">Assinado por ${node.attestations.length} ${witnessesLabel}</span>`
    : `<div class="dungeon-card-actions">
        <button type="button" class="dungeon-btn dungeon-btn-primary" data-dungeon="confirm-lore" data-lore-id="${escapeHtml(node.id)}">Confirmar como Verdade</button>
        <button type="button" class="dungeon-btn dungeon-btn-ghost" data-dungeon="dispute-lore" data-lore-id="${escapeHtml(node.id)}">Desmentir</button>
      </div>`;
  return `
    <article class="dungeon-lore-card ${badgeCls}">
      <div class="dungeon-lore-top">
        <span class="dungeon-code-tag">${escapeHtml(node.tag)}</span>
        <span class="dungeon-lore-badge ${badgeCls}">${icon}<span>${badgeLabel}</span></span>
      </div>
      <h3>${escapeHtml(node.title)}</h3>
      <p class="dungeon-muted">${escapeHtml(node.summary)}</p>
      <div class="dungeon-lore-foot"><span class="dungeon-muted">Relator: ${escapeHtml(node.authorName)}</span>${actionsHtml}</div>
    </article>`;
}

function renderLedgerPanel(sheet) {
  const ops = (sheet.delta_ledger || []).slice(-6).reverse().map((op) => {
    const sign = op.delta >= 0 ? "+" : "";
    const label = op.target_pool === "currency_gp" ? "moedas" : op.target_pool === "hp_current" ? "PV" : (op.target_pool || "recurso");
    return `<li><strong>${escapeHtml(`${sign}${op.delta}`)} ${escapeHtml(label)}</strong> — ${escapeHtml(op.reason || "Ação em mesa")}</li>`;
  }).join("");
  return `
    <section class="dungeon-panel">
      <span class="dungeon-eyebrow">Registro Imutável</span>
      <h2>Histórico da Mesa</h2>
      ${ops ? `<ul class="dungeon-clean-list">${ops}</ul>` : renderStateCard({ kind: "empty", text: "Nenhuma movimentação ainda neste turno." })}
    </section>`;
}

function renderPublicNotesSection(state) {
  const isGm = state.viewerRole === "gm";
  const notes = (state.notes || []).filter((n) => isGm || n.visibility !== "gm_only");
  if (!notes.length) return "";
  const cards = notes.map((n) => {
    const tags = (n.tags || []).map((t) => `<span class="dungeon-code-tag">#${escapeHtml(t)}</span>`).join(" ");
    const links = (n.links || []).length ? `<p class="dungeon-muted">Vínculos: ${n.links.map((l) => `<code>[[${escapeHtml(l)}]]</code>`).join(", ")}</p>` : "";
    return `<article class="dungeon-lore-card"><div class="dungeon-lore-top"><h3>${escapeHtml(n.title)}</h3><div>${tags}</div></div><p class="dungeon-muted">${escapeHtml(n.publicMarkdown || "")}</p>${links}</article>`;
  }).join("");
  return `<section class="dungeon-panel" aria-label="Notas públicas importadas"><span class="dungeon-eyebrow">Obsidian · Handouts Públicos</span><h2>Notas e Pistas da Campanha</h2><div class="dungeon-lore-grid">${cards}</div></section>`;
}

function renderLoreSection(loreNodes) {
  const loreHtml = loreNodes.map(renderLoreCard).join("");
  return `
    <section class="dungeon-panel">
      <div class="dungeon-section-head">
        <div><span class="dungeon-eyebrow">Memória Coletiva Anti-Metagaming</span><h2>Crônica @tag (Fatos vs Boatos de Taverna)</h2></div>
      </div>
      <p class="dungeon-muted">Boatos unilaterais começam com <strong>peso baixo</strong> até outro jogador ou o Mestre confirmar em mesa.</p>
      <div class="dungeon-lore-grid">${loreHtml}</div>
    </section>`;
}

function renderSheetAudit(orderedOpsCount) {
  return `
    <details class="dungeon-audit" data-dungeon-details="sheet-audit">
      <summary>Para conferir: como a ficha é guardada</summary>
      <div class="dungeon-audit-body">
        <p><strong>Ações registradas:</strong> <code>${orderedOpsCount}</code>, em ordem, cada uma contada uma só vez.</p>
        <p><strong>Confiança nas fontes:</strong> <code>DM_CANON = 1.0</code> · <code>BILATERAL_VERIFIED = 0.85</code> · <code>UNCORROBORATED_CLAIM = 0.35</code>.</p>
        <div class="dungeon-card-actions"><button type="button" class="dungeon-btn dungeon-btn-ghost" data-dungeon="test-overdraft">Testar proteção contra gasto além do saldo</button></div>
      </div>
    </details>`;
}

/**
 * Botão "Nova ficha" (markup mínimo) ou, com o assistente aberto, a tela dele (carregada sob demanda e guardada no estado).
 * @param {object} state Estado da sessão.
 * @returns {string} HTML do botão ou do assistente.
 */
function renderNewSheetSlot(state) {
  if (state.sheetWizard && state.sheetWizardView) return state.sheetWizardView(state.sheetWizard);
  return `<div class="dungeon-input-row"><button type="button" class="dungeon-btn dungeon-btn-ghost" data-dungeon="wizard-open">Nova ficha</button></div>`;
}

/**
 * Aviso da Ficha (`state.campaignNotice`). O aviso NOVO, que a região viva ainda não anunciou (`state.noticePending`),
 * sai flutuante e fixo na viewport (`dungeon-notice-float`): no topo da Ficha ele ficava centenas de pixels acima da tela
 * de quem agiu no fim da mochila, e a pessoa não via nada. O aviso informativo flutua por 8 s (`notice-live.js`) ou até o
 * redesenho seguinte sem aviso novo, e então o mesmo `<p>` fica no lugar normal, no fluxo, até a próxima operação. O ERRO
 * de operação (`state.noticeError`) flutua sem prazo, até a próxima operação ou o botão Fechar (`notice-close`). Sem
 * `role`: quem anuncia é a região viva fixa de `notice-live.js`. O `<p>` fica no FIM da Ficha (ele é `fixed`: onde
 * aparece não depende do lugar no HTML), então o Fechar está a um Tab de quem agiu no fim da lista, e o aviso que volta ao
 * fluxo não empurra o que a pessoa lê.
 * @param {object} state Estado da sessão.
 * @returns {string} HTML do aviso, ou vazio sem aviso.
 */
function renderSheetNotice(state) {
  if (!state.campaignNotice) return "";
  const text = escapeHtml(state.campaignNotice);
  if (state.noticeError) {
    const close = `<button type="button" class="dungeon-notice-close" data-dungeon="notice-close" aria-label="Fechar aviso">Fechar</button>`;
    return `<p class="dungeon-inline-status dungeon-notice-float dungeon-notice-erro">${text} ${close}</p>`;
  }
  const cls = state.noticePending ? "dungeon-inline-status dungeon-notice-float" : "dungeon-inline-status";
  return `<p class="${cls}">${text}</p>`;
}

/**
 * Renderiza a Tela 3 (Grimório da Ficha & Crônica @tag) com saldo protegido, mochila unificada e Assistente de Nível.
 *
 * @param {object} state Estado atual da sessão AI Social Dungeon.
 * @returns {string} HTML interno para a moldura `.dungeon-sanctum`.
 */
export function renderSheetScreen(state) {
  const projected = projectCharacterPools(state.sheet.pools_base, state.sheet.delta_ledger);
  const noticeHtml = renderSheetNotice(state);
  const actions = state.sheet?.sheet_meta?.clickable_actions || [];
  const sys = resolveSheetSystem(state.sheet);
  const panels = {
    play: `${renderDerivedStrip(state.sheet, projected.pools?.hp_current ?? null)}${renderPlayTab(actions, sys?.derived.skills, hasAbilityButtons(sys), state.sheet?.system?.id)}`,
    abilities: renderAbilitiesPanel(state),
    items: renderInventoryPanel(state),
    about: `${renderSheetEditPanel(state.sheet, { issues: state.sheetEditIssues, draft: state.sheetEditDraft, link: state.voxcharLink, over: state.voxcharOver })}${renderLedgerPanel(state.sheet)}${renderPublicNotesSection(state)}${renderLoreSection(state.loreNodes)}${renderSheetAudit(projected.orderedOpsCount)}`,
  };
  return `
    ${renderNewSheetSlot(state)}
    ${renderLevelUpWizard(state)}
    <section class="dungeon-sheet-roll-controls" aria-label="Modo e resultado das rolagens">${renderRollModes(state)}</section>
    <div class="dungeon-sheet-layout">
      <div class="dungeon-sheet-aside">${renderSheetHero(state.sheet)}${renderResourceMeters(state.sheet, projected)}</div>
      <div class="dungeon-sheet-main">${renderSheetTabs(panels)}</div>
    </div>
    ${noticeHtml}`;
}
