#!/usr/bin/env node
/**
 * @file Verificador CLI independente da apuração de deliberações (RS-05).
 * Implementa `docs/specs/deliberacao-v0.md` sem importar nenhum módulo de `client/`:
 * apura o log, exporta recibo com SHA-256 canônico e reprova adulteração de 1 byte.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildSignatureVerifier } from "./deliberation-signatures.mjs";

/** Versão do esquema do recibo exportado. */
export const SCHEMA_VERSION = "vox-deliberation-receipt-v0";

const CHOICE_MAP = Object.freeze({
  yes: "yes", sim: "yes", aprovar: "yes",
  no: "no", "não": "no", nao: "no", rejeitar: "no",
  abstain: "abstain", abster: "abstain", "abstenção": "abstain", abstencao: "abstain",
});

/**
 * Converte um valor em forma canônica com chaves de objeto ordenadas por UTF-16.
 * @param {*} value Valor arbitrário serializável em JSON.
 * @returns {*} Estrutura normalizada.
 */
function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === "object") {
    const out = {};
    for (const k of Object.keys(value).sort()) out[k] = canonicalize(value[k]);
    return out;
  }
  return value;
}

/**
 * Serializa um valor em JSON canônico determinístico.
 * @param {*} value Objeto ou valor.
 * @returns {string} JSON com chaves ordenadas.
 */
export function canonicalJson(value) {
  return JSON.stringify(canonicalize(value));
}

/**
 * Calcula o resumo SHA-256 em hexadecimal minúsculo.
 * @param {string} text Texto UTF-8.
 * @returns {string} Digest SHA-256 de 64 caracteres hex.
 */
export function sha256Hex(text) {
  return crypto.createHash("sha256").update(text, "utf8").digest("hex");
}

/**
 * Normaliza uma escolha de voto (`yes`, `no`, `abstain` ou sinônimos PT-BR).
 * @param {*} raw Escolha bruta.
 * @returns {string} Escolha canônica ou `""` se desconhecida.
 */
export function normalizeChoice(raw) {
  if (typeof raw !== "string") return "";
  const key = raw.trim().toLowerCase();
  return Object.hasOwn(CHOICE_MAP, key) ? CHOICE_MAP[key] : "";
}

/** Comparação total binária `(ts, id)` sem localidade. */
function compareOrder(a, b) {
  if (a.ts !== b.ts) return a.ts < b.ts ? -1 : 1;
  if (a.id !== b.id) return a.id < b.id ? -1 : 1;
  return 0;
}

/** Valida janela da proposta: `createdAt` finito e `closesAt > max(0, createdAt)`. */
function readWindow(proposal) {
  const createdAt = Number(proposal?.createdAt ?? proposal?.ts);
  const closesAt = proposal?.closesAt;
  const ok = Number.isFinite(createdAt) && typeof closesAt === "number" && Number.isFinite(closesAt) && closesAt > 0 && closesAt > createdAt;
  return ok ? { valid: true, createdAt, closesAt } : { valid: false, createdAt: 0, closesAt: 0 };
}

/** Constrói mapa autor → menor `ts` entre adesões válidas e assinadas. */
function buildEarliestMembers(memberships, verify) {
  const map = new Map();
  for (const m of memberships) {
    const author = typeof m?.author === "string" ? m.author : "";
    const ts = Number(m?.ts ?? m?.createdAt);
    if (!author || !Number.isFinite(ts) || ts < 0 || verify(m, "membership") !== true) continue;
    if (!map.has(author) || ts < map.get(author)) map.set(author, ts);
  }
  return map;
}

/** Extrai e valida forma, escolha e assinatura de um voto; devolve `null` se deve ser ignorado. */
function parseSignedVote(v, ctx) {
  if (!v || typeof v !== "object" || v.proposalId !== ctx.proposalId) return null;
  const author = typeof v.author === "string" ? v.author : "";
  const id = typeof v.id === "string" ? v.id : "";
  const ts = typeof v.ts === "number" && Number.isFinite(v.ts) && v.ts >= 0 ? v.ts : -1;
  const choice = normalizeChoice(v.choice);
  if (!author || !id || ts < 0 || !choice || ctx.verify(v, "vote") !== true) return null;
  return { id, author, choice, ts };
}

