/**
 * @file Contratos e validadores puros da Mesa Soberana (E1): campanhas, fichas com ações clicáveis,
 * entradas de crônica, rolagens de dados, notas (públicas + segredo GM) e operações `VttOp`.
 * @module dungeon/vtt-schema
 */
import { createCharacterSheetDoc } from "../rpg-sheet-and-lore.js";
import { createDefaultScene, createSceneDoc } from "./vtt-scene-schema.js";
import { createInitiativeState } from "./vtt-tactics-schema.js";
import { createDefaultCalendar } from "./vtt-calendar.js";
import { normalizeFairplayState } from "./vtt-fairplay-log.js";
import { normalizeSafetyState } from "./vtt-safety-reducer.js";
import { normalizeFavorites } from "./hud-favorites.js";
import { ABILITY_ALIASES } from "./dice-engine.js";
import { getSystemPack } from "./system-pack.js";

/** Versão canônica do schema de campanha da Mesa Soberana. */
export const VTT_SCHEMA_VERSION = "1.0.0";

const VTT_ID_RE = /^[a-z0-9][a-z0-9_-]{1,63}$/i;

/** Ações clicáveis semeadas numa ficha 5e (as sementes de cada sistema moram em `seedActions` do pacote). */
export const DEFAULT_CLICKABLE_ACTIONS = getSystemPack("5e").seedActions;

/** Pacote da ficha; sem `system` ou com um id desconhecido vale a 5e, como na migração da ficha legada. */
function packOf(systemId) {
  return getSystemPack(systemId) || getSystemPack("5e");
}

/** `1d20+@atributo` com `+@prof` opcional, e nada mais (sem outro dado, sem bônus fixo, sem subtração). */
const PACK_SKILL_FORMULA = /^1d20\+@([a-z_]+)(\+@prof)?$/;

/**
 * Some a ação de perícia que o botão do pacote já faz: o nome é o de uma perícia do pacote e a fórmula é exatamente
 * `1d20+@atributo da perícia` (com `+@prof` opcional), como a semente da ficha e as importadas. Qualquer outra fórmula
 * (outro atributo, d20 puro, bônus fixo, outro dado) segue rolando pelo `roll-action`.
 * @param {object} act Ação clicável.
 * @param {object[]} skills Perícias do pacote (`ability` é a chave do atributo).
 * @returns {boolean} `true` se o botão do pacote já a cobre.
 */
export function isCoveredSeed(act, skills) {
  const skill = act?.tag === "pericia" ? skills.find((s) => s.label === act.label) : null;
  const m = skill ? PACK_SKILL_FORMULA.exec(String(act.roll || "").replace(/\s+/g, "").toLowerCase()) : null;
  return Boolean(m) && skill.ability !== undefined && ABILITY_ALIASES[m[1]] === skill.ability;
}

/** A ação é a semente inteira: `id`, `label`, `roll`, `damage` e `tag`, com os padrões que a ficha grava (dano vazio, tag "acao"). */
function isSeed(act, seed) {
  return act?.id === seed.id && act.label === seed.label && act.roll === seed.roll
    && String(act.damage || "") === String(seed.damage || "") && String(act.tag || "acao") === String(seed.tag || "acao");
}

/**
 * Semente da 5e, intacta, numa ficha cujo pacote não a semeia (a ficha foi criada antes de cada sistema ter as suas):
 * a fórmula `@atributo` dela é da regra errada. Ação editada (em qualquer campo: rótulo, fórmula, dano ou etiqueta) ou
 * cadastrada à mão nunca é semente alheia.
 * @param {object} act Ação clicável.
 * @param {string} [systemId] Id do pacote da ficha.
 * @returns {boolean} `true` se é uma semente da 5e que o pacote da ficha não tem.
 */
export function isForeignSeed(act, systemId) {
  const own = packOf(systemId).seedActions || [];
  return DEFAULT_CLICKABLE_ACTIONS.some((s) => isSeed(act, s)) && !own.some((s) => isSeed(act, s));
}

/**
 * Ações que não devem aparecer como atalho: a semente que o botão do pacote já cobre e a semente de outro sistema.
 * Só filtra a exibição; nada é apagado da ficha.
 * @param {object} act Ação clicável.
 * @param {string} [systemId] Id do pacote da ficha.
 * @returns {boolean} `true` para esconder.
 */
