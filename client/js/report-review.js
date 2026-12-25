/**
 * @file PM-69 — "uma denúncia arquiva" (ADR-020 §2.1), lógica pura.
 *
 * Quem denuncia manda ao moderador, por DM cifrada, a denúncia **assinada pela própria conta**
 * (o envelope da DM não autentica o remetente; a assinatura sim). O aparelho do moderador confere
 * a assinatura e as salvaguardas e, se passar, publica a ação assinada `review-hide`
 * ("arquivado, aguardando revisão"). Quem denuncia continua anônimo na malha: a denúncia
 * assinada só existe dentro da DM.
 */

import { findReason, isGraveReason } from "./report.js";

/** Ação de moderação "arquivado, aguardando revisão" (o post some para os outros e fica marcado para autor e moderação). */
export const REVIEW_HIDE_ACTION = "review-hide";
/** Chave do `localStorage` com a fila de casos de denúncia deste aparelho (do moderador). */
export const REVIEW_QUEUE_KEY = "vox-report-review-v1";
/** Prazo de revisão de um arquivamento por denúncia: 48 horas. */
export const REVIEW_DEADLINE_MS = 48 * 60 * 60 * 1000;
/** Máximo de denúncias da mesma pessoa aguardando revisão; acima disso, a denúncia não arquiva sozinha. */
export const MAX_PENDING_PER_REPORTER = 3;
/** Rejeições seguidas que fazem as denúncias da pessoa pararem de arquivar sozinhas. */
export const REJECTED_STREAK_LIMIT = 3;
/** Idade máxima de uma denúncia assinada para ainda ser aceita: 7 dias. */
export const REPORT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
/** Tipo do corpo assinado da denúncia. */
export const SIGNED_REPORT_TYPE = "vox-report";
/** Chave do `localStorage` com as denúncias que esperam a comunidade carregar neste aparelho. */
export const HELD_REPORTS_KEY = "vox-report-waiting-v1";
/** Quantas denúncias em espera uma mesma pessoa pode ter. */
export const MAX_HELD_PER_REPORTER = 5;
const MAX_HELD_REPORTS = 50;
const CLOCK_SKEW_MS = 10 * 60 * 1000;
const MAX_CASES = 300;
/** Casos manuais abertos em 7 dias por pessoa que não é membro ou está bloqueada; acima disso, a denúncia não abre caso. */
export const MAX_MANUAL_WEAK = 3;
/** O mesmo limite para membro da comunidade. */
export const MAX_MANUAL_MEMBER = 10;
const OPEN_STATUSES = new Set(["pending", "manual"]);

/**
 * Corpo da denúncia que quem denuncia assina (sem o texto livre: ele vai só na mensagem).
 * @param {{id?: string, postId?: string, communityId?: string, reason?: string, ts?: number}} report Denúncia montada na tela.
 * @returns {object} Corpo `vox-report` a assinar.
 */
export function buildSignedReportBody(report) {
  return {
    type: SIGNED_REPORT_TYPE,
    reportId: String(report?.id || ""),
    postId: String(report?.postId || ""),
    communityId: String(report?.communityId || ""),
    reason: String(report?.reason || ""),
    ts: Number(report?.ts) || 0,
  };
}

/**
 * Texto e cartão que a DM mostra no fio de quem denuncia e de quem modera.
 * @param {{reason?: string, detail?: string, postId?: string, communityId?: string}} report Denúncia montada na tela.
 * @returns {{text: string, contextCard: object}} Texto com o motivo (e o detalhe, se houver) e o cartão da publicação.
 */
export function buildReportDmMessage(report) {
  const label = findReason(report?.reason)?.label || "publicação";
  const detail = String(report?.detail || "").trim();
  return {
    text: detail ? `Denúncia: ${label}\n${detail}` : `Denúncia: ${label}`,
    contextCard: { type: "topic", id: String(report?.postId || ""), title: `Denúncia: ${label}`, communityId: report?.communityId || "" },
  };
}

/**
 * Carga da DM. `__vox_dm_v2` vem primeiro para o leitor antigo tratar como mensagem com texto e cartão.
 * @param {object} signedReport Denúncia assinada.
 * @param {{text?: string, contextCard?: object|null}} [message] Texto e cartão de `buildReportDmMessage`.
 * @returns {string} JSON da mensagem.
 */
export function serializeReportDm(signedReport, { text = "", contextCard = null } = {}) {
  return JSON.stringify({ __vox_dm_v2: 1, kind: "report", text: String(text), contextCard, report: signedReport });
}

