/**
 * @file Governança comunitária — propostas, voto e apuração no cliente.
 
 * Módulo de Governança Comunitária e Deliberação FOSS (Fase G1 / Snapshot-style).
 * Implementa propostas com diff, votação descentralizada assinada localmente (ECDSA P-256),
 * regra canônica de marco de corte anti-brigading (Eligibility-Cutoff) e apuração no cliente.*/

import { tally, estadoEm, windowError, VERIFIED_UPSTREAM } from "./deliberation-tally.js";

/**
 * Valida os dados de entrada de uma proposta.
 
 * @param {object} [options] Campos do objeto de entrada.
 * @returns {*} Resultado da operação.*/
export function validateProposalInput({ title, body, diffText = "", communityId }) {
  if (!communityId || typeof communityId !== "string" || !communityId.trim()) {
    return { valid: false, error: "Identificador da comunidade é obrigatório." };
  }
  const cleanTitle = String(title || "").trim();
  if (!cleanTitle) {
    return { valid: false, error: "Título da proposta não pode ser vazio." };
  }
  if (cleanTitle.length > 120) {
    return { valid: false, error: "Título muito longo (máximo 120 caracteres)." };
  }
  const cleanBody = String(body || "").trim();
  if (!cleanBody) {
    return { valid: false, error: "Descrição da proposta é obrigatória." };
  }
  if (cleanBody.length > 5000) {
    return { valid: false, error: "Descrição excede o limite de 5.000 caracteres." };
  }
  return {
    valid: true,
    title: cleanTitle,
    body: cleanBody,
    diffText: String(diffText || "").trim(),
    communityId: communityId.trim(),
  };
}

/**
 * Rótulo em português de uma escolha de voto ("Sim", "Não" ou "Abstenção"); vazio se a escolha não é conhecida.
 *
 * @param {*} [raw] Escolha bruta (`yes`, `no`, `abstain` ou o texto em português).
 * @returns {string} Rótulo para mostrar na tela.
 */
export function voteChoiceLabel(raw) {
  return { yes: "Sim", no: "Não", abstain: "Abstenção" }[normalizeVoteChoice(raw)] || "";
}

/**
 * Normaliza e valida a escolha de voto.
 
 * @param {*} [raw] Valor bruto de entrada.
 * @returns {*} Resultado da operação.*/
export function normalizeVoteChoice(raw) {
  const clean = String(raw || "").trim().toLowerCase();
  if (clean === "sim" || clean === "yes" || clean === "aprovar") return "yes";
  if (clean === "não" || clean === "nao" || clean === "no" || clean === "rejeitar") return "no";
  if (clean === "abster" || clean === "abstain" || clean === "abstenção" || clean === "abstencao") return "abstain";
  return "";
}

/**
 * Verifica elegibilidade de um eleitor com base no marco de corte (Eligibility-Cutoff).
 * O eleitor DEVE ter aderido à comunidade antes da abertura da proposta.
 
 * @param {object} [options] Campos do objeto de entrada.
 * @returns {*} Resultado da operação.*/
export function isEligibleToVote({ membershipTs, proposalCreatedAt }) {
  if (!membershipTs || !proposalCreatedAt) return false;
  const mTs = Number(membershipTs);
  const pTs = Number(proposalCreatedAt);
  if (Number.isNaN(mTs) || Number.isNaN(pTs)) return false;
  return mTs <= pTs;
}

/**
 * Converte um carimbo de tempo numérico ou textual não vazio em número finito, ou `NaN`.
 * @param {*} raw Valor bruto.
 * @returns {number} Número em ms ou `NaN`.
 */
function parseTs(raw) {
  if (typeof raw === "number") return raw;
  if (typeof raw === "string" && raw.trim() !== "") return Number(raw);
  return Number.NaN;
}

/**
 * Extrai a janela temporal `[openedAt, closesAt]` válida de uma proposta, ou `null`.
 * @param {object} proposal Proposta de governança.
 * @returns {{openedAt: number, closesAt: number}|null} Janela válida ou `null`.
 */
function proposalWindow(proposal) {
  if (!proposal || typeof proposal !== "object") return null;
  const win = { openedAt: parseTs(proposal.createdAt ?? proposal.ts), closesAt: proposal.closesAt };
  return windowError(win) === null ? win : null;
}