export function isHiddenSeed(act, systemId) {
  return isForeignSeed(act, systemId) || isCoveredSeed(act, packOf(systemId).skills || []);
}

/**
 * Verifica se um identificador da Mesa Soberana tem formato seguro (sem path traversal ou caracteres de controle).
 * @param {unknown} id Identificador candidato.
 * @returns {boolean} `true` quando válido.
 */
export function isValidVttId(id) {
  return typeof id === "string" && VTT_ID_RE.test(id);
}

/**
 * Normaliza uma string livre para um identificador seguro `a-z0-9_-`.
 * @param {string} raw Texto base.
 * @param {string} [prefix="item"] Prefixo de fallback quando o texto ficar vazio.
 * @returns {string} Identificador válido.
 */
export function sanitizeVttId(raw, prefix = "item") {
  const clean = String(raw || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  if (clean.length >= 2 && isValidVttId(clean)) return clean;
  const suffix = crypto.randomUUID().slice(0, 8);
  return `${prefix}-${suffix}`;
}

function normalizeAction(raw, idx) {
  const label = String(raw?.label || "").trim().slice(0, 60);
  const roll = String(raw?.roll || "1d20").trim().slice(0, 80);
  if (!label) return null;
  return {
    id: isValidVttId(raw?.id) ? raw.id : sanitizeVttId(label, `act${idx + 1}`),
    label,
    roll,
    damage: String(raw?.damage || "").trim().slice(0, 80),
    tag: String(raw?.tag || "").trim().slice(0, 24) || "acao",
  };
}

const LEGACY_LEVEL_HP_REASON = /^Nível (\d+)$/;

/** Op `+ganho` em `hp_current` que a subida de nível antiga gravava, de um nível que está nos marcos da ficha. */
function isLegacyLevelHpOp(op, levels) {
  const ok = op?.target_pool === "hp_current" && Number(op.delta) > 0;
  const m = ok ? LEGACY_LEVEL_HP_REASON.exec(String(op.reason || "")) : null;
  return Boolean(m) && levels.has(Number(m[1]));
}

/**
 * Migração na leitura: a subida de nível antiga subia o PV máximo e ainda gravava uma op `+ganho` em `hp_current`
 * com motivo "Nível N". A projeção parte do máximo, então o ganho entrava duas vezes. Sai só a op positiva cujo nível
 * está em `level_milestones`; o resto do livro-razão fica como está.
 * @param {object} base Ficha.
 * @param {object[]} milestones Marcos de nível da ficha.
 * @returns {object} A mesma ficha, ou uma cópia sem as ops dobradas.
 */
export function dropLegacyLevelHpOps(base, milestones) {
  const ledger = base?.delta_ledger;
  if (!Array.isArray(ledger) || !milestones.length) return base;
  const levels = new Set(milestones.map((m) => Number(m?.level)));
  const kept = ledger.filter((op) => !isLegacyLevelHpOp(op, levels));
  return kept.length === ledger.length ? base : { ...base, delta_ledger: kept };
}

/**
 * Garante o bloco opcional `sheet_meta` (ações clicáveis, perícias e notas) sobre um `VoxCRDTCharacterSheet`, e tira
 * do livro-razão o PV de nível dobrado da subida antiga (`dropLegacyLevelHpOps`).
 * @param {object} [sheet={}] Documento de ficha CRDT existente ou parcial.
 * @returns {object} Cópia da ficha com `sheet_meta` normalizado.
 */
export function ensureSheetMeta(sheet = {}) {
  const meta = sheet?.sheet_meta || {};
  const milestones = Array.isArray(meta.level_milestones) ? [...meta.level_milestones] : [];
  const base = dropLegacyLevelHpOps(sheet?.schema_version ? { ...sheet } : createCharacterSheetDoc(sheet), milestones);
  const rawActions = Array.isArray(meta.clickable_actions) ? meta.clickable_actions : packOf(base.system?.id).seedActions;
  const actions = rawActions.map(normalizeAction).filter(Boolean);
  const skills = Array.isArray(meta.skill_refs) ? meta.skill_refs.map((s) => String(s).trim()).filter(Boolean) : [];
  return {
    ...base,
    sheet_meta: {
      clickable_actions: actions,
      skill_refs: skills,
      proficiency_bonus: Number.isFinite(Number(meta.proficiency_bonus)) ? Math.trunc(Number(meta.proficiency_bonus)) : undefined,
      notes_public: String(meta.notes_public || ""),
      notes_gm: String(meta.notes_gm || ""),
      level_milestones: milestones,
      favorites: normalizeFavorites(meta.favorites),
    },
  };
}

/**
 * Cria uma entrada padronizada da crônica da mesa.
 * @param {object} [opts={}] Campos (`id`, `speaker`, `badge`, `text`, `rollNote`, `visibility`, `author`, `ts`, `checkRequestId`, `fairplayRollId`, `fairplayValue`, `fairplayFaultRoll`).
 * @returns {object} Entrada normalizada da crônica.
 */
export function createChronicleEntry(opts = {}) {
  const visibility = ["public", "gm", "blind"].includes(opts.visibility) ? opts.visibility : "public";
  return {
    id: isValidVttId(opts.id) ? opts.id : `turn-${crypto.randomUUID().slice(0, 8)}`,
    speaker: String(opts.speaker || "Aventureiro").trim().slice(0, 60),
    badge: String(opts.badge || "Ação").trim().slice(0, 32),
    text: String(opts.text || "").trim().slice(0, 2000),
    rollNote: String(opts.rollNote || "").trim().slice(0, 140),
    visibility,
    author: String(opts.author || ""),
    ts: Number.isFinite(Number(opts.ts)) ? Number(opts.ts) : Date.now(),
    ...optionalId("checkRequestId", opts.checkRequestId),
    ...fairplayLink(opts),
  };
}

/** Campo de vínculo opcional: só entra se o valor for um id válido (o resto é descartado). */
function optionalId(key, value) {
  return VTT_ID_RE.test(String(value ?? "")) ? { [key]: String(value) } : {};
}

/** Vínculo com a rolagem Fairplay (só o id e o valor anunciado, ou a marca booleana de falta que o reducer só dá ao Mestre; nunca um "verificado" de outro par). */
function fairplayLink(opts) {
  const faultRoll = String(opts.fairplayFaultRoll || "");
  if (VTT_ID_RE.test(faultRoll)) return { fairplayRollId: faultRoll, fairplayFault: true, speaker: "Mesa", badge: "Falta", text: "", rollNote: "" };
  const rollId = String(opts.fairplayRollId || "");
  if (!VTT_ID_RE.test(rollId)) return {};
  const value = Number(opts.fairplayValue);
  return Number.isFinite(value) ? { fairplayRollId: rollId, fairplayValue: value } : { fairplayRollId: rollId };
}

function finiteOr(val, fallback) {
  return Number.isFinite(Number(val)) ? Number(val) : fallback;
}

function nonNegInt(val) {
  return Math.max(0, Math.trunc(Number(val) || 0));
}

/**
 * Normaliza os dados de uma rolagem: `value` e `sides` viram números finitos (um texto vindo de sync ou de backup
 * nunca chega à interface como marcação).
 * @param {unknown} dice Lista de dados de uma rolagem.
 * @returns {object[]} Dados com `value` e `sides` numéricos; entradas que não são objeto são descartadas.
 */
export function normalizeRollDice(dice) {
  if (!Array.isArray(dice)) return [];
  return dice
    .filter((d) => d && typeof d === "object")
    .map((d) => ({ ...d, value: finiteOr(d.value, 0), sides: finiteOr(d.sides, 0) }));
}

function hasOnlyNumericDice(roll) {
  if (!roll || typeof roll !== "object" || !Array.isArray(roll.rolls)) return false;
  return roll.rolls.every((d) => d && typeof d === "object" && typeof d.value === "number" && Number.isFinite(d.value));
}

/**
 * Converte o resultado de `rollDiceFormula` num registro estruturado `DiceRollEntry`.
 * @param {object} [opts={}] Campos (`id`, `author`, `speaker`, `rollResult`, `ts`).
 * @returns {object} Registro estruturado de rolagem.
 */
export function createDiceRollEntry(opts = {}) {
  const r = opts.rollResult || {};
  return {
    id: isValidVttId(opts.id) ? opts.id : `roll-${crypto.randomUUID().slice(0, 8)}`,
    author: String(opts.author || ""),
    speaker: String(opts.speaker || "Aventureiro").trim().slice(0, 60),
    formula: String(r.formula || "1d20"),
    resolvedFormula: String(r.resolvedFormula || r.formula || "1d20"),
    label: String(r.label || "").slice(0, 80),
    rolls: normalizeRollDice(r.rolls),
    total: finiteOr(r.total, 0),
    crits: nonNegInt(r.crits),
    fumbles: nonNegInt(r.fumbles),
    visibility: ["public", "gm", "blind"].includes(r.visibility) ? r.visibility : "public",
    digestHex: String(r.digestHex || ""),
    ...optionalId("requestId", r.requestId),
    ts: finiteOr(opts.ts, Date.now()),
  };
}

/** Visibilidades válidas de uma nota; cada uma precisa de caso de projeção testado (`tests/vtt-notas-visibilidade-projecao.test.js`). */
export const NOTE_VISIBILITIES = Object.freeze(["shared", "gm_only", "player_private"]);

/**
 * Cria um documento de nota/pista com separação explícita entre texto público e segredo do Mestre.
 * @param {object} [opts={}] Campos (`id`, `title`, `publicMarkdown`, `gmSecretMarkdown`, `tags`, `links`, `updatedAt`).
 * @returns {object} `NoteDoc` normalizado.
 */
function normalizeNotePin(pin) {
  if (!pin || typeof pin !== "object") return null;
  return { sceneId: String(pin.sceneId || ""), floorZ: Math.trunc(Number(pin.floorZ) || 0), x: Number(pin.x) || 0, y: Number(pin.y) || 0 };
}

/**
 * Cria um documento de nota/pista com visibilidade, pasta, pin e canvas opcional.
 * @param {object} [opts={}] Campos da nota.
 * @returns {object} `NoteDoc` normalizado.
 */
export function createNoteDoc(opts = {}) {
  const title = String(opts.title || "Nota sem título").trim().slice(0, 120);
  const visibility = NOTE_VISIBILITIES.includes(opts.visibility) ? opts.visibility : "shared";
  const canvasJson = opts.canvasJson && typeof opts.canvasJson === "object" ? opts.canvasJson : null;
  return {
    id: isValidVttId(opts.id) ? opts.id : sanitizeVttId(title, "nota"),
    title,
    folder: String(opts.folder || "Notas").trim().slice(0, 48),
    visibility,
    ownerRouteId: String(opts.ownerRouteId || ""),
    publicMarkdown: String(opts.publicMarkdown || ""),
    gmSecretMarkdown: String(opts.gmSecretMarkdown || ""),
    canvasJson,
    pin: normalizeNotePin(opts.pin),
    tags: Array.isArray(opts.tags) ? [...new Set(opts.tags.map((t) => String(t).trim()).filter(Boolean))] : [],
    links: Array.isArray(opts.links) ? [...new Set(opts.links.map((l) => String(l).trim()).filter(Boolean))] : [],
    updatedAt: Number.isFinite(Number(opts.updatedAt)) ? Number(opts.updatedAt) : Date.now(),
  };
}

const INLINE_SECRET_RE = /%%([\s\S]*?)%%/g;
/** O que pode vir antes do `[!gm]` sem ser texto: recuo, citação e marca de lista. */
const QUOTE_LEAD_RE = /[\s>*+-]+|\d+[.)]|\[.\]/g;