/**
 * Diz se a denúncia assinada tem os campos e o motivo esperados.
 * @param {object} r Denúncia
 * @returns {boolean} `true` se bem formada.
 */
function isWellFormedSignedReport(r) {
  if (!r || typeof r !== "object" || r.type !== SIGNED_REPORT_TYPE) return false;
  if (!r.reportId || !r.postId || !r.communityId || !r.author) return false;
  return Boolean(findReason(r.reason)) && Number(r.ts) > 0;
}

/**
 * Devolve a denúncia assinada contida na DM, ou null se a DM não for uma denúncia bem formada.
 * Não confere a assinatura: isso é `verifySignedReport`.
 * @param {string} raw Texto decifrado da DM.
 * @returns {object|null} Denúncia assinada, ou null.
 */
export function parseReportDm(raw) {
  const str = String(raw ?? "");
  if (!str.startsWith('{"__vox_dm_v2":1')) return null;
  try {
    const parsed = JSON.parse(str);
    if (parsed?.kind !== "report") return null;
    return isWellFormedSignedReport(parsed.report) ? parsed.report : null;
  } catch {
    return null;
  }
}

/**
 * Assinatura válida e data plausível (nem velha demais, nem mais de 10 min no futuro).
 * @param {object} signed Denúncia assinada.
 * @param {{verify: (signed: object) => Promise<boolean>, now?: number}} options Conferência de assinatura e hora atual.
 * @returns {Promise<boolean>} Verdadeiro só se bem formada, na janela de tempo e com assinatura válida.
 */
export async function verifySignedReport(signed, { verify, now = Date.now() } = {}) {
  if (!isWellFormedSignedReport(signed) || typeof verify !== "function") return false;
  const ts = Number(signed.ts);
  if (ts > now + CLOCK_SKEW_MS || now - ts > REPORT_MAX_AGE_MS) return false;
  return Boolean(await verify(signed));
}

/**
 * Casos da fila de revisão guardados neste aparelho (descarta registros sem `reportId` ou `postId`).
 * @param {Storage} [storage] Armazenamento (padrão: `localStorage`).
 * @returns {object[]} Casos, mais novos primeiro; vazio se não houver ou falhar a leitura.
 */
export function listCases(storage = globalThis.localStorage) {
  try {
    const raw = JSON.parse(storage?.getItem(REVIEW_QUEUE_KEY) || "[]");
    return Array.isArray(raw) ? raw.filter((c) => c && c.reportId && c.postId) : [];
  } catch {
    return [];
  }
}

/** Caso de quem não é membro ou está bloqueada. */
const isWeak = (c) => c.weak === true || c.why === "not-member";

/** Ordem de saída no corte da fila: resolvido, depois aberto de não membro ou bloqueada, por último os demais. */
const cutRank = (c) => (!OPEN_STATUSES.has(c.status) ? 0 : isWeak(c) ? 1 : 2);

/**
 * Corta a fila em 300 casos. Em cada grupo saem os mais antigos; a ordem da fila não muda.
 * @param {object[]} cases Casos, mais novos primeiro.
 * @returns {object[]}
 */
function cutCases(cases) {
  if (cases.length <= MAX_CASES) return cases;
  const order = cases.map((c, i) => ({ i, rank: cutRank(c) })).sort((a, b) => b.rank - a.rank || a.i - b.i);
  const kept = new Set(order.slice(0, MAX_CASES).map((o) => o.i));
  return cases.filter((_, i) => kept.has(i));
}

/**
 * Grava a fila de revisão, cortada em 300 casos: saem primeiro os resolvidos e os de não membro.
 * @param {object[]} cases Casos, mais novos primeiro.
 * @param {Storage} [storage] Armazenamento (padrão: `localStorage`).
 * @returns {object[]} O que foi gravado (já cortado).
 */
export function saveCases(cases, storage = globalThis.localStorage) {
  const next = cutCases(cases);
  try {
    storage?.setItem(REVIEW_QUEUE_KEY, JSON.stringify(next));
  } catch {}
  return next;
}

/**
 * Quantas denúncias da pessoa estão arquivadas aguardando revisão.
 * @param {object[]} cases Casos da fila.
 * @param {string} reporter Conta de quem denunciou.
 * @returns {number} Casos em `pending` dessa pessoa.
 */
export function pendingCountFor(cases, reporter) {
  return cases.filter((c) => c.reporter === reporter && c.status === "pending").length;
}

