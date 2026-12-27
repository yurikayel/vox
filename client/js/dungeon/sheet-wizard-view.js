/**
 * @file Tela do assistente de criar ficha (docs/specs/assistente-ficha-v0.md §6): escolha do sistema (5e ou Tormenta20),
 * quatro entradas (Rápido, Guiado, Importar e Do aparelho), os passos do Guiado de cada sistema, avisos em `role="alert"` com o foco no primeiro campo com erro e
 * confirmação de descarte. Todo texto é escapado.
 * Carregado sob demanda (`import()`), fora do precache.
 *
 * @module dungeon/sheet-wizard-view
 */
import { escapeHtml } from "../shared/html.js";
import { describedByAttr, fieldErrorAttrs, issueId } from "./field-issues.js";
import { getSystemPack } from "./system-pack.js";
import { deriveSheet } from "./system-derive.js";
import { HIT_DIE_SIDES } from "./system-rest.js";
import { draftAbilityScores, stepKey, WIZARD_BONUS_RANGE, wizardSteps, wizardSystem, wizardSystemIds, WIZARD_TEXT_MAX } from "./sheet-wizard.js";
import { poolKeys } from "./voxchar-pools.js";

const esc = (v) => escapeHtml(String(v ?? ""));
const btn = (action, label, extra = "") => `<button type="button" class="dungeon-btn dungeon-btn-secondary" data-dungeon="${action}"${extra}>${label}</button>`;

/** Marca o alvo do foco depois de redesenhar: o primeiro campo com erro ou, sem erro, o título do passo. */
function focusAttr(wz, field) {
  return wz.issues[0]?.field === field ? " data-wizard-focus" : "";
}

const ISSUE_PREFIX = "wizard-issue";

function alertHtml(issues) {
  if (!issues.length) return `<div role="alert" class="dungeon-alert-warn" hidden></div>`;
  const items = issues.map((i, n) => `<li id="${issueId(ISSUE_PREFIX, n)}">${esc(i.message)}</li>`).join("");
  return `<div role="alert" class="dungeon-alert-warn"><strong>Corrija para continuar:</strong><ul>${items}</ul></div>`;
}

function textField(wz, name, label, value, max = WIZARD_TEXT_MAX) {
  return `<label class="dungeon-field-mini dungeon-field-wide"><span>${label}</span><input class="dungeon-input" name="${name}" type="text" value="${esc(value)}"${focusAttr(wz, name)}${fieldErrorAttrs(wz.issues, name, ISSUE_PREFIX)} /><small>até ${max} caracteres</small></label>`;
}

function numberField(wz, name, label, value, { min, max }) {
  return `<label class="dungeon-field-mini"><span>${label}</span><input class="dungeon-input" name="${name}" type="number" min="${min}" max="${max}" value="${esc(value)}"${focusAttr(wz, name)}${fieldErrorAttrs(wz.issues, name, ISSUE_PREFIX)} /></label>`;
}

const signed = (n) => (Number(n) > 0 ? `+${n}` : String(n));
const BONUS_HINT_ID = "wizard-abilities-hint";

/** Campo do valor do livro (Tormenta20): `aria-describedby` aponta para a dica e, com erro, também para o aviso. */
function bonusField(wz, a, value) {
  const { min, max } = WIZARD_BONUS_RANGE;
  const issues = wz.issues.map((i, n) => (i.field === a.id ? issueId(ISSUE_PREFIX, n) : "")).filter(Boolean);
  const invalid = issues.length ? ' aria-invalid="true"' : "";
  return `<label class="dungeon-field-mini"><span>${esc(a.label || a.id)}</span><input class="dungeon-input" name="${esc(a.id)}" type="number" min="${min}" max="${max}" step="1" value="${esc(value)}"${focusAttr(wz, a.id)}${invalid} aria-describedby="${[BONUS_HINT_ID, ...issues].join(" ")}" /></label>`;
}

/** Atributos: o valor de 1 a 30 (5e) ou o valor do livro, com a dica de que 0 é a média (Tormenta20). */
function abilitiesBody(wz, pack) {
  const d = wz.draft;
  if (!wizardSystem(d.systemId).abilityBonus) return pack.abilities.map((a) => numberField(wz, a.id, esc(a.label || a.id), d.abilities[a.id], { min: 1, max: 30 })).join("");
  const hint = `<p class="dungeon-muted" id="${BONUS_HINT_ID}">Escreva o valor do livro, de ${WIZARD_BONUS_RANGE.min} a +${WIZARD_BONUS_RANGE.max}: 0 é a média, 2 é bom, -1 é fraco.</p>`;
  return `${hint}${pack.abilities.map((a) => bonusField(wz, a, d.abilities[a.id])).join("")}`;
}

