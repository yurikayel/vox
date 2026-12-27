/**
 * @file Tela 3 do AI Social Dungeon: Grimório da Ficha (#/dungeon/ficha/:charId). A crônica de boatos e o teste de
 * proteção contra gasto, que eram demonstração, saíram da tela de jogo.
 */
import { escapeHtml } from "../shared/html.js";
import { renderStateCard } from "../shared/state-card.js";
import { projectCharacterPools } from "../rpg-sheet-and-lore.js";
import { projectReserves } from "./sheet-reserves.js";
import { abilityModifier } from "./dice-engine.js";
import { abilityShift, hasSpellSlots } from "./system-derive.js";
import { renderHeroPortraitSvg } from "./rpg-illustrations.js";
import { renderLevelUpWizard, renderSheetEditPanel } from "./screen-sheet-levelup.js";
import { renderDerivedStrip, resolveSheetSystem } from "./screen-sheet-derived.js";
import { renderPlayTab, renderSheetTabs, splitSheetActions } from "./screen-sheet-tabs.js";
import { renderInventoryPanel } from "./screen-sheet-inventory.js";
import { ACTION_ERROR_ID } from "./action-form-issue.js";
import { sheetPageOf } from "./dungeon-sync-bridge.js";
import { buildPartyView } from "./party-view-model.js";
import { renderSheetSwitcher } from "./screen-party-panels.js";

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

const signed = (mod) => (mod >= 0 ? `+${mod}` : String(mod));

/** Atributo do jeito do sistema: "12 (+1)" na 5e; no Tormenta20 só o valor do livro ("+2", "0"). */
function abilityText(score, mod, pack) {
  if (abilityShift(pack)) return mod === 0 ? "0" : signed(mod);
  return `${score} (${signed(mod)})`;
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
  const sys = resolveSheetSystem(sheet);
  const derived = sys?.derived.abilities || [];
  const own = ABILITY_META.filter((item) => derived.some((a) => a.id === item.key));
  return own.map((item) => {
    const score = Number(ab[item.key]) || 10;
    const mod = derived.find((a) => a.id === item.key)?.modifier ?? abilityModifier(score);
    return `<button type="button" class="dungeon-choice-card dungeon-attr-box" data-dungeon="roll-ability" data-ability="${item.key}" aria-label="Rolar teste de ${item.label}"><strong>${abilityText(score, mod, sys?.pack)}</strong><span>${item.short} · Rolar</span></button>`;
  }).join("");
}

/**
 * Cabeçalho da ficha: retrato, nome, classe e nível.
 * @param {object} sheet Ficha ativa.
 * @param {string} [where] Onde a ficha está guardada (`sheetPlace`).
 * @returns {string} HTML.
 */
