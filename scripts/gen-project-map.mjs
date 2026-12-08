#!/usr/bin/env node
/**
 * @file Mapa do projeto em Markdown (~20–30 mil tokens) para dar a quem chega a visão do conjunto sem ler o código todo.
 *
 * Lê `client/js` do SHA atual e escreve: o grafo de `import`/`export` por módulo (agrupado por pasta), as rotas
 * `#/...`, as flags `vox.lab.*` e as fronteiras críticas (IndexedDB, `sw.js`/`SHELL_ASSETS`, `assertTableWrite`,
 * `dispatchCampaignOp`, canais de relay e de fio). Roda em menos de 2 s e a saída é determinística para o mesmo
 * conteúdo. A saída nunca é versionada: gere quando precisar.
 *
 * Uso: `npm run map` (stdout) · `npm run map -- --out <arquivo>` (arquivo).
 */

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import * as espree from "espree";
import { layerOf } from "./layers-lib.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = path.join(HERE, "..");
/** Teto do mapa em caracteres (~4 caracteres por token ≈ 27 mil tokens). */
const DEFAULT_BUDGET_CHARS = 110000;
/** Passos de detalhe, do mais para o menos: máximo de exports e de imports listados por módulo. */
const DETAIL_STEPS = [
  { exports: 8, imports: 14 },
  { exports: 5, imports: 10 },
  { exports: 3, imports: 6 },
  { exports: 0, imports: 4 },
  { exports: 0, imports: 0 },
];
const FLAG_RE = /vox\.lab\.[a-z0-9]+(?:[.-][a-z0-9]+)*/g;
const ROUTE_LITERAL_RE = /["'`]#\/([a-zA-Z0-9_-]*)/g;
const DB_NAME_RE = /(?:\b[A-Z_]*DB_NAME\s*=|indexedDB\.open\()\s*["']([^"']+)["']/g;
const CHANNEL_RE = /\b[A-Z_]*(?:CHANNEL|LABEL|PROTOCOL|SIGNAL)[A-Z_]*\s*=\s*["'](vox-[^"']+)["']|createDataChannel\(\s*["']([^"']+)["']/g;
const DYNAMIC_IMPORT_RE = /\bimport\(\s*["']([^"']+)["']\s*\)/g;

/**
 * Lista recursivamente os `.js` sob `dir`, em ordem alfabética estável.
 * @param {string} dir Diretório de busca.
 * @returns {string[]} caminhos absolutos.
 */
function listJs(dir) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...listJs(full));
    else if (ent.name.endsWith(".js")) out.push(full);
  }
  return out;
}

/**
 * Nomes exportados por uma declaração `export`.
 * @param {object} node Nó `ExportNamedDeclaration`.
 * @returns {string[]}
 */
function namedExports(node) {
  const d = node.declaration;
  if (d?.id) return [d.id.name];
  if (d?.declarations) return d.declarations.map((x) => x.id?.name).filter(Boolean);
  return node.specifiers.map((s) => s.exported.name ?? s.exported.value);
}

/**
 * Resolve um especificador relativo para o caminho relativo a `client/js`; `null` se for pacote ou sair da pasta.
 * @param {string} fromRel Módulo que importa.
 * @param {string} spec Especificador do import.
 * @returns {string|null}
 */
function resolveRel(fromRel, spec) {
  if (!spec.startsWith(".")) return null;
  const joined = path.posix.normalize(path.posix.join(path.posix.dirname(fromRel), spec));
  return joined.startsWith("../") ? null : joined;
}

/**
 * Lê o código de um módulo e devolve seus imports (resolvidos, sem repetição) e exports, em ordem de aparição.
 * @param {string} rel Caminho do módulo relativo a `client/js`.
 * @param {string} code Código-fonte.
 * @returns {{imports: string[], exports: string[]}} Se o código não é analisável, devolve listas vazias.
 */
export function scanModule(rel, code) {
  const imports = new Set();
  const exportsList = [];
  const add = (src) => {
    const to = src ? resolveRel(rel, src) : null;
    if (to) imports.add(to);
  };
  let body = [];
  try {
    body = espree.parse(code, { ecmaVersion: "latest", sourceType: "module" }).body;
  } catch {
    return { imports: [], exports: [] };
  }
  for (const node of body) {
    if (node.type === "ImportDeclaration") add(node.source.value);
    else if (node.type === "ExportAllDeclaration") {
      add(node.source.value);
      exportsList.push("*");
    } else if (node.type === "ExportNamedDeclaration") {
      add(node.source?.value);
      exportsList.push(...namedExports(node));
    } else if (node.type === "ExportDefaultDeclaration") exportsList.push("default");
  }
  for (const m of code.matchAll(DYNAMIC_IMPORT_RE)) add(m[1]);
  return { imports: [...imports], exports: exportsList };
}