/**
 * Quantas denúncias resolvidas mais recentes da pessoa foram rejeitadas em sequência.
 * @param {object[]} cases Casos da fila.
 * @param {string} reporter Conta de quem denunciou.
 * @returns {number} Tamanho da sequência de casos `restored`, do mais recente para trás.
 */
export function rejectedStreak(cases, reporter) {
  const resolved = cases
    .filter((c) => c.reporter === reporter && !OPEN_STATUSES.has(c.status))
    .sort((a, b) => (Number(b.resolvedAt) || 0) - (Number(a.resolvedAt) || 0));
  let streak = 0;
  for (const c of resolved) {
    if (c.status !== "restored") break;
    streak++;
  }
  return streak;
}

/**
 * Decide se a denúncia arquiva para todos. Ordem: repetida, membro, conflito de interesse,
 * já em revisão, limite de pendentes, sequência de rejeitadas.
 * @param {{cases?: object[], reportId: string, postId: string, reporter: string, isMember: boolean, targetIsModerator: boolean, communityId?: string, inReview?: boolean}} input Fila e dados da denúncia.
 * @returns {{archive: boolean, why: string}} Se arquiva e o motivo (`ok` ou o código da primeira salvaguarda que barrou).
 */
export function decideAutoArchive({ cases = [], reportId, postId, reporter, isMember, targetIsModerator, communityId = "", inReview = false }) {
  if (cases.some((c) => c.reportId === reportId)) return { archive: false, why: "duplicate" };
  if (!isMember) return { archive: false, why: "not-member" };
  if (targetIsModerator) return { archive: false, why: "moderator-target" };
  if (inReview || cases.some((c) => c.postId === postId && c.status === "pending" && (!communityId || c.communityId === communityId))) return { archive: false, why: "already-in-review" };
  if (pendingCountFor(cases, reporter) >= MAX_PENDING_PER_REPORTER) return { archive: false, why: "too-many-pending" };
  if (rejectedStreak(cases, reporter) >= REJECTED_STREAK_LIMIT) return { archive: false, why: "rejected-streak" };
  return { archive: true, why: "ok" };
}

const SKIP_TEXT = Object.freeze({
  "not-member": "quem denunciou não é membro desta comunidade",
  "moderator-target": "a publicação é de alguém da moderação (conflito de interesse: precisa de outra pessoa)",
  "already-in-review": "a publicação já está arquivada, aguardando revisão",
  "too-many-pending": `quem denunciou já tem ${MAX_PENDING_PER_REPORTER} denúncias pendentes`,
  "rejected-streak": `as últimas ${REJECTED_STREAK_LIMIT} denúncias dessa pessoa foram rejeitadas`,
});

/**
 * Por que a denúncia não arquivou sozinha (texto para quem modera).
 * @param {string} why Código de `decideAutoArchive`.
 * @returns {string} Frase explicativa; vazia para código sem texto (`ok`, `duplicate`).
 */
export function describeSkip(why) {
  return SKIP_TEXT[why] || "";
}

/**
 * Caso da fila. "pending" = arquivado aguardando revisão; "manual" = não arquivou, a moderação decide.
 * @param {object} signed Denúncia assinada já conferida.
 * @param {{archive: boolean, why: string}} decision Resultado de `decideAutoArchive`.
 * @param {number} [now] Hora do recebimento.
 * @returns {object} Caso pronto para `addCase`.
 */
export function buildCase(signed, decision, now = Date.now()) {
  const inReview = decision.archive || decision.why === "already-in-review";
  return {
    reportId: signed.reportId,
    postId: signed.postId,
    communityId: signed.communityId,
    reason: signed.reason,
    grave: isGraveReason(signed.reason),
    reporter: signed.author,
    reportedAt: Number(signed.ts),
    receivedAt: now,
    status: inReview ? "pending" : "manual",
    why: decision.why,
  };
}

/**
 * O caso aberto já conta esta denúncia: mesma pessoa e mesma publicação.
 * @param {object} c Caso da fila.
 * @param {{postId: string, reporter: string}} kase Caso novo.
 * @returns {boolean}
 */
const samePlea = (c, kase) => c.reporter === kase.reporter && c.postId === kase.postId && c.communityId === kase.communityId && OPEN_STATUSES.has(c.status);

/**
 * Diz se a mesma pessoa já tem caso aberto sobre a mesma publicação.
 * @param {object[]} cases Casos da fila.
 * @param {{postId: string, reporter: string}} kase Caso novo.
 * @returns {boolean}
 */
export function isRepeatedPlea(cases, kase) {
  return cases.some((c) => samePlea(c, kase));
}