/**
 * Linhas de um texto, por toda quebra que algum editor ou o navegador trata como fim de linha. Quem corta segredo usa sempre
 * esta: duas contas de linha diferentes mudam onde um callout termina.
 * @param {string} text Texto bruto.
 * @returns {string[]} Linhas, sem a quebra.
 */
export const splitLines = (text) => text.split(/\r\n|[\n\r\v\f\u0085\u2028\u2029]/);

const countMarkers = (text) => text.split("%%").length - 1;

/** Texto da primeira linha de um callout `> [!gm]`, ou `null` se a linha não abre um; recuo, citação e lista antes dele valem. */
function calloutHead(line) {
  const at = line.search(/\[!gm\b/i);
  const lead = line.slice(0, Math.max(at, 0));
  if (!lead.includes(">")) return null;
  const said = lead.replace(QUOTE_LEAD_RE, "") ? lead : "";
  return said + line.slice(at).replace(/^\[!gm(?:[^\]]*\])?/i, "");
}

/**
 * Tira do texto os callouts `> [!gm]`: o cabeçalho e as linhas de citação logo abaixo.
 * @returns {{ kept: string, secrets: string[], markers: number[] }} O resto, os segredos e quantos `%%` cada callout tinha.
 */
function takeGmCallouts(text) {
  const kept = [];
  const blocks = [];
  let open = false;
  for (const line of splitLines(text)) {
    const goesOn = open && /^\s*>/.test(line);
    const head = goesOn ? null : calloutHead(line);
    open = goesOn || head !== null;
    if (head !== null) blocks.push({ said: [head], markers: 0 });
    else if (open) blocks.at(-1).said.push(line.replace(/^\s*>\s?/, ""));
    else kept.push(line);
    if (open) blocks.at(-1).markers += countMarkers(line);
  }
  return { kept: kept.join("\n"), secrets: blocks.map((b) => b.said.join("\n").trim()).filter(Boolean), markers: blocks.map((b) => b.markers) };
}