function checkGroup(wz, name, legend, options, chosen) {
  const invalid = fieldErrorAttrs(wz.issues, name, ISSUE_PREFIX);
  const boxes = options.map((o) => `<label><input type="checkbox" name="${name}" value="${esc(o.id)}"${chosen.includes(o.id) ? " checked" : ""}${invalid} /> ${esc(o.label)}</label>`).join(" ");
  return `<fieldset class="dungeon-fieldset"${focusAttr(wz, name)}${describedByAttr(wz.issues, name, ISSUE_PREFIX)} tabindex="-1"><legend>${legend}</legend>${boxes}</fieldset>`;
}

function skillsBody(wz, pack) {
  const d = wz.draft;
  const trained = checkGroup(wz, "skill", "Perícias treinadas", pack.skills, d.proficientSkills);
  if (!wizardSystem(d.systemId).expertise) return trained;
  return `${trained}${checkGroup(wz, "expertSkill", "Especialização (só em perícia treinada)", pack.skills.filter((s) => d.proficientSkills.includes(s.id)), d.expertSkills)}`;
}

/** Defesa e o que mais o sistema pede: Deslocamento e Dado de Vida (5e) ou os máximos de PV e PM (Tormenta20). */
function defenseBody(wz, pack) {
  const d = wz.draft;
  const speed = pack.formulas.speed ? numberField(wz, "speedFt", `${esc(pack.labels.speed)} (pés)`, d.speed_ft, { min: 0, max: pack.formulas.speed.maxFt }) : "";
  const pools = wizardSystem(d.systemId).pools ? poolKeys(pack).map(({ key, label }) => numberField(wz, key, esc(label), d.pools[key], { min: key === "hp_max" ? 1 : 0, max: 9999 })).join("") : "";
  return `${numberField(wz, "armorClass", esc(pack.labels.armorClass), d.armor_class, { min: 1, max: 40 })}${speed}${pack.formulas.hitDice ? hitDieField(wz, d) : ""}${pools}`;
}

function stepBody(wz, pack) {
  const d = wz.draft;
  const bodies = {
    who: () => `${textField(wz, "sheetName", "Nome", d.name)}${textField(wz, "className", "Classe / Título", d.class_name)}${textField(wz, "ancestry", wizardSystem(d.systemId).ancestry, d.ancestry)}`,
    abilities: () => abilitiesBody(wz, pack),
    skills: () => skillsBody(wz, pack),
    saves: () => checkGroup(wz, "saveProf", "Salvaguardas treinadas", pack.abilities.map((a) => ({ id: a.id, label: a.label || a.id })), d.proficientSaves),
    defense: () => defenseBody(wz, pack),
    items: () => itemsBody(wz, pack),
    summary: () => summaryBody(wz, pack),
  };
  return bodies[stepKey(d.systemId, wz.step)]?.() ?? "";
}

function hitDieField(wz, d) {
  const opts = HIT_DIE_SIDES.map((s) => `<option value="${s}"${String(d.hitDie) === String(s) ? " selected" : ""}>d${s}</option>`).join("");
  return `<label class="dungeon-field-mini"><span>Dado de Vida</span><select class="dungeon-input" name="hitDie"${focusAttr(wz, "hitDie")}${fieldErrorAttrs(wz.issues, "hitDie", ISSUE_PREFIX)}>${opts}</select></label>`;
}

/** Campos de armadura do item, só em sistema com tipos de armadura no pacote (o Tormenta20 não tem). */
function armorFields(pack) {
  const kinds = Object.entries(pack.formulas.armor?.kinds || {}).map(([id, k]) => `<option value="${esc(id)}">${esc(k.label)}</option>`).join("");
  if (!kinds) return "";
  return `<label>Armadura <select class="dungeon-input" name="itemArmorKind"><option value="">Sem armadura</option>${kinds}</select></label>
      <label>${esc(pack.labels.armorClass)} da armadura <input class="dungeon-input" name="itemArmorAc" type="number" min="0" max="30" /></label>`;
}

function itemsBody(wz, pack) {
  const list = wz.draft.items.map((it, i) => `<li>${esc(it.label)} ×${esc(it.qty)} · ${esc(it.weightLb)} lb ${btn("wizard-remove-item", "Remover", ` data-index="${i}" aria-label="Remover ${esc(it.label)}"`)}</li>`).join("");
  return `<ul>${list}</ul>
    <fieldset class="dungeon-fieldset"${focusAttr(wz, "item")} tabindex="-1"><legend>Novo item (opcional)</legend>
      <label>Nome <input class="dungeon-input" name="itemLabel" maxlength="80" /></label>
      <label>Quantidade <input class="dungeon-input" name="itemQty" type="number" min="1" value="1" /></label>
      <label>Peso (lb) <input class="dungeon-input" name="itemWeight" type="number" min="0" step="0.5" value="0.5" /></label>
      ${armorFields(pack)}
      ${btn("wizard-add-item", "Adicionar item")}
    </fieldset>`;
}