/**
 * Quem define e quem usa um símbolo (por palavra inteira no código).
 * @param {Map<string, {code: string}>} modules Módulos por caminho relativo.
 * @param {string} name Nome do símbolo.
 * @returns {{definedIn: string[], usedBy: string[]}}
 */
export function scanSymbolBoundary(modules, name) {
  const word = new RegExp(`\\b${name}\\b`);
  const def = new RegExp(`export\\s+(?:async\\s+)?(?:function\\*?|const|let|class)\\s+${name}\\b`);
  const definedIn = [];
  const usedBy = [];
  for (const [rel, { code }] of modules) {
    if (!word.test(code)) continue;
    (def.test(code) ? definedIn : usedBy).push(rel);
  }
  return { definedIn, usedBy };
}

/**
 * Lê todos os módulos de `client/js` e acrescenta imports e exports.
 * @param {string} root Raiz do repositório.
 * @returns {Map<string, {code: string, imports: string[], exports: string[]}>}
 */
function loadModules(root) {
  const base = path.join(root, "client", "js");
  const modules = new Map();
  for (const abs of listJs(base)) {
    const rel = path.relative(base, abs).replaceAll("\\", "/");
    const code = fs.readFileSync(abs, "utf8");
    modules.set(rel, { code, ...scanModule(rel, code) });
  }
  return modules;
}

/**
 * Nome curto de um módulo para listas: sem `.js`; com a pasta quando é de outra pasta.
 * @param {string} from Módulo de origem.
 * @param {string} to Módulo de destino.
 * @returns {string}
 */
function shortName(from, to) {
  const noExt = to.replace(/\.js$/, "");
  return path.posix.dirname(from) === path.posix.dirname(to) ? path.posix.basename(noExt) : noExt;
}

/**
 * Lista com corte: mostra até `max` itens e diz quantos ficaram de fora.
 * @param {string[]} items Itens.
 * @param {number} max Máximo mostrado.
 * @returns {string}
 */
function cut(items, max) {
  if (!items.length) return "—";
  if (items.length <= max) return items.join(", ");
  return `${items.slice(0, max).join(", ")} +${items.length - max}`;
}

/**
 * Seção do grafo: um bloco por pasta, uma linha por módulo.
 * @param {Map<string, object>} modules Módulos carregados.
 * @param {{exports: number, imports: number}} step Detalhe.
 * @param {Map<string, number>} fanIn Quantos módulos importam cada um.
 * @returns {string}
 */
function graphSection(modules, step, fanIn) {
  const groups = new Map();
  for (const rel of modules.keys()) {
    const dir = path.posix.dirname(rel) === "." ? "(raiz)" : `${path.posix.dirname(rel)}/`;
    if (!groups.has(dir)) groups.set(dir, []);
    groups.get(dir).push(rel);
  }
  const lines = ["## Grafo de módulos", "", "Formato: `módulo` ←entradas · exports → imports (`+N` = cortado). Camada pelo ADR-035.", ""];
  for (const [dir, rels] of groups) {
    lines.push(`### ${dir} (${layerOf(rels[0])}, ${rels.length})`);
    for (const rel of rels) lines.push(moduleLine(rel, modules.get(rel), step, fanIn.get(rel) || 0));
    lines.push("");
  }
  return lines.join("\n");
}

/**
 * Linha de um módulo no grafo.
 * @param {string} rel Caminho do módulo.
 * @param {{exports: string[], imports: string[]}} info Dados do módulo.
 * @param {{exports: number, imports: number}} step Detalhe.
 * @param {number} fan Entradas.
 * @returns {string}
 */
function moduleLine(rel, info, step, fan) {
  const parts = [`- \`${path.posix.basename(rel, ".js")}\``];
  if (fan) parts.push(`←${fan}`);
  if (step.exports && info.exports.length) parts.push(`· ${cut(info.exports, step.exports)}`);
  if (step.imports && info.imports.length) {
    parts.push(`→ ${cut(info.imports.map((to) => shortName(rel, to)), step.imports)}`);
  }
  return parts.join(" ");
}

/**
 * Quantos módulos importam cada módulo.
 * @param {Map<string, {imports: string[]}>} modules Módulos.
 * @returns {Map<string, number>}
 */
function fanInOf(modules) {
  const fan = new Map();
  for (const { imports } of modules.values()) for (const to of imports) fan.set(to, (fan.get(to) || 0) + 1);
  return fan;
}

/**
 * Resumo: totais, módulos mais importados e arestas entre pastas de topo.
 * @param {Map<string, {imports: string[]}>} modules Módulos.
 * @param {Map<string, number>} fanIn Entradas por módulo.
 * @returns {string}
 */