/**
 * Verifica de forma pura se um eleitor pode registrar voto numa proposta no instante `now`.
 * @param {{proposal?: object, membership?: object|null, now?: number}} [options={}] Proposta, adesão e relógio.
 * @returns {{ok: boolean, reason: string}} `ok: true` quando pode votar; caso contrário o motivo.
 */
export function canCastVote({ proposal, membership = null, now = Date.now() } = {}) {
  const win = proposalWindow(proposal);
  if (!win) return { ok: false, reason: "sem prazo válido" };
  if (!Number.isFinite(now) || now < win.openedAt) return { ok: false, reason: "votação ainda não aberta" };
  if (now >= win.closesAt) return { ok: false, reason: "votação encerrada" };
  if (!membership) return { ok: false, reason: "não é membro da comunidade" };
  const mTs = parseTs(membership.joinedAt ?? membership.ts ?? membership.createdAt);
  if (!isEligibleToVote({ membershipTs: mTs, proposalCreatedAt: win.openedAt })) {
    return { ok: false, reason: "adesão posterior ao marco de corte (anti-brigading)" };
  }
  return { ok: true, reason: "" };
}

/**
 * Determina o estado da proposta com base nos votos e no encerramento (delegando a `estadoEm`).
 *
 * @param {*} [proposal] Proposta de governança.
 * @param {*} [yesCount] Votos sim contabilizados.
 * @param {*} [noCount] Votos não contabilizados.
 * @param {*} [now] Instante de referência, em ms.
 * @param {*} [abstainCount] Abstenções contabilizadas (padrão 0).
 * @returns {string} Estado da proposta (`open`, `merged`, `rejected`, `expired` ou `invalid`).
 */
export function resolveProposalState(proposal, yesCount, noCount, now = Date.now(), abstainCount = 0) {
  const win = proposalWindow(proposal);
  if (!win) return "invalid";
  const counts = { yes: Number(yesCount) || 0, no: Number(noCount) || 0, abstain: Number(abstainCount) || 0 };
  return estadoEm({ ok: true, counts }, { closesAt: win.closesAt, minQuorum: proposal.minQuorum }, now).state;
}

/**
 * Monta o mapa de entrada de cada membro (autor para menor horário entre adesões verificadas).
 * @param {object[]} memberships Entradas de adesão.
 * @param {(item: object) => boolean} [verify=VERIFIED_UPSTREAM] Predicado síncrono de assinatura.
 * @returns {Map<string, number>} Menor horário de entrada por autor.
 */
function buildMembershipTimestampMap(memberships, verify = VERIFIED_UPSTREAM) {
  const memberMap = new Map();
  for (const m of memberships) {
    if (!m || typeof m !== "object" || verify(m) !== true) continue;
    const author = m.author || m.owner;
    const ts = parseTs(m.joinedAt ?? m.ts ?? m.createdAt);
    if (!author || !Number.isFinite(ts) || ts < 0) continue;
    if (!memberMap.has(author) || ts < memberMap.get(author)) memberMap.set(author, ts);
  }
  return memberMap;
}

/**
 * Traduz um voto do post para o formato do núcleo, preservando a referência bruta e sem coagir `ts` ausente para `0`.
 * @param {*} v Voto bruto.
 * @param {Map<object, object>} origem Mapa do voto traduzido para o bruto (alimentado aqui).
 * @returns {*} Voto no formato do núcleo (ou o valor cru se não for objeto).
 */
function toBallot(v, origem) {
  if (!v || typeof v !== "object") return v;
  const author = typeof v.author === "string" && v.author ? v.author : (typeof v.owner === "string" ? v.owner : "");
  const ts = typeof v.ts === "number" ? v.ts : Number.NaN;
  const id = String(v.id || v.sig || `${author}@${ts}`);
  const ballot = { id, author, choice: v.choice, ts };
  origem.set(ballot, v);
  return ballot;
}

const REASON_LABELS = Object.freeze({
  before_open: "antes da abertura (ts anterior a createdAt)",
  late: "fora do prazo",
  unverified: "assinatura inválida",
  invalid_choice: "escolha desconhecida",
});

/**
 * Regra de elegibilidade do corte de adesão, no formato que o núcleo espera.
 * @param {Map<string, number>} memberMap Entrada por autor.
 * @param {number} proposalCreatedAt Criação da proposta (ms).
 * @returns {(author: string) => string} Devolve `""` se elegível, senão o motivo.
 */