/** Linha de defesa do resumo: Defesa/CA, e Deslocamento, Dado de Vida e PV/PM conforme o sistema. */
function summaryDefense(d, pack) {
  const parts = [`${esc(pack.labels.armorClass)} ${esc(d.armor_class)}`];
  if (pack.formulas.speed) parts.push(`${esc(pack.labels.speed)} ${esc(d.speed_ft)} pés`);
  if (pack.formulas.hitDice) parts.push(`Dado de Vida d${esc(d.hitDie)}`);
  if (wizardSystem(d.systemId).pools) for (const { key } of poolKeys(pack)) parts.push(`${esc(key === "hp_max" ? "Vida" : pack.resources.find((r) => `${r.id}_max` === key)?.label)} ${esc(d.pools[key])}`);
  return [...parts, `${d.items.length} item(ns)`].join(" · ");
}

/** Atributos do resumo: valor e modificador (5e) ou só o valor do livro com sinal (Tormenta20). */
function summaryAbilities(d, pack, view) {
  const mod = (id) => view.abilities.find((x) => x.id === id)?.modifier ?? "";
  const bonus = wizardSystem(d.systemId).abilityBonus;
  return pack.abilities.map((a) => `<li>${esc(a.label || a.id)} ${bonus ? esc(signed(mod(a.id))) : `${esc(d.abilities[a.id])} (mod. ${esc(mod(a.id))})`}</li>`).join("");
}

function summaryBody(wz, pack) {
  const d = wz.draft;
  const view = deriveSheet(pack, { level: 1, abilities: draftAbilityScores(d, pack), proficientSkills: d.proficientSkills, expertSkills: d.expertSkills, proficientSaves: d.proficientSaves }, {});
  const mods = summaryAbilities(d, pack, view);
  const extras = wizardSystem(d.systemId).derivedExtras ? `Bônus de proficiência +${esc(view.proficiency)} · Iniciativa ${esc(view.initiative)} · Percepção passiva ${esc(view.passivePerception)}` : `Iniciativa ${esc(view.initiative)}`;
  return `<p><strong>${esc(d.name)}</strong> · ${esc(d.class_name)} ${esc(d.ancestry)} · nível 1</p>
    <p>${summaryDefense(d, pack)}</p><ul>${mods}</ul>
    <p>${extras}</p>
    <p class="dungeon-muted">Nada foi salvo ainda. "Criar ficha" grava tudo de uma vez.</p>`;
}

function navHtml(wz) {
  const last = wz.step === wizardSteps(wz.draft.systemId).length;
  const back = wz.step > 1 ? btn("wizard-step", "Voltar", ' data-dir="back"') : "";
  const next = btn("wizard-step", last ? "Criar ficha" : "Avançar", ` data-dir="${last ? "finish" : "next"}"`);
  return `<div class="dungeon-input-row">${back}${next}${btn("wizard-cancel", "Cancelar")}</div>`;
}

function guidedHtml(wz) {
  const sys = wizardSystem(wz.draft.systemId);
  const pack = getSystemPack(wz.draft.systemId) || getSystemPack(wizardSystemIds()[0]);
  const steps = wizardSteps(wz.draft.systemId);
  const title = `Passo ${wz.step} de ${steps.length}: ${steps[wz.step - 1]}`;
  const focus = wz.issues.length ? "" : " data-wizard-focus";
  return `<h3 tabindex="-1"${focus}>${title}</h3><p class="dungeon-muted">Ficha de ${esc(sys.label)}</p>${alertHtml(wz.issues)}<div data-wizard-form>${stepBody(wz, pack)}</div>${navHtml(wz)}`;
}

function quickHtml(wz) {
  return `<h3 tabindex="-1"${wz.issues.length ? "" : " data-wizard-focus"}>Rápido: só o nome</h3><p class="dungeon-muted">Ficha de ${esc(wizardSystem(wz.draft.systemId).label)}</p>${alertHtml(wz.issues)}
    <div data-wizard-form>${textField(wz, "sheetName", "Nome", wz.draft.name)}</div>
    <div class="dungeon-input-row">${btn("wizard-step", "Criar ficha", ' data-dir="finish"')}${btn("wizard-cancel", "Cancelar")}</div>`;
}