/** Classifica um voto bruto segundo a ordem da spec (`deliberacao-v0.md` §4). */
function classifyVote(v, ctx) {
  const item = parseSignedVote(v, ctx);
  if (!item) return { status: "skip" };
  if (!ctx.members.has(item.author)) return { status: "ineligible", detail: { ...item, eligible: false, reason: "não é membro" } };
  if (ctx.members.get(item.author) > ctx.createdAt) return { status: "ineligible", detail: { ...item, eligible: false, reason: "adesão posterior ao corte" } };
  if (item.ts < ctx.createdAt) return { status: "before_open", detail: { ...item, eligible: false, reason: "antes da abertura" } };
  return item.ts > ctx.closesAt ? { status: "late", item } : { status: "valid", item };
}

/** Percorre todos os votos separando válidos, tardios e detalhes de inelegibilidade. */
function partitionVotes(votes, ctx) {
  const valid = [];
  const lateVotes = [];
  const votesDetail = [];
  for (const v of votes) {
    const res = classifyVote(v, ctx);
    if (res.status === "valid") valid.push(res.item);
    else if (res.status === "late") lateVotes.push(res.item);
    else if (res.detail) votesDetail.push(res.detail);
  }
  return { valid, lateVotes: lateVotes.sort(compareOrder), votesDetail };
}

/** Soma escolhas entre os votos vencedores (1 por chave). */
function countWinners(winners) {
  const counts = { yes: 0, no: 0, abstain: 0 };
  for (const w of winners) counts[w.choice] += 1;
  return counts;
}

/** Mantém apenas o voto de maior `(ts, id)` por autor. */
function pickLatestByAuthor(validItems) {
  const byAuthor = new Map();
  for (const item of validItems) {
    const prev = byAuthor.get(item.author);
    if (!prev || compareOrder(item, prev) > 0) byAuthor.set(item.author, item);
  }
  return [...byAuthor.values()].sort(compareOrder);
}

/**
 * O que o `logHash` cobre: o registro apurado, sem o envelope de quem exportou (`exportedAt` e `omitted`),
 * para dois aparelhos com o mesmo registro darem o mesmo resultado.
 * @param {object} bundle Pacote lido.
 * @returns {object} Pacote sem os campos de envelope.
 */
function logOf(bundle) {
  if (!bundle || typeof bundle !== "object" || Array.isArray(bundle)) return bundle;
  const { exportedAt: _at, omitted: _omitted, ...log } = bundle;
  return log;
}

/** Resolve o estado da proposta e a marca `provisional` em `now`. */
function resolveState(counts, closesAt, minQuorumRaw, now) {
  if (now < closesAt) return { state: "open", provisional: false };
  const q = Number.isFinite(Number(minQuorumRaw)) && Number(minQuorumRaw) >= 1 ? Number(minQuorumRaw) : 1;
  const total = counts.yes + counts.no + counts.abstain;
  const decisive = counts.yes + counts.no;
  if (total < q || decisive < Math.ceil(q / 2)) return { state: "expired", provisional: true };
  return { state: counts.yes > counts.no ? "merged" : "rejected", provisional: true };
}

/** Recibo padrão para proposta com prazo inválido. */
function invalidReceipt(bundle, now, signatureMode, reason = "") {
  const logHash = sha256Hex(canonicalJson(logOf(bundle)));
  const core = {
    schemaVersion: SCHEMA_VERSION, proposalId: bundle?.proposal?.id ?? "", now, signatureMode,
    counts: { yes: 0, no: 0, abstain: 0 }, state: "invalid", provisional: false,
    winners: [], lateVotes: [], votesDetail: [], logHash,
    ...(reason ? { reason } : {}),
  };
  return { ...core, resultHash: sha256Hex(canonicalJson(core)), bundle };
}