export function renderSheetHero(sheet, where = "Ficha") {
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
        <span class="dungeon-eyebrow">${where} · Nível ${level} · CA ${ac}</span>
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

const meterCard = (label, value) => `<div class="dungeon-meter-card"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`;

/** Magia só do sistema da ficha: os espaços de quem os tem, e as reservas com máximo definido (PM do Tormenta20). */
function renderMagicMeters(sheet, pools) {
  const pack = resolveSheetSystem(sheet)?.pack;
  const { hp: _hp, ...reserves } = projectReserves(sheet, pack);
  const cards = Object.entries(reserves).map(([id, r]) => meterCard(pack.resources.find((x) => x.id === id).label, `${r.cur} / ${r.max}`));
  const slots = hasSpellSlots(pack) ? [meterCard("Espaços de Magia (1º)", `${pools.spell_slot_l1} / ${Number(sheet.pools_base?.spell_slots_max?.l1) || 0}`)] : [];
  return [...slots, ...cards].join("");
}

function renderResourceMeters(sheet, projected) {
  const pools = projected.pools;
  const hpMaxRaw = Number(sheet.pools_base?.hp_max);
  const hpMax = Number.isFinite(hpMaxRaw) && hpMaxRaw > 0 ? hpMaxRaw : 24;
  const magic = renderMagicMeters(sheet, pools);
  const conflictHtml = projected.overdraftConflicts.length
    ? `<p class="dungeon-alert-warn" role="status"><strong>Proteção contra gasto além do saldo:</strong> ${projected.overdraftConflicts.length} tentativa(s) de gastar mais do que havia foram travadas em 0.</p>`
    : "";
  return `
    <section class="dungeon-panel">
      <div class="dungeon-section-head">
        <div>
          <span class="dungeon-eyebrow">Recursos da Expedição</span>
          <h2>${magic ? "Vida, Moedas e Magia" : "Vida e Moedas"}</h2>
        </div>
        <div class="dungeon-card-actions">
          <button type="button" class="dungeon-btn dungeon-btn-ghost" data-dungeon="hp-minus">-1 Vida</button>
          <button type="button" class="dungeon-btn dungeon-btn-ghost" data-dungeon="hp-plus">+1 Vida</button>
          <button type="button" class="dungeon-btn dungeon-btn-secondary" data-dungeon="spend-10">Comprar Poção (-10 moedas)</button>
        </div>
      </div>
      <div class="dungeon-meters-grid">
        <div class="dungeon-meter-card"><span>Vida Total</span><strong>${escapeHtml(String(pools.hp_current ?? hpMax))} / ${hpMax}</strong></div>
        <div class="dungeon-meter-card"><span>Moedas de Ouro</span><strong>${pools.currency_gp ?? 0}</strong></div>
        ${magic}
      </div>
      ${conflictHtml}
    </section>`;
}

function renderLedgerPanel(sheet) {
  const ops = (sheet.delta_ledger || []).slice(-6).reverse().map((op) => {
    const sign = op.delta >= 0 ? "+" : "";
    const label = op.target_pool === "currency_gp" ? "moedas" : op.target_pool === "hp_current" ? "de Vida" : (op.target_pool || "recurso");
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

/** Onde a ficha está: só afirma que está guardada no aparelho quando há campanha dele aberta. */
function sheetPlace(state) {
  if (state.joinMode === "p2p_player") return "Ficha guardada na mesa do Mestre";
  return state.campaignId ? "Ficha guardada neste aparelho, funciona sem internet" : "Ficha só nesta tela";
}

/** Resumo da ficha de outra pessoa da mesa: só o que o Mestre deixa ver, sem nada que grave. */
function renderForeignSheet(state, sheetId) {
  const row = buildPartyView(state).find((m) => m.id === sheetId);
  const ac = Number(state.campaignDoc.sheetsById[sheetId].attributes_lww?.armor_class);
  return `
    <section class="dungeon-panel" aria-label="Resumo da ficha">
      <span class="dungeon-eyebrow">Ficha de outra pessoa da mesa</span>
      <h1>${escapeHtml(row?.name || "Sem nome")}</h1>
      <p>${Number.isFinite(ac) ? `CA ${ac} · ` : ""}${escapeHtml(row?.hp || "")}</p>
      <p class="dungeon-muted">Você vê só o resumo. Quem muda esta ficha é o dono dela ou o Mestre.</p>
    </section>`;
}

/**
 * Renderiza a Tela 3 (Grimório da Ficha) com saldo protegido, mochila unificada e Assistente de Nível.
 *
 * @param {object} state Estado atual da sessão AI Social Dungeon.
 * @returns {string} HTML interno para a moldura `.dungeon-sanctum`.
 */
export function renderSheetScreen(state) {
  const page = sheetPageOf(state);
  if (page.kind === "opening") return renderStateCard({ kind: "loading", text: "Abrindo a ficha…" });
  const top = `${renderSheetSwitcher(state, page.sheetId)}${renderNewSheetSlot(state)}`;
  return page.kind === "foreign" ? `${top}${renderForeignSheet(state, page.sheetId)}${renderSheetNotice(state)}` : renderFullSheet(state, top);
}

function renderFullSheet(state, top) {
  const projected = projectCharacterPools(state.sheet.pools_base, state.sheet.delta_ledger);
  const noticeHtml = renderSheetNotice(state);
  const actions = state.sheet?.sheet_meta?.clickable_actions || [];
  const sys = resolveSheetSystem(state.sheet);
  const panels = {
    play: `${renderDerivedStrip(state.sheet, projected.pools?.hp_current ?? null)}${renderPlayTab(actions, sys?.derived.skills, hasAbilityButtons(sys), state.sheet?.system?.id)}`,
    abilities: renderAbilitiesPanel(state),
    items: renderInventoryPanel(state),
    about: `${renderSheetEditPanel(state.sheet, { issues: state.sheetEditIssues, draft: state.sheetEditDraft, link: state.voxcharLink, over: state.voxcharOver })}${renderLedgerPanel(state.sheet)}${renderPublicNotesSection(state)}`,
  };
  return `
    ${top}
    ${renderLevelUpWizard(state)}
    <section class="dungeon-sheet-roll-controls" aria-label="Modo e resultado das rolagens">${renderRollModes(state)}</section>
    <div class="dungeon-sheet-layout">
      <div class="dungeon-sheet-aside">${renderSheetHero(state.sheet, sheetPlace(state))}${renderResourceMeters(state.sheet, projected)}</div>
      <div class="dungeon-sheet-main">${renderSheetTabs(panels)}</div>
    </div>
    ${noticeHtml}`;
}