/**
 * Diz se a pessoa já tem casos manuais demais. Só contam os abertos nos últimos 7 dias, para um caso sobre publicação que
 * nunca chegou não calar a pessoa para sempre.
 * @param {object[]} cases Casos da fila.
 * @param {object} kase Caso novo.
 * @returns {boolean} `true` se o caso novo passa do limite.
 */
export function isOverManualLimit(cases, kase) {
  if (kase.status !== "manual") return false;
  const open = cases.filter((c) => c.reporter === kase.reporter && c.status === "manual" && !samePlea(c, kase) && kase.receivedAt - c.receivedAt < REPORT_MAX_AGE_MS);
  return open.length >= (isWeak(kase) ? MAX_MANUAL_WEAK : MAX_MANUAL_MEMBER);
}

/**
 * Denúncias em espera guardadas neste aparelho.
 * @param {Storage} storage Armazenamento.
 * @returns {{signed: object, to: string, quiet: boolean}[]}
 */
function heldReports(storage) {
  try {
    const raw = JSON.parse(storage?.getItem(HELD_REPORTS_KEY) || "[]");
    return Array.isArray(raw) ? raw.filter((h) => h?.signed && h.to) : [];
  } catch {
    return [];
  }
}

/**
 * Guarda uma denúncia conferida que ainda não dá para avaliar, porque a comunidade não carregou neste aparelho. Com a fila ou a
 * cota da pessoa cheias, a nova não entra. As que passaram do prazo de aceite saem.
 * @param {{signed: object, to: string, quiet?: boolean}} held Denúncia, conta que a recebeu e se veio de conta bloqueada.
 * @param {Storage} [storage] Armazenamento (padrão: `localStorage`).
 * @param {number} [now] Hora atual.
 * @returns {boolean} `true` se está guardada.
 */