/** Não dá para saber que sinal fecha qual: um par atravessa a borda de um callout, ou sobra um `%%` ao lado de outro segredo. */
function isAmbiguous({ kept, markers }, loneMarkerHides) {
  if (markers.some((n) => n % 2 === 1)) return true;
  const loose = countMarkers(kept);
  return loose % 2 === 1 && (loneMarkerHides || loose > 1 || markers.length > 0);
}

/**
 * Separa segredos do Mestre (`%%...%%` e callouts `> [!gm]`) do texto público (Zero-Spoiler). É o único detector de
 * segredo: o corte, a importação e o aviso do quadro usam este. Na dúvida, esconde: do primeiro `%%` do texto original ao
 * fim, tudo fica com o Mestre, que pode achar no segredo um trecho que era público.
 * @param {string} markdown Texto Markdown bruto.
 * @param {{ loneMarkerHides?: boolean }} [opts={}] Se um `%%` sozinho no texto também esconde até o fim (cartão de quadro,
 * que pode ter perdido o sinal de fechar no corte de tamanho).
 * @returns {{ publicMarkdown: string, gmSecretMarkdown: string, hadSecrets: boolean }} Partes separadas.
 */
export function splitGmSecrets(markdown, { loneMarkerHides = false } = {}) {
  const raw = String(markdown || "");
  const outside = takeGmCallouts(raw);
  const ambiguous = isAmbiguous(outside, loneMarkerHides);
  const at = raw.indexOf("%%");
  const inline = ambiguous ? [raw.slice(at).replaceAll("%%", "")] : [...outside.kept.matchAll(INLINE_SECRET_RE)].map((m) => m[1]);
  // Tirar um par pode juntar as pontas de um `> [!gm]`: a segunda passada o pega.
  const rest = takeGmCallouts(ambiguous ? raw.slice(0, at) : outside.kept.replace(INLINE_SECRET_RE, ""));
  const secrets = [...inline, ...(ambiguous ? [] : outside.secrets), ...rest.secrets].map((part) => part.trim()).filter(Boolean);
  return {
    publicMarkdown: rest.kept.replace(/\n{3,}/g, "\n\n").trim(),
    gmSecretMarkdown: secrets.join("\n\n"),
    hadSecrets: secrets.length > 0,
  };
}