function summarySection(modules, fanIn) {
  const top = [...fanIn].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 15);
  const edges = new Map();
  const topDir = (rel) => (rel.includes("/") ? `${rel.split("/")[0]}/` : "(raiz)");
  for (const [rel, { imports }] of modules) {
    for (const to of imports) {
      const key = `${topDir(rel)} → ${topDir(to)}`;
      if (topDir(rel) !== topDir(to)) edges.set(key, (edges.get(key) || 0) + 1);
    }
  }
  const edgeList = [...edges].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 20);
  return [
    "## Resumo",
    "",
    `${modules.size} módulos em \`client/js\`. Mais importados: ${top.map(([m, n]) => `\`${m}\` (${n})`).join(", ")}.`,
    "",
    `Arestas entre pastas de topo (maiores): ${edgeList.map(([k, n]) => `${k} (${n})`).join("; ")}.`,
    "",
  ].join("\n");
}

/**
 * Seção de rotas: nomes de `route-parse.js` e primeiros segmentos de `#/...` usados no código.
 * @param {Map<string, {code: string}>} modules Módulos.
 * @returns {string}
 */
function routesSection(modules) {
  const names = new Set();
  const parse = modules.get("app/route-parse.js")?.code || "";
  for (const m of parse.matchAll(/\bname:\s*"([a-z0-9-]+)"/g)) names.add(m[1]);
  const heads = new Map();
  for (const { code } of modules.values()) {
    for (const m of code.matchAll(ROUTE_LITERAL_RE)) heads.set(m[1], (heads.get(m[1]) || 0) + 1);
  }
  const headList = [...heads].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([h, n]) => `\`#/${h}\` (${n})`);
  return [
    "## Rotas",
    "",
    "Interpretadas em `app/route-parse.js` (`parseRoute`); montadas em `app/route.js`.",
    "",
    `Nomes de rota: ${[...names].sort().map((n) => `\`${n}\``).join(", ")}.`,
    "",
    `Primeiro segmento \`#/…\` citado no código (usos): ${headList.join(", ")}.`,
    "",
  ].join("\n");
}

/**
 * Seção de flags `vox.lab.*` com os módulos que as citam.
 * @param {Map<string, {code: string}>} modules Módulos.
 * @returns {string}
 */
function flagsSection(modules) {
  const flags = new Map();
  for (const [rel, { code }] of modules) {
    for (const f of new Set(code.match(FLAG_RE) || [])) {
      if (!flags.has(f)) flags.set(f, []);
      flags.get(f).push(rel);
    }
  }
  const lines = ["## Flags de laboratório", "", "`localStorage` `vox.lab.*` (ligadas pelo usuário; laboratório fica atrás delas)."];
  for (const f of [...flags.keys()].sort()) lines.push(`- \`${f}\` — ${cut(flags.get(f), 4)}`);
  return [...lines, ""].join("\n");
}

/**
 * Valores únicos capturados por uma expressão regular em todos os módulos, com os módulos que os contêm.
 * @param {Map<string, {code: string}>} modules Módulos.
 * @param {RegExp} re Expressão global com um grupo.
 * @returns {Map<string, string[]>}
 */
function collect(modules, re) {
  const found = new Map();
  for (const [rel, { code }] of modules) {
    for (const m of code.matchAll(re)) {
      const key = m[1] ?? m[2];
      if (!found.has(key)) found.set(key, new Set());
      found.get(key).add(rel);
    }
  }
  return new Map([...found].sort().map(([k, v]) => [k, [...v]]));
}

/**
 * Linhas do bloco sobre `sw.js`: cache e quantidade de arquivos do shell (lê, nunca altera).
 * @param {string} root Raiz do repositório.
 * @returns {string[]}
 */
function swLines(root) {
  const file = path.join(root, "client", "sw.js");
  if (!fs.existsSync(file)) return ["- `client/sw.js`: ausente nesta árvore."];
  const code = fs.readFileSync(file, "utf8");
  const cache = /const CACHE_NAME\s*=\s*"([^"]+)"/.exec(code)?.[1] ?? "?";
  const block = /const SHELL_ASSETS\s*=\s*\[([\s\S]*?)\];/.exec(code)?.[1] ?? "";
  const count = (block.match(/"[^"]+"/g) || []).length;
  return [
    `- \`client/sw.js\`: \`CACHE_NAME\` = \`${cache}\`; \`SHELL_ASSETS\` com ${count} arquivos (precache do boot offline; fechamento por \`scripts/sync-shell-assets.mjs\`).`,
    "  Sem WebRTC no service worker; módulo fora do `SHELL_ASSETS` não abre offline.",
  ];
}

/**
 * Linhas de um símbolo de fronteira: onde é definido e quem o usa.
 * @param {Map<string, {code: string}>} modules Módulos.
 * @param {string} name Nome do símbolo.
 * @returns {string}
 */
