/**
 * @file Ponte bidirecional pura com Obsidian (E1): frontmatter YAML mínimo e seguro, corte de segredos
 * do Mestre (`%%...%%` e `> [!gm]`), extração de `[[wikilinks]]` e conversão de fichas/notas/crônica em `.md`.
 * @module dungeon/obsidian-bridge
 */
import { appendPoolDeltaOp, projectCharacterPools } from "../rpg-sheet-and-lore.js";
import { abilitiesToYaml, actionsOverSaved, mapYamlAbilities, mergeSecrets, normalizeBreaks, noteOverSaved, savedBoard, secretEnd, splitCanvasSecrets, splitGmSecrets, textOverSaved } from "./dungeon-form-values.js";
import { createNoteDoc, ensureSheetMeta, sanitizeVttId } from "./vtt-schema.js";
import { formatInWorldDate } from "./vtt-calendar.js";
import { listInventoryItems } from "./vtt-inventory.js";
import { getSystemPack } from "./system-pack.js";

/** Teto de bytes para JSON Canvas 1.0 (INV-6). */
export const MAX_CANVAS_JSON_BYTES = 256 * 1024;

export { splitGmSecrets };

const FORBIDDEN_KEYS = new Set(["__proto__", "prototype", "constructor"]);
const UNSAFE_YAML_VALUE_RE = /^(?:!!|[&*][a-z0-9_-])/i;
const WIKILINK_RE = /(!?)\[\[([^\]|#]+?)(?:#[^\]|]+)?(?:\|([^\]]+))?\]\]/g;
/** Primeira linha do bloco em que a exportação guarda o segredo; o cabeçalho do arquivo avisa que ele existe (`segredo: bloco`). */
const SECRET_BLOCK_HEAD = "> [!gm] Segredo do Mestre";

function isQuotedScalar(val) {
  return (val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"));
}

function parseFlowArray(val) {
  const inner = val.slice(1, -1).trim();
  if (!inner) return [];
  if (inner.includes("[") || inner.includes("]")) throw new Error("Lista YAML aninhada não suportada.");
  return inner.split(",").map((item) => parseYamlScalar(item)).filter((item) => item !== "");
}

function parseYamlScalar(raw) {
  const val = String(raw || "").trim();
  if (isQuotedScalar(val)) return val.slice(1, -1);
  if (UNSAFE_YAML_VALUE_RE.test(val)) throw new Error("Constructo YAML não suportado (tags ou âncoras).");
  if (val.startsWith("[") && val.endsWith("]")) return parseFlowArray(val);
  if (val === "true") return true;
  if (val === "false") return false;
  if (/^-?\d+(?:\.\d+)?$/.test(val)) return Number(val);
  return val;
}

function assertSafeYamlKey(key) {
  if (!key || FORBIDDEN_KEYS.has(key) || /^[!&*]/.test(key)) throw new Error(`Chave YAML inválida: "${key}".`);
}

function parseNestedLine(trimmed, root, sectionKey) {
  if (trimmed.startsWith("- ")) {
    if (!Array.isArray(root[sectionKey])) root[sectionKey] = [];
    root[sectionKey].push(parseYamlScalar(trimmed.slice(2)));
    return;
  }
  const colon = trimmed.indexOf(":");
  if (colon <= 0) throw new Error(`Linha YAML aninhada inválida: "${trimmed}".`);
  const subKey = trimmed.slice(0, colon).trim();
  assertSafeYamlKey(subKey);
  if (!root[sectionKey] || Array.isArray(root[sectionKey]) || typeof root[sectionKey] !== "object") {
    root[sectionKey] = Object.create(null);
  }
  root[sectionKey][subKey] = parseYamlScalar(trimmed.slice(colon + 1));
}

/**
 * Parser estrito de subset YAML (escalares, listas `- item` e mapas aninhados de 1 nível).
 * Rejeita tags YAML (`!!`), âncoras (`&`/`*`) e chaves perigosas.
 * @param {string} yamlText Conteúdo interno entre `---` e `---`.
 * @returns {Record<string, unknown>} Objeto plano/1-nível.
 */
export function parseSimpleYaml(yamlText) {
  const root = {};
  let currentSection = "";
  for (const rawLine of String(yamlText || "").split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    if (/^\s+/.test(rawLine)) {
      if (!currentSection) throw new Error("Indentação YAML sem chave pai.");
      parseNestedLine(trimmed, root, currentSection);
      continue;
    }
    const colon = trimmed.indexOf(":");
    if (colon <= 0) throw new Error(`Linha YAML inválida: "${trimmed}".`);
    const key = trimmed.slice(0, colon).trim();
    assertSafeYamlKey(key);
    const rest = trimmed.slice(colon + 1).trim();
    if (!rest) {
      root[key] = null;
      currentSection = key;
    } else {
      root[key] = parseYamlScalar(rest);
      currentSection = "";
    }
  }
  return root;
}

/**
 * Extrai frontmatter YAML opcional do topo de um documento Markdown.
 * @param {string} markdown Texto `.md` bruto.
 * @returns {{ data: Record<string, unknown>, body: string }} Metadados e corpo sem frontmatter, os dois só com `\n` como fim de linha.
 */
export function splitFrontmatter(markdown) {
  const text = normalizeBreaks(String(markdown || "").replace(/^\uFEFF/, ""));
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!match) return { data: {}, body: text };
  return { data: parseSimpleYaml(match[1]), body: text.slice(match[0].length) };
}

/** Segredo como bloco de citação no fim do arquivo: cada linha leva `> `, então nenhum sinal dentro dele o fecha antes. */
function secretBlock(secret) {
  return [SECRET_BLOCK_HEAD, ...normalizeBreaks(secret.trim()).split("\n").map((line) => `> ${line}`)].join("\n");
}

/**
 * Texto e segredo de um arquivo com o bloco no fim. O bloco vai até a linha em branco, para uma linha mexida em outro editor
 * (com recuo ou sem o `>`) continuar segredo, e segue nas citações depois dela. O que a pessoa escreveu fora dele ainda
 * passa pelo corte. `hadSecrets` não conta o bloco, que já era segredo, só o de fora e a citação solta.
 */
function splitSecretBlock(body) {
  const lines = body.split("\n");
  const head = lines.findLastIndex((line) => line.trim() === SECRET_BLOCK_HEAD);
  if (head < 0) return splitGmSecrets(body);
  const rest = lines.slice(head + 1);
  const end = secretEnd(rest);
  const secret = rest.slice(0, end).map((line) => line.replace(/^\s*> ?/, "")).join("\n").trim();
  const outside = splitGmSecrets([...lines.slice(0, head), ...rest.slice(end)].join("\n"));
  return { ...addSecret(outside, secret), hadSecrets: outside.hadSecrets || rest.slice(0, end).some((line) => !line.trim()) };
}

const addSecret = (split, secret) => ({ ...split, gmSecretMarkdown: [secret, split.gmSecretMarkdown].filter(Boolean).join("\n\n"), hadSecrets: true });

/**
 * Texto e segredo do corpo de um `.md`. O arquivo exportado antes do bloco trazia o segredo num só `%%...%%`: com mais de
 * dois sinais, algum estava solto no texto ou no segredo, e do primeiro ao fim tudo fica com o Mestre.
 */
function splitFileSecrets(data, body) {
  if (data.segredo === "bloco") return splitSecretBlock(body);
  const oldExport = ["nota", "ficha"].includes(data.tipo) && data.id && !("visibilidade" in data);
  if (!oldExport || body.split("%%").length <= 3) return splitGmSecrets(body);
  const at = body.indexOf("%%");
  return addSecret(splitGmSecrets(body.slice(0, at)), body.slice(at).replaceAll("%%", "").trim());
}

/**
 * Extrai referências `[[Wikilink]]`, `[[Alvo|Rótulo]]` e `![[asset]]` de um Markdown Obsidian.
 * @param {string} markdown Texto Markdown.
 * @returns {Array<{ target: string, label: string, embed: boolean }>} Lista de vínculos encontrados.
 */
export function extractWikilinks(markdown) {
  const out = [];
  for (const m of String(markdown || "").matchAll(WIKILINK_RE)) {
    const target = m[2].trim();
    if (!target) continue;
    out.push({ target, label: (m[3] || target).trim(), embed: m[1] === "!" });
  }
  return out;
}

function yamlStr(value) {
  const text = String(value ?? "").replace(/\r?\n/g, " ").trim();
  return /[:#[\]{}&*!|>'",%]/.test(text) ? `"${text.replace(/"/g, "'")}"` : text;
}

function buildSheetFrontmatter(sheet, pools, hasSecret) {
  const attrs = sheet.attributes_lww;
  const ab = attrs.abilities || {};
  const abilityLines = abilitiesToYaml(ab);
  const actions = sheet.sheet_meta.clickable_actions || [];
  const actionLines = actions.length
    ? ["acoes:", ...actions.map((a) => `  - ${yamlStr(`${a.label} | ${a.roll}${a.damage ? ` | ${a.damage}` : ""}`)}`)]
    : [];
  return [
    "---",
    "tipo: ficha",
    `id: ${yamlStr(sheet.character_id)}`,
    `nome: ${yamlStr(attrs.name)}`,
    ...(attrs.class_name === undefined ? [] : [`classe: ${yamlStr(attrs.class_name)}`, `nivel: ${attrs.level}`]),
    `ca: ${attrs.armor_class}`,
    ...(sheet.pools_base ? [`hp_max: ${sheet.pools_base.hp_max}`, `hp_atual: ${pools.hp_current}`, `ouro: ${pools.currency_gp}`] : []),
    ...(abilityLines.length ? ["atributos:", ...abilityLines] : []),
    ...actionLines,
    ...(hasSecret ? ["segredo: bloco"] : []),
    "---",
  ].join("\n");
}

/**
 * Serializa uma ficha CRDT (`VoxCRDTCharacterSheet` + `sheet_meta`) em Markdown compatível com Obsidian.
 * @param {object} rawSheet Ficha da campanha.
 * @param {{ includeGmNotes?: boolean }} [opts={}] Se `false`, omite o segredo do Mestre.
 * @returns {string} Conteúdo `.md` pronto para o Vault do Obsidian.
 */
export function sheetToMarkdown(rawSheet, { includeGmNotes = true } = {}) {
  const sheet = ensureSheetMeta(rawSheet);
  const pools = projectCharacterPools(sheet.pools_base, sheet.delta_ledger).pools;
  const body = [`# ${sheet.attributes_lww.name}`, ""];
  const inv = listInventoryItems(sheet.inventory_orset);
  if (inv.length) {
    body.push("## Inventário", ...inv.map((it) => `- ${it.label}${it.qty > 1 ? ` ×${it.qty}` : ""}${it.equipped ? " (equipado)" : ""}`), "");
  }
  if (sheet.sheet_meta.notes_public) body.push(sheet.sheet_meta.notes_public.trim(), "");
  const secret = includeGmNotes ? String(sheet.sheet_meta.notes_gm || "").trim() : "";
  if (secret) body.push(secretBlock(secret));
  return `${buildSheetFrontmatter(sheet, pools, Boolean(secret))}\n\n${body.join("\n").trim()}\n`;
}

function parseActionItem(line, idx) {
  const parts = String(line || "").split("|").map((p) => p.trim());
  const label = parts[0] || "";
  if (!label) return null;
  return { id: sanitizeVttId(label, `act${idx + 1}`), label, roll: parts[1] || "1d20", damage: parts[2] || "", tag: "acao" };
}

function firstFilled(values, fallback) {
  for (const val of values) {
    if (val !== undefined && val !== null && String(val).trim()) return String(val).trim();
  }
  return fallback;
}

function firstPositiveInt(values, fallback) {
  for (const val of values) {
    const num = Number(val);
    if (Number.isFinite(num) && num > 0) return Math.trunc(num);
  }
  return fallback;
}

const headingOf = (markdown) => markdown.match(/^#\s+(.+)$/m)?.[1]?.trim() || "";

function extractSheetIdentity(data, publicMarkdown, fallback) {
  const name = firstFilled([data.nome, data.name, headingOf(publicMarkdown), fallback.name], "Aventureiro");
  return {
    character_id: sanitizeVttId(firstFilled([data.id, fallback.character_id, name], "char"), "char"),
    campaign_id: firstFilled([fallback.campaign_id], "camp_0000000000000001"),
    name,
    class_name: firstFilled([data.classe, data.class_name], "Aventureiro"),
    level: firstPositiveInt([data.nivel, data.level], 1),
    armor_class: firstPositiveInt([data.ca, data.armor_class], 10),
  };
}

/**
 * Converte uma nota `.md` do Obsidian em ficha CRDT `VoxCRDTCharacterSheet` com `sheet_meta`.
 * @param {string} markdown Conteúdo `.md` com frontmatter YAML.
 * @param {object} [fallback={}] Valores de fallback (`character_id`, `campaign_id`).
 * @returns {object} Ficha CRDT pronta para `SHEET_UPSERT`.
 */
export function markdownToSheet(markdown, fallback = {}) {
  const { data, body } = splitFrontmatter(markdown);
  const { publicMarkdown, gmSecretMarkdown } = splitFileSecrets(data, body);
  const cleanBody = publicMarkdown.replace(/^#\s+.+\r?\n?/, "").trim();
  const actions = Array.isArray(data.acoes) ? data.acoes.map(parseActionItem).filter(Boolean) : undefined;
  const hpMax = Number(data.hp_max ?? data.pv_max) || 20;
  let sheet = ensureSheetMeta({
    ...extractSheetIdentity(data, publicMarkdown, fallback),
    abilities: mapYamlAbilities(data.atributos || data.abilities),
    pools_base: { hp_max: hpMax, gold_initial: Number(data.ouro ?? data.gold) || 0 },
    sheet_meta: { ...(actions ? { clickable_actions: actions } : {}), notes_public: cleanBody, notes_gm: gmSecretMarkdown },
  });
  const hpAtual = Number(data.hp_atual ?? data.pv_atual);
  if (Number.isFinite(hpAtual) && hpAtual >= 0 && hpAtual < hpMax) {
    sheet = appendPoolDeltaOp(sheet, { op_id: `md-hp-${sheet.character_id}`, lamport_clock: 1, actor_pubkey: "obsidian-import", target_pool: "hp_current", delta: hpAtual - hpMax, reason: "Importação Obsidian" });
  }
  return sheet;
}

/** O que já está guardado com este id, sem alcançar o protótipo do mapa. */
const savedOf = (byId, id) => (byId && Object.hasOwn(byId, id) ? byId[id] : null);

const hasSecretBlock = (data, body) => data.segredo === "bloco" && body.split("\n").some((line) => line.trim() === SECRET_BLOCK_HEAD);

/** Número do arquivo; campo vazio ou ausente não é zero. */
const fileNumber = (raw) => (raw === undefined || raw === null || raw === "" ? Number.NaN : Number(raw));

/** Vida e ouro do arquivo entram como um ajuste no histórico, que fica; sem mudança, nada é registrado. */
function withFilePools(sheet, data) {
  const hpMax = fileNumber(data.hp_max ?? data.pv_max);
  const base = hpMax > 0 ? { ...sheet, pools_base: { ...sheet.pools_base, hp_max: hpMax } } : sheet;
  const wanted = { hp_current: fileNumber(data.hp_atual ?? data.pv_atual), currency_gp: fileNumber(data.ouro ?? data.gold) };
  return Object.entries(wanted).filter(([, value]) => value >= 0).reduce((next, [pool, value]) => {
    const { pools, raw } = projectCharacterPools(next.pools_base, next.delta_ledger);
    const target = pool === "hp_current" ? Math.min(value, next.pools_base?.hp_max ?? value) : value;
    if (pools[pool] === target) return next;
    return appendPoolDeltaOp(next, { op_id: `md-${pool}-${crypto.randomUUID().slice(0, 12)}`, actor_pubkey: "obsidian-import", target_pool: pool, delta: target - raw[pool], reason: "Importação Obsidian" });
  }, base);
}

/** Atributos do arquivo que a ficha guardada tem, ou que o sistema dela usa. */
function abilitiesFor(saved, data) {
  const pack = getSystemPack(saved.system?.id) || getSystemPack("5e");
  const own = new Set([...Object.keys(saved.attributes_lww?.abilities || {}), ...pack.abilities.map((a) => a.id)]);
  return Object.fromEntries(Object.entries(mapYamlAbilities(data.atributos || data.abilities)).filter(([key]) => own.has(key)));
}

function attributesOverSaved(sheet, fresh, data, name) {
  const saved = sheet.attributes_lww || {};
  const read = {
    name,
    class_name: firstFilled([data.classe, data.class_name], ""),
    level: firstPositiveInt([data.nivel, data.level], 0),
    armor_class: firstPositiveInt([data.ca, data.armor_class], 0),
  };
  const brought = Object.keys(read).filter((key) => read[key]).map((key) => [key, fresh[key]]);
  return { ...saved, ...Object.fromEntries(brought), abilities: { ...saved.abilities, ...abilitiesFor(sheet, data) } };
}

/** Lista da mochila que `sheetToMarkdown` escreve no corpo, logo depois do nome: é cópia do inventário, não nota. */
const EXPORTED_BAG_RE = /^\s*## Inventário\n(?:- .*(?:\n|$))+/;

function sheetOverSaved(saved, fresh, { data, body }) {
  const split = splitFileSecrets(data, body);
  const own = split.publicMarkdown.replace(/^#\s+.+\n?/, "");
  const publicMarkdown = (Object.keys(saved.inventory_orset || {}).length ? own.replace(EXPORTED_BAG_RE, "") : own).trim();
  const meta = saved.sheet_meta || {};
  const { text, secret, kept, hid } = textOverSaved({ ...split, publicMarkdown }, hasSecretBlock(data, body), { text: meta.notes_public, secret: meta.notes_gm });
  const name = firstFilled([data.nome, data.name, headingOf(split.publicMarkdown)], "");
  const attrs = attributesOverSaved(saved, fresh.attributes_lww, data, name);
  const actions = Array.isArray(data.acoes) ? actionsOverSaved(meta.clickable_actions || [], fresh.sheet_meta.clickable_actions) : meta.clickable_actions;
  const choices = saved.system_choices ? { system_choices: { ...saved.system_choices, level: attrs.level, abilities: attrs.abilities } } : {};
  const sheet = { ...saved, ...choices, attributes_lww: attrs, sheet_meta: { ...meta, clickable_actions: actions, notes_public: text, notes_gm: secret } };
  return { sheet: ensureSheetMeta(withFilePools(sheet, data)), over: true, moved: split.hadSecrets || hid, kept };
}

/**
 * Lê uma ficha `.md`. Por cima de uma ficha guardada (mesmo id), troca só o que o arquivo traz: a mochila, o sistema, as
 * escolhas, o dono, as reservas e o histórico, que o `.md` não leva, ficam.
 * @param {string} markdown Conteúdo `.md` com frontmatter YAML.
 * @param {object} [fallback={}] Valores de fallback (`character_id`, `campaign_id`, `name`).
 * @param {Record<string, object>} [sheetsById={}] Fichas guardadas na campanha.
 * @returns {{ sheet: object, over: boolean, moved: boolean, kept: string[] }} Ficha pronta para `SHEET_UPSERT`, se entrou por cima de outra, se texto à vista foi para o segredo, e o que ficou por não estar no arquivo.
 */
export function readSheetFile(markdown, fallback = {}, sheetsById = {}) {
  const fresh = markdownToSheet(markdown, fallback);
  const saved = savedOf(sheetsById, fresh.character_id);
  if (!saved) return { sheet: fresh, over: false, moved: false, kept: [] };
  return sheetOverSaved(saved, fresh, splitFrontmatter(markdown));
}

/**
 * Converte uma nota `.md` do Obsidian em `NoteDoc` separando segredos `%%...%%` e coletando `[[wikilinks]]`.
 * A nota só volta para a mesa quando o arquivo diz `visibilidade: shared`; sem isso, só o Mestre vê. Por cima de uma nota
 * guardada, troca só o que o arquivo traz (`noteOverSaved`).
 * @param {string} markdown Conteúdo `.md`.
 * @param {object} [fallback={}] Metadados de fallback (`id`, `title`).
 * @param {Record<string, object>} [notesById={}] Notas guardadas na campanha.
 * @returns {{ note: object, moved: boolean, closed: boolean, kept: string[] }} `NoteDoc` normalizado, se parte do texto foi para o segredo, se a nota ficou fechada apesar do arquivo, e o que ficou por não estar nele.
 */
export function readNoteFile(markdown, fallback = {}, notesById = {}) {
  const { data, body } = splitFrontmatter(markdown);
  const split = splitFileSecrets(data, body);
  const { publicMarkdown, gmSecretMarkdown, hadSecrets } = split;
  const ownTitle = String(data.titulo || data.title || headingOf(publicMarkdown)).trim();
  const title = ownTitle || String(fallback.title || "Nota").trim();
  const links = extractWikilinks(publicMarkdown).map((l) => l.target);
  const tags = Array.isArray(data.tags) ? data.tags : [];
  const note = createNoteDoc({
    id: data.id || fallback.id || sanitizeVttId(title, "nota"),
    title,
    visibility: data.visibilidade === "shared" ? "shared" : "gm_only",
    publicMarkdown,
    gmSecretMarkdown,
    tags,
    links,
  });
  const saved = savedOf(notesById, note.id);
  if (!saved) return { note, moved: hadSecrets, closed: false, kept: [] };
  const file = { split, title: ownTitle, tags: data.tags, says: data.visibilidade, hasBlock: hasSecretBlock(data, body) };
  const { fields, ...notice } = noteOverSaved(file, saved);
  const kept = createNoteDoc({ ...saved, ...fields });
  return { note: { ...kept, links: [...new Set([...extractWikilinks(kept.publicMarkdown).map((l) => l.target), ...fields.links])] }, ...notice };
}

/**
 * Só a nota de `readNoteFile`.
 * @param {string} markdown Conteúdo `.md`.
 * @param {object} [fallback={}] Metadados de fallback (`id`, `title`).
 * @returns {object} `NoteDoc` normalizado.
 */
export const markdownToNote = (markdown, fallback = {}) => readNoteFile(markdown, fallback).note;

/**
 * Serializa um `NoteDoc` para Markdown compatível com Obsidian (omitindo segredos GM quando `includeGmSecrets=false`).
 * Leva a visibilidade da nota, e o segredo num bloco próprio no fim.
 * @param {object} note Documento `NoteDoc`.
 * @param {{ includeGmSecrets?: boolean }} [opts={}] Controle de segredo do Mestre.
 * @returns {string} Texto `.md`.
 */
export function noteToMarkdown(note, { includeGmSecrets = true } = {}) {
  const tags = note?.tags?.length ? ["tags:", ...note.tags.map((t) => `  - ${yamlStr(t)}`)] : [];
  const secret = includeGmSecrets ? String(note.gmSecretMarkdown || "").trim() : "";
  const seal = [`visibilidade: ${yamlStr(note.visibility || "gm_only")}`, ...(secret ? ["segredo: bloco"] : [])];
  const fm = ["---", "tipo: nota", `id: ${yamlStr(note.id)}`, `titulo: ${yamlStr(note.title)}`, ...seal, ...tags, "---"].join("\n");
  const parts = [fm, "", String(note.publicMarkdown || "").trim()];
  if (secret) parts.push("", secretBlock(secret));
  return `${parts.join("\n").trim()}\n`;
}

/**
 * Exporta a crônica e as rolagens da campanha em `.md` pronto para o Vault do Obsidian, preservando `[[wikilinks]]`.
 * @param {object} campaign Documento `CampaignDoc`.
 * @param {{ includePrivate?: boolean }} [opts={}] Se `false`, omite rolagens `gm`/`blind`.
 * @returns {string} Crônica em Markdown.
 */
/**
 * Valida e normaliza um JSON Canvas 1.0 do Obsidian.
 * @param {unknown} json Objeto ou string JSON.
 * @returns {{ nodes: Array<object>, edges: Array<object> }}
 */
export function parseObsidianCanvas(json) {
  const raw = typeof json === "string" ? JSON.parse(json) : json;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("Canvas inválido.");
  const bytes = new TextEncoder().encode(JSON.stringify(raw)).length;
  if (bytes > MAX_CANVAS_JSON_BYTES) throw new Error("Canvas excede o tamanho máximo.");
  const nodes = Array.isArray(raw.nodes) ? raw.nodes.slice(0, 400) : [];
  const edges = Array.isArray(raw.edges) ? raw.edges.slice(0, 800) : [];
  const normNodes = nodes.map((n, i) => ({
    id: String(n.id || `n${i}`).slice(0, 48),
    type: ["text", "file", "link", "group"].includes(n.type) ? n.type : "text",
    x: Number(n.x) || 0,
    y: Number(n.y) || 0,
    width: Math.min(2000, Math.max(1, Number(n.width) || 120)),
    height: Math.min(2000, Math.max(1, Number(n.height) || 60)),
    text: String(n.text || "").slice(0, 4000),
    file: String(n.file || "").slice(0, 200),
  }));
  return { nodes: normNodes, edges: edges.map((e, i) => ({ id: String(e.id || `e${i}`), fromNode: String(e.fromNode || ""), toNode: String(e.toNode || "") })) };
}

/**
 * Converte um arquivo `.canvas` em nota só do Mestre, com o segredo dos cartões no campo do segredo. O segredo sai antes
 * do corte de tamanho de cada cartão, que poderia levar embora o `%%` que o fecha.
 * @param {string} json Conteúdo do `.canvas`.
 * @param {string} title Nome da nota.
 * @param {Record<string, object>} [notesById={}] Notas guardadas: a do mesmo nome troca só o quadro e fica com o texto, o segredo, o alfinete e a pasta.
 * @returns {{ note: object, moved: boolean }} `NoteDoc` normalizado, e se parte do texto foi para o segredo.
 */
export function readCanvasFile(json, title, notesById = {}) {
  const raw = JSON.parse(json);
  parseObsidianCanvas(raw);
  const { canvasJson, gmSecretMarkdown } = splitCanvasSecrets(raw);
  const note = createNoteDoc({ title, folder: "Pistas", canvasJson: parseObsidianCanvas(canvasJson), gmSecretMarkdown, visibility: "gm_only" });
  const saved = savedOf(notesById, note.id);
  if (!saved) return { note, moved: Boolean(gmSecretMarkdown) };
  const secret = mergeSecrets(mergeSecrets(saved.gmSecretMarkdown, savedBoard(saved).gmSecretMarkdown), gmSecretMarkdown);
  return { note: createNoteDoc({ ...saved, canvasJson: note.canvasJson, gmSecretMarkdown: secret, visibility: "gm_only" }), moved: Boolean(gmSecretMarkdown) };
}

/**
 * Projeta nós de texto do Canvas para quadro de investigação na UI.
 * @param {object} canvas `{ nodes, edges }`.
 * @returns {Array<{ id: string, label: string, x: number, y: number }>}
 */
export function canvasToInvestigationBoard(canvas) {
  const parsed = canvas?.nodes ? canvas : parseObsidianCanvas(canvas);
  return parsed.nodes
    .filter((n) => n.type === "text" && n.text.trim())
    .map((n) => ({ id: n.id, label: n.text.trim().slice(0, 120), x: n.x, y: n.y }));
}

/**
 * Serializa `canvasJson` de uma nota para arquivo `.canvas`.
 * @param {object} note `NoteDoc`.
 * @returns {string|null} JSON formatado.
 */
export function exportNoteCanvas(note) {
  if (!note?.canvasJson) return null;
  return `${JSON.stringify(note.canvasJson, null, 2)}\n`;
}

/**
 * Exporta a crônica com carimbo `data_mundo` do calendário de campanha.
 * @param {object} campaign `CampaignDoc`.
 * @param {{ includePrivate?: boolean }} [opts={}] Se inclui rolagens privadas.
 * @returns {string} Markdown da sessão.
 */
export function chronicleToMarkdown(campaign, { includePrivate = false } = {}) {
  const dateIso = new Date(campaign?.updatedAt || Date.now()).toISOString().slice(0, 10);
  const worldDate = formatInWorldDate(campaign?.calendar);
  const sheetLinks = Object.values(campaign?.sheetsById || {})
    .map((s) => `[[${s.attributes_lww?.name || s.character_id}]]`)
    .join(", ");
  const entries = (campaign?.chronicle || []).filter((e) => includePrivate || e.visibility === "public" || !e.visibility);
  const lines = [
    "---",
    "tipo: sessao",
    `campanha: ${yamlStr(campaign?.name || "Campanha")}`,
    `data: ${dateIso}`,
    `data_mundo: ${yamlStr(worldDate)}`,
    "---",
    "",
    `# Crônica — ${campaign?.name || "Campanha"} (${worldDate})`,
    "",
    sheetLinks ? `Personagens: ${sheetLinks}` : "",
    "",
    ...entries.map((e) => `- **${e.speaker}** *(${e.badge})*: ${e.text}`),
  ];
  return `${lines.filter((l, i, arr) => l !== "" || arr[i - 1] !== "").join("\n").trim()}\n`;
}
