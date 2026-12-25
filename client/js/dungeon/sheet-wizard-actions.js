/**
 * @file Ações do assistente de criar ficha: leem o formulário do passo para o rascunho em memória (o que foi digitado
 * nunca se perde), navegam, pedem confirmação de descarte e gravam só no resumo. A entrada lê o sistema escolhido
 * (5e ou Tormenta20; outro valor vira 5e). Carregado sob demanda (`import()`).
 *
 * @module dungeon/sheet-wizard-actions
 */
import { checkVoxchar, VOXCHAR_MAX_BYTES } from "./voxchar-check.js";
import { buildImportedSheet, exportVoxchar } from "./voxchar.js";
import { dispatchCampaignOp } from "./dungeon-sync-bridge.js";
import { getDefaultVttStore } from "./vtt-store.js";
import { createDraft, createWizard, finishGuided, finishQuick, pickWizardSystem, stepKey, validateStep, wizardSteps } from "./sheet-wizard.js";
import { renderWizard } from "./sheet-wizard-view.js";

const val = (values, name) => String(values[name] ?? "");
const checked = (values, name) => [].concat(values[name] ?? []);
const ABILITIES = ["str", "dex", "con", "int", "wis", "cha"];

/** Copia os campos da defesa que o passo mostra (cada sistema tem os seus: Deslocamento e Dado de Vida, ou PV e PM). */
function readDefense(f, d) {
  d.armor_class = val(f, "armorClass");
  if (Object.hasOwn(f, "speedFt")) d.speed_ft = val(f, "speedFt");
  if (Object.hasOwn(f, "hitDie")) d.hitDie = val(f, "hitDie");
  for (const key of Object.keys(d.pools || {})) if (Object.hasOwn(f, key)) d.pools[key] = val(f, key);
}

const READERS = {
  who: (f, d) => { d.name = val(f, "sheetName"); d.class_name = val(f, "className"); d.ancestry = val(f, "ancestry"); },
  abilities: (f, d) => { for (const id of ABILITIES) d.abilities[id] = val(f, id); },
  skills: (f, d) => { d.proficientSkills = checked(f, "skill"); d.expertSkills = checked(f, "expertSkill").filter((id) => d.proficientSkills.includes(id)); },
  saves: (f, d) => { d.proficientSaves = checked(f, "saveProf"); },
  defense: readDefense,
};

/** Copia os campos do passo atual (foto do formulário) para o rascunho: o que foi digitado fica, mesmo com erro. */
function collect(values, wz) {
  if (wz.mode === "quick") { wz.draft.name = val(values, "sheetName"); return; }
  READERS[stepKey(wz.draft.systemId, wz.step)]?.(values, wz.draft);
}

/** Se o rascunho tem algo além dos valores com que nasce. */
const touched = (draft) => JSON.stringify(draft) !== JSON.stringify(createDraft(draft.systemId));

/**
 * Registra a ficha em criação no aviso de versão nova (`boot-sw.js`): ela mora na memória e volta com a página, mas se
 * perde se o app recarregar. A página é a de quem abriu o assistente.
 */
function announceDraft(state) {
  const href = globalThis.location?.hash || "";
  globalThis.voxUpdate?.keepsDraft?.("ficha", (here) => {
    if (href === here || !state.sheetWizard || !touched(state.sheetWizard.draft)) return null;
    return { what: "a ficha que estava criando", href };
  });
}

/**
 * Abre o assistente (sem escolher modo ainda); a tela é montada pelo módulo de visão carregado sob demanda.
 * @param {object} state Estado da sessão.
 * @returns {Promise<void>} Conclui com `state.sheetWizard` e o renderizador prontos.
 */
export async function openWizard(state) {
  state.sheetWizard = createWizard();
  state.sheetWizardView = renderWizard;
  announceDraft(state);
}

/**
 * Escolhe a entrada (Rápido, Guiado ou Importar) e o sistema da ficha; trocar de sistema começa um rascunho novo.
 * @param {object} state Estado da sessão.
 * @param {{dataset: {mode?: string}}} el Botão do cartão.
 * @param {Object<string, string|string[]>} [values] Foto do formulário da entrada (`sheetSystem`; ausente ou não oferecido vira 5e).
 * @param {{store?: object}} [opts] Opções (`store`, de onde "Do aparelho" lista as fichas guardadas).
 * @returns {Promise<void>} Conclui após trocar o modo.
 */
export async function chooseMode(state, el, values = {}, opts = {}) {
  const wz = state.sheetWizard;
  if (!wz) return;
  wz.mode = el.dataset.mode || "";
  wz.issues = [];
  const systemId = pickWizardSystem(values.sheetSystem);
  if (wz.draft.systemId !== systemId) wz.draft = createDraft(systemId);
  if (wz.mode !== "device") return;
  wz.sheetsHere = Object.keys(state.campaignDoc?.sheetsById || {}).length;
  wz.deviceSheets = await deviceSheets(state, opts.store || getDefaultVttStore());
}