/**
 * Tira o segredo do Mestre do texto dos cartões de um quadro. O quadro vai inteiro ao jogador quando a nota é mostrada.
 * @param {object} canvas Quadro com `nodes`.
 * @returns {{ canvasJson: object, gmSecretMarkdown: string }} Quadro só com o texto público e o segredo de todos os cartões.
 */
export function splitCanvasSecrets(canvas) {
  const secrets = [];
  const nodes = (Array.isArray(canvas?.nodes) ? canvas.nodes : []).map((node) => {
    const { publicMarkdown, gmSecretMarkdown } = splitGmSecrets(node?.text, { loneMarkerHides: true });
    if (gmSecretMarkdown) secrets.push(gmSecretMarkdown);
    return { ...node, text: publicMarkdown };
  });
  return { canvasJson: { ...canvas, nodes }, gmSecretMarkdown: secrets.join("\n\n") };
}

/**
 * Cria um envelope de operação `VttOp` aplicável pelo redutor determinístico.
 * @param {object} [opts={}] Campos (`opId`, `type`, `payload`, `actor`, `lamport`, `ts`).
 * @returns {object} `VttOp` normalizado.
 */
export function createVttOp(opts = {}) {
  return {
    opId: isValidVttId(opts.opId) ? opts.opId : `op-${crypto.randomUUID().slice(0, 12)}`,
    type: String(opts.type || ""),
    payload: opts.payload && typeof opts.payload === "object" ? opts.payload : {},
    actor: String(opts.actor || ""),
    lamport: Math.max(1, Math.trunc(Number(opts.lamport) || 1)),
    ts: Number.isFinite(Number(opts.ts)) ? Number(opts.ts) : Date.now(),
  };
}