function symbolLine(modules, name) {
  const { definedIn, usedBy } = scanSymbolBoundary(modules, name);
  return `- \`${name}\`: definido em ${definedIn.map((m) => `\`${m}\``).join(", ") || "—"}; usado por ${usedBy.length}: ${cut(usedBy, 12)}.`;
}

/**
 * Linhas do bloco de canais de rede: rótulos de protocolo, módulos de socket/WebRTC, fio e relay Python.
 * @param {Map<string, {code: string}>} modules Módulos.
 * @param {string} root Raiz do repositório.
 * @returns {string[]}
 */
function networkLines(modules, root) {
  const net = [...modules]
    .filter(([, { code }]) => /\bnew WebSocket\b|RTCPeerConnection|createDataChannel/.test(code))
    .map(([rel]) => rel);
  const channels = [...collect(modules, CHANNEL_RE)].map(([n, mods]) => `\`${n}\` (${cut(mods, 3)})`);
  const wire = [...modules.keys()].filter((rel) => /wire|transport|signaling/.test(path.posix.basename(rel)));
  const relay = fs.existsSync(path.join(root, "relay"))
    ? fs.readdirSync(path.join(root, "relay")).filter((f) => f.endsWith(".py") && !f.startsWith("test_")).sort()
    : [];
  return [
    "### Canais de rede (relay e fio)",
    `- Rótulos de canal/protocolo: ${channels.join(", ") || "—"}.`,
    `- Módulos com WebSocket/WebRTC: ${cut(net, 12)}.`,
    `- Módulos de fio/transporte/sinalização: ${cut(wire, 16)}.`,
    `- Relay Python (\`relay/\`): ${relay.map((f) => `\`${f}\``).join(", ") || "—"}.`,
    "",
  ];
}

/**
 * Seção das fronteiras críticas.
 * @param {Map<string, {code: string}>} modules Módulos.
 * @param {string} root Raiz do repositório.
 * @returns {string}
 */
function boundariesSection(modules, root) {
  const idb = [...modules].filter(([, { code }]) => /\bindexedDB\b/.test(code)).map(([rel]) => rel);
  const dbs = [...collect(modules, DB_NAME_RE)].map(([n, mods]) => `\`${n}\` (${cut(mods, 2)})`);
  return [
    "## Fronteiras críticas",
    "",
    "### IndexedDB",
    `- Bancos nomeados: ${dbs.join(", ") || "—"}.`,
    `- Módulos que tocam \`indexedDB\`: ${cut(idb, 12)}.`,
    "",
    "### Service worker",
    ...swLines(root),
    "",
    "### Escrita de mesa e campanha",
    symbolLine(modules, "assertTableWrite"),
    symbolLine(modules, "dispatchCampaignOp"),
    "",
    ...networkLines(modules, root),
    "",
  ].join("\n");
}

/**
 * SHA curto do HEAD, ou "desconhecido" fora de um repositório git.
 * @param {string} root Raiz do repositório.
 * @returns {string}
 */
function currentSha(root) {
  try {
    return execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return "desconhecido";
  }
}

/**
 * Gera o mapa do projeto em Markdown. Se passar do orçamento, reduz o detalhe do grafo (exports, depois imports).
 * @param {object} [options={}] Opções.
 * @param {string} [options.root] Raiz do repositório (padrão: a deste script).
 * @param {string} [options.sha] SHA a registrar (padrão: `git rev-parse --short HEAD`).
 * @param {number} [options.budgetChars=110000] Teto em caracteres.
 * @returns {string} Markdown.
 */
export function buildProjectMap({ root = DEFAULT_ROOT, sha = currentSha(root), budgetChars = DEFAULT_BUDGET_CHARS } = {}) {
  const modules = loadModules(root);
  const fanIn = fanInOf(modules);
  const head = `# Mapa do projeto — Vox @ ${sha}\n\nGerado por \`npm run map\` (\`scripts/gen-project-map.mjs\`); não é versionado.\n`;
  const tail = [routesSection(modules), flagsSection(modules), boundariesSection(modules, root)];
  let out = "";
  for (const step of DETAIL_STEPS) {
    out = [head, summarySection(modules, fanIn), graphSection(modules, step, fanIn), ...tail].join("\n");
    if (out.length <= budgetChars) return out;
  }
  return `${out.slice(0, budgetChars - 1)}\n`;
}

/**
 * Ponto de entrada: `--out <arquivo>` grava em arquivo; sem ele, escreve em stdout.
 * @param {string[]} argv Argumentos (sem `node` e o script).
 * @returns {number} Código de saída.
 */
export function main(argv) {
  const i = argv.indexOf("--out");
  if (i !== -1 && !argv[i + 1]) {
    process.stderr.write("--out exige um caminho de arquivo\n");
    return 2;
  }
  const md = buildProjectMap();
  if (i === -1) process.stdout.write(md);
  else fs.writeFileSync(path.resolve(argv[i + 1]), md);
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