export function holdReport({ signed, to, quiet = false }, storage = globalThis.localStorage, now = Date.now()) {
  const list = [...heldReports(storage), { signed, to, quiet }].filter((h) => now - Number(h.signed.ts) <= REPORT_MAX_AGE_MS);
  const known = list.slice(0, -1).some((h) => h.signed.reportId === signed.reportId && h.to === to);
  if (known) return true;
  const mine = list.filter((h) => h.signed.author === signed.author).length;
  if (!to || list.length > MAX_HELD_REPORTS || mine > MAX_HELD_PER_REPORTER) return false;
  try {
    storage?.setItem(HELD_REPORTS_KEY, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}

/**
 * Denúncias em espera de uma conta.
 * @param {string} to Conta que recebeu.
 * @param {Storage} [storage] Armazenamento (padrão: `localStorage`).
 * @returns {{signed: object, to: string, quiet: boolean}[]}
 */
export function heldReportsFor(to, storage = globalThis.localStorage) {
  return heldReports(storage).filter((h) => h.to === to);
}

/**
 * Tira da espera uma denúncia já avaliada ou, sem dizer qual, todas as de uma conta (ela saiu do aparelho).
 * @param {string} to Conta que recebeu.
 * @param {string} [reportId=""] Denúncia; vazio tira todas.
 * @param {Storage} [storage] Armazenamento (padrão: `localStorage`).
 * @returns {void}
 */
export function dropHeldReports(to, reportId = "", storage = globalThis.localStorage) {
  try {
    storage.setItem(HELD_REPORTS_KEY, JSON.stringify(heldReports(storage).filter((h) => h.to !== to || (reportId && h.signed.reportId !== reportId))));
  } catch {
    /* armazenamento indisponível: será avaliada de novo, e caso repetido não se abre */
  }
}

/**
 * Põe o caso no topo da fila. Substitui o de mesmo `reportId` e o que a mesma pessoa abriu pelo mesmo motivo sobre a mesma publicação.
 * @param {object} kase Caso de `buildCase`.
 * @param {Storage} [storage] Armazenamento (padrão: `localStorage`).
 * @returns {object[]} A fila gravada.
 */
export function addCase(kase, storage = globalThis.localStorage) {
  return saveCases([kase, ...listCases(storage).filter((c) => c.reportId !== kase.reportId && !(c.reason === kase.reason && samePlea(c, kase)))], storage);
}

/**
 * Fecha todos os casos abertos da publicação naquela comunidade: "restored" (volta) ou "kept" (mantém arquivado).
 * @param {string} communityId Id da comunidade.
 * @param {string} postId Id da publicação.
 * @param {"restored"|"kept"} outcome Decisão da revisão; outro valor lança erro.
 * @param {{storage?: Storage, now?: number, until?: number}} [options] Armazenamento, hora da decisão e `until`: só fecha o que
 * chegou até essa hora.
 * @returns {number} Quantos casos foram fechados.
 */
export function resolveCasesForPost(communityId, postId, outcome, { storage = globalThis.localStorage, now = Date.now(), until = Infinity } = {}) {
  if (!["restored", "kept"].includes(outcome)) throw new Error("Decisão de revisão inválida.");
  let changed = 0;
  const next = listCases(storage).map((c) => {
    if (c.communityId !== communityId || c.postId !== postId || !OPEN_STATUSES.has(c.status) || c.receivedAt > until) return c;
    changed++;
    return { ...c, status: outcome, resolvedAt: now };
  });
  if (changed) saveCases(next, storage);
  return changed;
}

/** Tempo para o arquivamento de um caso recém-aberto ser gravado antes de o caso ser dado como preso. */
const PENDING_GRACE_MS = 60_000;

/**
 * Acerta os casos abertos de uma publicação com o que a moderação fez de fato, em qualquer aparelho. Oculta de vez fecha como
 * `kept`. No ar, fecha como `restored` o que chegou até a última devolução; o pendente que sobra não está arquivado e vira manual.
 * @param {string} communityId Id da comunidade.
 * @param {string} postId Id da publicação.
 * @param {{hidden: boolean, inReview: boolean, returnedAt: number}} state Estado da publicação pelas ações de moderação.
 * @param {{storage?: Storage, now?: number}} [opts] Armazenamento e hora.
 * @returns {void}
 */
export function settleCasesForPost(communityId, postId, state, { storage = globalThis.localStorage, now = Date.now() } = {}) {
  if (state.inReview) return;
  if (state.hidden) {
    resolveCasesForPost(communityId, postId, "kept", { storage, now });
    return;
  }
  if (state.returnedAt) resolveCasesForPost(communityId, postId, "restored", { storage, now, until: state.returnedAt });
  const isStuck = (c) => c.communityId === communityId && c.postId === postId && c.status === "pending" && now - c.receivedAt > PENDING_GRACE_MS;
  const cases = listCases(storage);
  if (cases.some(isStuck)) saveCases(cases.map((c) => (isStuck(c) ? { ...c, status: "manual", why: "ok" } : c)), storage);
}

/**
 * Casos ainda abertos (`pending` ou `manual`) de uma publicação naquela comunidade.
 * @param {string} communityId Id da comunidade.
 * @param {string} postId Id da publicação.
 * @param {Storage} [storage] Armazenamento (padrão: `localStorage`).
 * @returns {object[]} Casos abertos.
 */
export function openCasesForPost(communityId, postId, storage = globalThis.localStorage) {
  return openCasesForCommunity(communityId, storage).filter((c) => c.postId === postId);
}

/**
 * Casos que esperam decisão manual e podem ser mostrados a quem modera: fora os que são sobre publicação da própria pessoa.
 * @param {string} communityId Id da comunidade.
 * @param {Storage} [storage] Armazenamento (padrão: `localStorage`).
 * @returns {object[]} Casos `manual`.
 */
export function manualCasesForCommunity(communityId, storage = globalThis.localStorage) {
  return openCasesForCommunity(communityId, storage).filter((c) => c.status === "manual" && !c.own);
}

/**
 * Casos ainda abertos (`pending` ou `manual`) de uma comunidade.
 * @param {string} communityId Id da comunidade.
 * @param {Storage} [storage] Armazenamento (padrão: `localStorage`).
 * @returns {object[]} Casos abertos.
 */
export function openCasesForCommunity(communityId, storage = globalThis.localStorage) {
  return listCases(storage).filter((c) => c.communityId === communityId && OPEN_STATUSES.has(c.status));
}

/**
 * "faltam 5 h" / "venceu há 2 h", contando o prazo a partir de `sinceTs`.
 * @param {number} sinceTs Início do prazo (quando o post foi arquivado).
 * @param {number} [now] Hora atual.
 * @returns {string} Texto do prazo, arredondado em horas (mínimo 1 h).
 */
export function describeDeadline(sinceTs, now = Date.now()) {
  const left = Number(sinceTs) + REVIEW_DEADLINE_MS - now;
  const hours = Math.max(1, Math.round(Math.abs(left) / 3_600_000));
  return left >= 0 ? `faltam ${hours} h` : `venceu há ${hours} h`;
}