/**
 * Executa a apuração independente de um bundle `{ proposal, votes, memberships }` e gera recibo SHA-256.
 * @param {{proposal: object, votes?: object[], memberships?: object[]}} bundle Registro exportado.
 * @param {{now?: number, verify?: (item: object) => boolean, signatureMode?: string, requireSignedProposal?: boolean}} [options={}] Relógio, verificador de assinatura, rótulo do modo gravado no recibo e exigência de proposta com assinatura válida.
 * @returns {object} Recibo completo com `counts`, `state`, `provisional`, `logHash`, `resultHash` e `bundle`.
 */
export function verifyDeliberation(bundle, options = {}) {
  const now = Number.isFinite(options.now) ? options.now : Number(bundle?.now ?? 0);
  const hasCustom = typeof options.verify === "function";
  const verify = hasCustom ? options.verify : (item) => typeof item?.sig === "string" && item.sig.trim().length > 0;
  const signatureMode = options.signatureMode ?? (hasCustom ? "custom_verifier" : "structural_only");
  const win = readWindow(bundle?.proposal);
  if (options.requireSignedProposal && verify(bundle?.proposal, "proposal") !== true) {
    return invalidReceipt(bundle, now, signatureMode, "proposta sem assinatura válida: prazo e quórum não são confiáveis");
  }
  if (!win.valid) return invalidReceipt(bundle, now, signatureMode);
  const ctx = {
    proposalId: bundle.proposal.id, createdAt: win.createdAt, closesAt: win.closesAt,
    members: buildEarliestMembers(bundle.memberships ?? [], verify), verify,
  };
  const { valid, lateVotes, votesDetail } = partitionVotes(bundle.votes ?? [], ctx);
  const winners = pickLatestByAuthor(valid);
  const counts = countWinners(winners);
  const { state, provisional } = resolveState(counts, win.closesAt, bundle.proposal.minQuorum, now);
  const sortedDetail = [...winners.map((w) => ({ ...w, eligible: true, reason: "" })), ...votesDetail].sort(compareOrder);
  const core = {
    schemaVersion: SCHEMA_VERSION, proposalId: bundle.proposal.id, now, signatureMode,
    counts, state, provisional, winners, lateVotes, votesDetail: sortedDetail,
    logHash: sha256Hex(canonicalJson(logOf(bundle))),
  };
  return { ...core, resultHash: sha256Hex(canonicalJson(core)), bundle };
}

/** Extrai o núcleo canônico declarado num recibo para checar adulteração de campos do resultado. */
function extractClaimedCore(receipt) {
  return {
    schemaVersion: receipt.schemaVersion, proposalId: receipt.proposalId, now: receipt.now,
    signatureMode: receipt.signatureMode, counts: receipt.counts, state: receipt.state,
    provisional: receipt.provisional, winners: receipt.winners, lateVotes: receipt.lateVotes,
    votesDetail: receipt.votesDetail, logHash: receipt.logHash,
    ...(receipt.reason ? { reason: receipt.reason } : {}),
  };
}

/**
 * Reapura o `bundle` embutido num recibo e confere se os campos declarados, `logHash` e `resultHash` batem bit a bit.
 * @param {object} receipt Recibo gerado por `verifyDeliberation`.
 * @param {{verify?: (item: object, kind?: string) => boolean, signatureMode?: string, requireSignedProposal?: boolean}} [options={}] Verificador de assinatura opcional, modo gravado e exigência de proposta assinada.
 * @returns {{ok: boolean, errors: string[], recomputed: object|null}} Resultado da verificação de integridade.
 */
export function verifyReceipt(receipt, options = {}) {
  if (!receipt || typeof receipt !== "object" || !receipt.bundle) {
    return { ok: false, errors: ["recibo sem bundle"], recomputed: null };
  }
  const recomputed = verifyDeliberation(receipt.bundle, { now: receipt.now, verify: options.verify, signatureMode: options.signatureMode, requireSignedProposal: options.requireSignedProposal });
  const claimedHash = sha256Hex(canonicalJson(extractClaimedCore(receipt)));
  const errors = [];
  if (claimedHash !== receipt.resultHash) errors.push("campos do resultado divergem de resultHash (recibo adulterado)");
  if (recomputed.logHash !== receipt.logHash) errors.push("logHash divergente (log adulterado)");
  if (recomputed.resultHash !== receipt.resultHash) errors.push("resultHash divergente da reapuração do log");
  return { ok: errors.length === 0, errors, recomputed };
}