function importHtml(wz) {
  return `<h3 tabindex="-1"${wz.issues.length ? "" : " data-wizard-focus"}>Importar ficha</h3>${alertHtml(wz.issues)}
    <label for="dungeon-wizard-import" class="dungeon-btn dungeon-btn-ghost dungeon-file-trigger">Escolher arquivo .voxchar</label>
    <input id="dungeon-wizard-import" class="sr-only" type="file" accept=".voxchar,application/json" data-dungeon="wizard-import" />
    ${btn("wizard-cancel", "Cancelar")}`;
}

/** Uma ficha guardada no aparelho, com a campanha onde está, e o botão de trazer a cópia. */
function deviceItem(item, index) {
  const where = item.campaignName ? ` <span class="dungeon-muted">(${esc(item.campaignName)})</span>` : "";
  return `<li>${esc(item.name)}${where} ${btn("wizard-device-pick", `Trazer ${esc(item.name)}`, ` data-index="${index}"`)}</li>`;
}

function deviceHtml(wz) {
  const list = wz.deviceSheets || [];
  const body = list.length
    ? `<p class="dungeon-muted">Vem uma cópia: a ficha original fica onde está.</p><ul class="dungeon-clean-list">${list.map(deviceItem).join("")}</ul>`
    : `<p class="dungeon-muted">${wz.sheetsHere ? "Nenhuma ficha em outra campanha deste aparelho. As desta já estão no Grimório." : "Nenhuma ficha guardada neste aparelho."} Crie uma nova em Rápido ou Guiado.</p>`;
  return `<h3 tabindex="-1"${wz.issues.length ? "" : " data-wizard-focus"}>Trazer ficha deste aparelho</h3>${alertHtml(wz.issues)}${body}${btn("wizard-cancel", "Cancelar")}`;
}

/** Seletor do sistema da ficha nova: só os oferecidos (5e e Tormenta20), com os avisos de não afiliação dos pacotes. */
function systemSelect(wz) {
  const ids = wizardSystemIds();
  const opts = ids.map((id) => `<option value="${esc(id)}"${id === wz.draft.systemId ? " selected" : ""}>${esc(wizardSystem(id).label)}</option>`).join("");
  const notices = ids.map((id) => getSystemPack(id).license?.notice).filter(Boolean).map(esc).join(" ");
  const note = notices ? `<p class="dungeon-muted" role="note" id="wizard-system-notices">${notices}</p>` : "";
  return `<div data-wizard-form><label class="dungeon-field-mini dungeon-field-wide"><span>Sistema</span><select class="dungeon-input" name="sheetSystem"${note ? ' aria-describedby="wizard-system-notices"' : ""}>${opts}</select></label>${note}</div>`;
}

function modesHtml(wz) {
  const card = (mode, title, text) => `<button type="button" class="dungeon-btn dungeon-btn-ghost" data-dungeon="wizard-mode" data-mode="${mode}"><strong>${title}</strong><br />${text}</button>`;
  return `<h3 tabindex="-1" data-wizard-focus>Nova ficha</h3>${alertHtml(wz.issues)}${systemSelect(wz)}<div class="dungeon-input-row">
    ${card("quick", "Rápido", "só o nome; o resto vem dos padrões")}${card("guided", "Guiado", "passo a passo")}${card("import", "Importar", "de um arquivo .voxchar")}${card("device", "Do aparelho", "uma ficha que você já tem aqui")}</div>${btn("wizard-cancel", "Cancelar")}`;
}

function discardHtml() {
  return `<div role="alertdialog" aria-label="Descartar o rascunho?" class="dungeon-alert-warn"><p><strong>Descartar o rascunho?</strong> O que foi digitado será perdido; nada foi salvo.</p>
    ${btn("wizard-discard", "Descartar")}${btn("wizard-keep", "Continuar editando", " data-wizard-focus")}</div>`;
}

/**
 * HTML do assistente conforme o modo e o passo. Texto sempre escapado; o painel inteiro sai se não há assistente aberto.
 * @param {{mode: string, step: number, draft: object, issues: Array, confirmCancel: boolean}|null} wz Estado (`state.sheetWizard`).
 * @returns {string} HTML do painel.
 */
export function renderWizard(wz) {
  if (!wz) return "";
  const body = wz.confirmCancel ? discardHtml() : { quick: quickHtml, guided: guidedHtml, import: importHtml, device: deviceHtml }[wz.mode]?.(wz) ?? modesHtml(wz);
  return `<section class="dungeon-panel" data-dungeon-wizard aria-label="Assistente de criar ficha">${body}</section>`;
}