function cutoffEligibility(memberMap, proposalCreatedAt) {
  return (author) => {
    if (!memberMap.has(author)) return "não é membro da comunidade";
    const entrou = isEligibleToVote({ membershipTs: memberMap.get(author), proposalCreatedAt });
    return entrou ? "" : "adesão posterior ao marco de corte (anti-brigading)";
  };
}

/**
 * Detalhe por autor: os votos contados (nunca sobrescritos por voto inválido/forjado posterior) e o último voto
 * excluído de quem não teve voto válido.
 * @param {{winners: object[], excluded: {ballot: object, reason: string}[]}} r Resultado do núcleo.
 * @returns {object[]} Detalhe, do mais recente ao mais antigo.
 */
function buildVotesDetail(r) {
  const porAutor = new Map(r.winners.map((w) => [w.author, { author: w.author, choice: normalizeVoteChoice(w.choice), eligible: true, reason: "", ts: w.ts }]));
  for (const { ballot, reason } of r.excluded) {
    const atual = porAutor.get(ballot?.author);
    if (!ballot?.author || reason === "malformed" || atual?.eligible || (atual && atual.ts >= ballot.ts)) continue;
    const label = REASON_LABELS[reason] ?? reason;
    porAutor.set(ballot.author, { author: ballot.author, choice: normalizeVoteChoice(ballot.choice) || "invalid", eligible: false, reason: label, ts: ballot.ts });
  }
  return [...porAutor.values()].sort((a, b) => b.ts - a.ts);
}

/** Filtra votos que pertencem a outra proposta quando `proposalId` está presente. */
function filterProposalVotes(votes, proposalId) {
  if (!proposalId) return votes;
  return votes.filter((v) => !v || typeof v !== "object" || !v.proposalId || v.proposalId === proposalId);
}

/**
 * Realiza a apuração (tally) determinística no cliente segundo `docs/specs/deliberacao-v0.md`,
 * delegando ao núcleo puro `deliberation-tally.js`.
 *
 * @param {object} [options] `proposal`, `votes`, `memberships`, `now` e `verify` (predicado síncrono de assinatura).
 * @returns {*} Contagem, estado, marca `provisional`, `lateVotes` e detalhe por autor.
 */
export function computeTally({ proposal, votes = [], memberships = [], now = Date.now(), verify = VERIFIED_UPSTREAM }) {
  if (!proposal) {
    return { yes: 0, no: 0, abstain: 0, totalEligible: 0, totalVotes: 0, ineligibleCount: 0, state: "rejected", provisional: false, isPassed: false, lateVotes: [], votesDetail: [] };
  }
  const createdAt = parseTs(proposal.createdAt ?? proposal.ts);
  const origem = new Map();
  const memberMap = buildMembershipTimestampMap(memberships, verify);
  const rules = { choices: ["yes", "no", "abstain"], window: { openedAt: createdAt, closesAt: proposal.closesAt }, eligibility: cutoffEligibility(memberMap, createdAt) };
  const scoped = filterProposalVotes(votes, proposal.id);
  const r = tally(scoped.map((v) => toBallot(v, origem)), rules, { verify: (b) => verify(origem.get(b)) });
  const { yes, no, abstain } = r.counts;
  const votesDetail = buildVotesDetail(r);
  const { state, provisional } = estadoEm(r, { closesAt: proposal.closesAt, minQuorum: proposal.minQuorum }, now);
  return {
    yes, no, abstain, totalEligible: yes + no + abstain, totalVotes: votesDetail.length,
    ineligibleCount: votesDetail.filter((d) => !d.eligible).length, state, provisional,
    isPassed: yes > no && state === "merged", lateVotes: r.lateVotes.map((b) => origem.get(b) ?? b), votesDetail,
  };
}

/**
 * Analisa e tokeniza um texto de diff unificado (estilo git diff) para exibição visual limpa.
 
 * @param {*} [diffText] Texto do diff unificado.
 * @returns {*} Resultado da operação.*/
export function parseUnifiedDiff(diffText) {
  if (!diffText) return [];
  const lines = String(diffText).split("\n");
  return lines.map((raw) => {
    if (raw.startsWith("+")) {
      return { type: "add", text: raw.slice(1) };
    }
    if (raw.startsWith("-")) {
      return { type: "del", text: raw.slice(1) };
    }
    if (raw.startsWith("@@")) {
      return { type: "hunk", text: raw };
    }
    return { type: "ctx", text: raw.startsWith(" ") ? raw.slice(1) : raw };
  });
}