/** Ficha guardada com nome e sistema que o arquivo `.voxchar` aceita: as demais não dão para trazer. */
const canBring = (sheet) => Boolean(sheet?.character_id && sheet.attributes_lww?.name && exportVoxchar(sheet));

/**
 * Fichas guardadas neste aparelho, nas outras campanhas da conta (a mesa aberta fica de fora): nome e onde estão.
 * Campanha que não abre é pulada; a lista nunca falha por causa de uma delas.
 * @param {object} state Estado da sessão.
 * @param {object} store Armazém das campanhas do aparelho.
 * @returns {Promise<Array<{campaignId: string, sheetId: string, name: string, campaignName: string}>>} Fichas a oferecer.
 */
export async function deviceSheets(state, store) {
  const out = [];
  for (const meta of await store.listCampaigns().catch(() => [])) {
    if (!meta?.id || meta.id === state.campaignId) continue;
    const doc = await store.loadCampaign(meta.id).catch(() => null);
    for (const sheet of Object.values(doc?.sheetsById || {}).filter(canBring)) {
      out.push({ campaignId: meta.id, sheetId: sheet.character_id, name: String(sheet.attributes_lww.name), campaignName: String(doc.name || "") });
    }
  }
  return out;
}

function close(state) {
  state.sheetWizard = null;
  state.sheetWizardView = null;
}

async function finish(state, wz, opts) {
  const out = wz.mode === "quick" ? await finishQuick(state, wz.draft.name, { ...opts, systemId: wz.draft.systemId }) : await finishGuided(state, wz.draft, opts);
  if (out.ok) { close(state); return; }
  wz.issues = out.issues;
  if (out.step) wz.step = Math.min(out.step, wizardSteps(wz.draft.systemId).length);
}

/**
 * Avança, volta ou grava, conforme `data-dir` do botão. Avançar com aviso não muda de passo.
 * @param {object} state Estado da sessão.
 * @param {{dataset: {dir?: string}}} el Botão de navegação.
 * @param {Object<string, string|string[]>} values Foto do formulário do passo (`snapshotWizardForm`).
 * @param {{store?: object}} [opts] Opções (`store`).
 * @returns {Promise<void>} Conclui após navegar ou gravar.
 */
export async function stepWizard(state, el, values, opts = {}) {
  const wz = state.sheetWizard;
  if (!wz) return;
  collect(values, wz);
  const dir = el.dataset.dir;
  if (dir === "finish") return finish(state, wz, opts);
  if (dir === "back") { wz.step = Math.max(1, wz.step - 1); wz.issues = []; return; }
  wz.issues = validateStep(wz.step, wz.draft);
  if (!wz.issues.length) wz.step += 1;
}

/**
 * Lê o formulário do item e o acrescenta ao rascunho; o item só é gravado no resumo.
 * @param {object} state Estado da sessão.
 * @param {unknown} _el Botão (não usado).
 * @param {Object<string, string|string[]>} values Foto do formulário do passo.
 * @returns {Promise<void>} Conclui após acrescentar ou mostrar o aviso.
 */
export async function addItem(state, _el, values) {
  const wz = state.sheetWizard;
  if (!wz) return;
  const item = { label: val(values, "itemLabel"), qty: val(values, "itemQty"), weightLb: val(values, "itemWeight"), armorKind: val(values, "itemArmorKind"), armorAc: val(values, "itemArmorAc") };
  const trial = { ...wz.draft, items: [...wz.draft.items, item] };
  wz.issues = validateStep(wz.step, trial);
  if (!wz.issues.length) wz.draft.items.push(item);
}

/**
 * Tira um item do rascunho.
 * @param {object} state Estado da sessão.
 * @param {{dataset: {index?: string}}} el Botão Remover.
 * @returns {Promise<void>} Conclui após remover.
 */
export async function removeItem(state, el) {
  state.sheetWizard?.draft.items.splice(Number(el.dataset.index), 1);
}

/**
 * Cancelar e Esc pedem confirmação; descartar apaga o rascunho (nada foi gravado).
 * @param {object} state Estado da sessão.
 * @param {unknown} _el Botão (não usado).
 * @param {Object<string, string|string[]>} values Foto do formulário do passo.
 * @param {{confirm?: boolean, discard?: boolean}} [how] `confirm: false` mantém; `discard: true` descarta.
 * @returns {Promise<void>} Conclui após marcar a confirmação ou descartar.
 */