/**
 * Normaliza o mapa de pedidos de teste do Mestre (`CHECK_REQUEST`): só objetos simples sob chave de texto; o resto é ignorado.
 * Cada pedido é copiado como está, porque o redutor já o normalizou (a CD oculta continua sem `dc`).
 * @param {unknown} map Candidato a `checkRequestsById`.
 * @returns {Record<string, object>} Mapa novo, sem lixo.
 */
/** Chaves que nunca podem ser usadas como índice de mapa vindo de arquivo (`__proto__` mudaria o protótipo). */
const RESERVED_KEYS = new Set(["__proto__", "constructor", "prototype"]);

/**
 * Indica se `key` serve de índice de mapa vindo de dados externos (sem chave reservada, separador de caminho nem controle).
 * @param {unknown} key Chave candidata.
 * @returns {boolean} `true` para texto não vazio e não reservado.
 */
function isSafeMapKey(key) {
  return typeof key === "string" && key !== "" && !RESERVED_KEYS.has(key) && !/[\u0000-\u001f/\\]/.test(key);
}

function normalizeCheckRequestMap(map) {
  const out = {};
  if (!map || typeof map !== "object" || Array.isArray(map)) return out;
  for (const [key, val] of Object.entries(map)) {
    if (isSafeMapKey(key) && val && typeof val === "object" && !Array.isArray(val)) out[key] = structuredClone(val);
  }
  return out;
}

function normalizeRecordMap(map, normalizer) {
  const out = {};
  for (const [key, val] of Object.entries(map || {})) {
    if (!val || typeof val !== "object") continue;
    const item = normalizer(val, key);
    const itemKey = item.character_id || item.id;
    if (isSafeMapKey(itemKey)) out[itemKey] = item;
  }
  return out;
}

function createStarterSheet(campaignId) {
  return ensureSheetMeta({
    character_id: "lyra",
    campaign_id: campaignId,
    name: "Lyra, A Espada da Vila",
    class_name: "Paladina de Vigília",
    abilities: { str: 16, dex: 12, con: 14, int: 11, wis: 14, cha: 15 },
    pools_base: { hp_max: 24, gold_initial: 50, spell_slots_max: { l1: 3, l2: 1, l3: 0 } },
  });
}

function buildCampaignSheets(opts, campaignId) {
  if (opts.sheetsById) return normalizeRecordMap(opts.sheetsById, (s) => ensureSheetMeta({ ...s, campaign_id: campaignId }));
  const starter = createStarterSheet(campaignId);
  return { [starter.character_id]: starter };
}

function buildCampaignScenes(opts, ownerRouteId) {
  if (opts.scenesById && typeof opts.scenesById === "object") {
    const out = {};
    for (const raw of Object.values(opts.scenesById)) {
      if (!raw || typeof raw !== "object") continue;
      const sc = createSceneDoc(raw);
      if (isSafeMapKey(sc.sceneId)) out[sc.sceneId] = sc;
    }
    if (Object.keys(out).length) return out;
  }
  const starter = createDefaultScene(ownerRouteId || "local");
  return { [starter.sceneId]: starter };
}