/**
 * Primeiro argumento que não é opção nem valor de `--now`/`--out`.
 * @param {string[]} argv Argumentos.
 * @returns {string|undefined} Caminho do arquivo de entrada.
 */
function positionalArg(argv) {
  return argv.find((a, i) => !a.startsWith("--") && !["--now", "--out"].includes(argv[i - 1]));
}

/**
 * Avisa quando o pacote deixou itens de fora: o efeito é a pessoa aparecer como "não é membro" aqui.
 * @param {{omitted?: {votes?: number, memberships?: number}}} bundle Pacote lido.
 * @returns {void}
 */
function warnOmitted(bundle) {
  const o = bundle?.omitted;
  if (!o || !(o.votes > 0 || o.memberships > 0)) return;
  console.error(`aviso: o pacote deixou de fora ${o.votes ?? 0} voto(s) e ${o.memberships ?? 0} adesão(ões) sem assinatura conferível (por exemplo, a adesão do fundador de comunidade antiga). Quem depende delas aparece como "não é membro" nesta apuração, e a tela do app pode contar diferente.`);
}

/**
 * Ponto de entrada CLI: apura um bundle (`<bundle.json> [--now <ms>] [--out <file>]`) ou valida recibo (`--verify <receipt.json>`).
 * @param {string[]} [argv=[]] Argumentos de linha de comando.
 * @param {{verify?: (item: object, kind?: string) => boolean, signatureMode?: string, requireSignedProposal?: boolean}} [deps={}] Conferência de assinatura já preparada (ver `runCli`).
 * @returns {number} Código de saída (0 = válido, 1 = adulterado/inválido, 2 = uso incorreto).
 */
export function main(argv = [], deps = {}) {
  const verifyIdx = argv.indexOf("--verify");
  if (verifyIdx !== -1 && argv[verifyIdx + 1]) {
    const receipt = JSON.parse(fs.readFileSync(argv[verifyIdx + 1], "utf8"));
    const check = verifyReceipt(receipt, deps);
    console.log(JSON.stringify({ ok: check.ok, errors: check.errors, resultHash: check.recomputed?.resultHash }, null, 2));
    return check.ok ? 0 : 1;
  }
  const inputPath = positionalArg(argv);
  if (!inputPath) {
    console.error("Uso: node scripts/verify-deliberation.mjs <bundle.json> [--now <ms>] [--out <recibo.json>] [--signatures] | --verify <recibo.json> [--signatures]");
    return 2;
  }
  const nowIdx = argv.indexOf("--now");
  const outIdx = argv.indexOf("--out");
  const bundle = JSON.parse(fs.readFileSync(inputPath, "utf8"));
  warnOmitted(bundle);
  const receipt = verifyDeliberation(bundle, { now: nowIdx !== -1 ? Number(argv[nowIdx + 1]) : undefined, ...deps });
  const json = `${JSON.stringify(receipt, null, 2)}\n`;
  if (outIdx !== -1 && argv[outIdx + 1]) fs.writeFileSync(argv[outIdx + 1], json, "utf8");
  else process.stdout.write(json);
  return 0;
}

/**
 * Entrada da linha de comando. Com `--signatures`, confere de verdade a assinatura ECDSA de cada voto e adesão
 * (modo `ecdsa_p256`) antes de apurar; sem a opção, a assinatura só é conferida na forma.
 * @param {string[]} [argv=[]] Argumentos de linha de comando.
 * @returns {Promise<number>} Código de saída de `main`.
 */
export async function runCli(argv = []) {
  if (!argv.includes("--signatures")) return main(argv);
  const verifyIdx = argv.indexOf("--verify");
  const file = verifyIdx !== -1 ? argv[verifyIdx + 1] : positionalArg(argv);
  if (!file) return main(argv);
  const doc = JSON.parse(fs.readFileSync(file, "utf8"));
  const verify = await buildSignatureVerifier(doc?.bundle ?? doc);
  return main(argv.filter((a) => a !== "--signatures"), { verify, signatureMode: "ecdsa_p256", requireSignedProposal: true });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  process.exit(await runCli(process.argv.slice(2)));
}