export async function cancelWizard(state, _el, values, how = {}) {
  const wz = state.sheetWizard;
  if (!wz) return;
  if (how.discard) return close(state);
  if (how.confirm === false) { wz.confirmCancel = false; return; }
  collect(values, wz);
  wz.confirmCancel = true;
}

/**
 * Importa um `.voxchar` pelo assistente: mesmas defesas do painel Editar; inválido mostra os motivos e não grava.
 * @param {object} state Estado da sessão.
 * @param {{size: number, bytes?: Uint8Array, arrayBuffer?: Function}} file Arquivo escolhido.
 * @param {{store?: object}} [opts] Opções (`store`).
 * @returns {Promise<void>} Conclui com a ficha criada (assistente fechado) ou os motivos no assistente.
 */
export async function importInWizard(state, file, opts = {}) {
  const wz = state.sheetWizard;
  if (!wz) return;
  const fail = (messages) => { wz.issues = messages.map((message) => ({ field: "voxchar", message })); };
  if (file.size > VOXCHAR_MAX_BYTES) return fail([`Arquivo grande demais (${file.size} bytes; o limite é ${VOXCHAR_MAX_BYTES}).`]);
  const bytes = file.bytes instanceof Uint8Array ? file.bytes : new Uint8Array(await file.arrayBuffer());
  return createFromBytes(state, bytes, opts, "do arquivo .voxchar");
}

/**
 * Cria a ficha nova a partir dos bytes de um `.voxchar`, com as defesas do import; o dono é quem cria (este aparelho).
 * Inválido mostra os motivos no assistente e não grava.
 */
async function createFromBytes(state, bytes, opts, origin) {
  const wz = state.sheetWizard;
  const out = checkVoxchar(bytes);
  if (!out.ok) { wz.issues = out.issues.map((message) => ({ field: "voxchar", message })); return; }
  const sheet = buildImportedSheet(state, out.doc, out.pack);
  await dispatchCampaignOp(state, "SHEET_UPSERT", { sheet, setActive: true }, { store: opts.store });
  state.campaignNotice = `Ficha "${sheet.attributes_lww.name}" criada ${origin}.`;
  close(state);
}

/**
 * Traz para esta mesa uma cópia da ficha escolhida em "Do aparelho" (`data-index` da lista): passa pelo mesmo filtro do
 * `.voxchar` (só o que a ficha leva de uma mesa para outra) e nasce com quem a traz como dono. A original fica onde está.
 * @param {object} state Estado da sessão.
 * @param {{dataset: {index?: string}}} el Botão da ficha.
 * @param {{store?: object}} [opts] Opções (`store`).
 * @returns {Promise<void>} Conclui com a ficha criada (assistente fechado) ou o aviso no assistente.
 */
export async function bringDeviceSheet(state, el, opts = {}) {
  const wz = state.sheetWizard;
  const pick = wz?.deviceSheets?.[Number(el.dataset.index)];
  if (!pick) return;
  const store = opts.store || getDefaultVttStore();
  const doc = await store.loadCampaign(pick.campaignId).catch(() => null);
  const file = exportVoxchar(doc?.sheetsById?.[pick.sheetId]);
  if (!file) { wz.issues = [{ field: "voxchar", message: "Essa ficha não está mais neste aparelho." }]; return; }
  return createFromBytes(state, file.bytes, opts, "a partir da ficha deste aparelho");
}

const WIZARD_OPS = {
  "wizard-open": (state) => openWizard(state),
  "wizard-mode": (state, el, values, opts) => chooseMode(state, el, values, opts),
  "wizard-device-pick": (state, el, _values, opts) => bringDeviceSheet(state, el, opts),
  "wizard-step": (state, el, values, opts) => stepWizard(state, el, values, opts),
  "wizard-add-item": (state, el, values) => addItem(state, el, values),
  "wizard-remove-item": (state, el) => removeItem(state, el),
  "wizard-cancel": (state, el, values) => cancelWizard(state, el, values, {}),
  "wizard-keep": (state, el, values) => cancelWizard(state, el, values, { confirm: false }),
  "wizard-discard": (state, el, values) => cancelWizard(state, el, values, { discard: true }),
};

/**
 * Despacha uma ação `wizard-*` do assistente pelo nome do botão; nome desconhecido não faz nada.
 * @param {string} name Valor de `data-dungeon` do botão.
 * @param {object} state Estado da sessão.
 * @param {HTMLElement|null} el Botão clicado.
 * @param {Object<string, string|string[]>} values Foto do formulário (`snapshotWizardForm`).
 * @param {{store?: object}} [opts] Opções (`store`).
 * @returns {Promise<void>|undefined} Conclui quando a ação termina.
 */
export function runWizardOp(name, state, el, values, opts) {
  return WIZARD_OPS[name]?.(state, el, values, opts);
}