function pickActiveKey(map, preferred) {
  if (preferred && map[preferred]) return preferred;
  return Object.keys(map)[0] || "";
}

function campaignMetaFields(opts) {
  return {
    calendar: createDefaultCalendar(opts.calendar),
    checkRequestsById: normalizeCheckRequestMap(opts.checkRequestsById),
    safety: normalizeSafetyState(opts.safety),
    dungeonPrefs: {
      dice3d: opts.dungeonPrefs?.dice3d !== false,
      preset: String(opts.dungeonPrefs?.preset || opts.system || "libre").slice(0, 24),
    },
  };
}

/**
 * Cria um documento raiz `CampaignDoc` para persistência local (`vox-vtt-db-v1`) e export `.voxrpg.zip`.
 * @param {object} [opts={}] Opções iniciais da campanha.
 * @returns {object} `CampaignDoc` pronto para redução e persistência.
 */
export function createCampaign(opts = {}) {
  const now = finiteOr(opts.now, Date.now());
  const name = String(opts.name || "Nova Campanha").trim().slice(0, 80) || "Nova Campanha";
  const id = isValidVttId(opts.id) ? opts.id : sanitizeVttId(name, "camp");
  const gmRouteId = String(opts.gmRouteId || opts.ownerRouteId || "local");
  const sheetsById = buildCampaignSheets(opts, id);
  const scenesById = buildCampaignScenes(opts, gmRouteId);
  return {
    schemaVersion: VTT_SCHEMA_VERSION,
    id,
    name,
    system: String(opts.system || "d20-livre").trim().slice(0, 40),
    ownerRouteId: String(opts.ownerRouteId || ""),
    gmRouteId,
    activeSheetId: pickActiveKey(sheetsById, opts.activeSheetId),
    activeSceneId: pickActiveKey(scenesById, opts.activeSceneId),
    sheetsById,
    scenesById,
    initiative: createInitiativeState(opts.initiative),
    ...campaignMetaFields(opts),
    notesById: normalizeRecordMap(opts.notesById, (n) => createNoteDoc(n)),
    chronicle: Array.isArray(opts.chronicle) ? opts.chronicle.map(createChronicleEntry) : [],
    rolls: Array.isArray(opts.rolls) ? opts.rolls.map((r) => ({ ...r, rolls: normalizeRollDice(r?.rolls) })) : [],
    fairplay: normalizeFairplayState(opts.fairplay),
    appliedOpIds: Array.isArray(opts.appliedOpIds) ? [...opts.appliedOpIds] : [],
    lamport: nonNegInt(opts.lamport),
    createdAt: finiteOr(opts.createdAt, now),
    updatedAt: finiteOr(opts.updatedAt, now),
  };
}

/**
 * Valida estruturalmente um `CampaignDoc` vindo de importação ou storage (INV-4 / INV-6).
 * @param {unknown} doc Candidato a documento de campanha.
 * @returns {{ valid: boolean, error?: string }} Veredito da validação.
 */
export function validateCampaignDoc(doc) {
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) return { valid: false, error: "Documento de campanha inválido." };
  if (doc.schemaVersion !== VTT_SCHEMA_VERSION) return { valid: false, error: `Versão de schema não suportada: ${String(doc.schemaVersion)}.` };
  if (!isValidVttId(doc.id)) return { valid: false, error: "Identificador de campanha inválido." };
  if (typeof doc.name !== "string" || !doc.name.trim()) return { valid: false, error: "Nome da campanha ausente." };
  if (!doc.sheetsById || typeof doc.sheetsById !== "object" || Array.isArray(doc.sheetsById)) return { valid: false, error: "Mapa de fichas inválido." };
  if (!Array.isArray(doc.chronicle) || !Array.isArray(doc.rolls)) return { valid: false, error: "Crônica ou histórico de rolagens inválido." };
  if (!doc.rolls.every(hasOnlyNumericDice)) return { valid: false, error: "Rolagem com valor de dado inválido." };
  return { valid: true };
}
