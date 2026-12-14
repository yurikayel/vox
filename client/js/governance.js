/**
 * @file Governança comunitária — propostas, voto e apuração no cliente.
 
 * Módulo de Governança Comunitária e Deliberação FOSS (Fase G1 / Snapshot-style).
 * Implementa propostas com diff, votação descentralizada assinada localmente (ECDSA P-256),
 * regra canônica de marco de corte anti-brigading (Eligibility-Cutoff) e apuração no cliente.*/

import { tally, estadoEm, VERIFIED_UPSTREAM } from "./deliberation-tally.js";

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

/** Prazos oferecidos ao propor, em dias (a spec aceita de 1 hora a 30 dias; padrão 7). */
export const PROPOSAL_DEADLINE_DAYS = [1, 3, 7];

/** Prazo padrão, em dias. */
export const PROPOSAL_DEFAULT_DAYS = 7;

const DAY_MS = 24 * 3600 * 1000;

/**
 * Quórum padrão de uma proposta: um terço do círculo, no mínimo 2.
 *
 * @param {number} members Número de membros do círculo.
 * @returns {number} Quórum sugerido.
 */
export function defaultMinQuorum(members) {
  const n = Math.floor(Number(members)) || 0;
  return Math.max(2, Math.ceil(n / 3));
}

/**
 * Valida prazo e quórum escolhidos ao propor. O prazo fica entre 1 hora e 30 dias (spec de deliberação, 4.1);
 * o quórum fica entre 2 e o número de membros (nunca abaixo de 2).
 *
 * @param {{days?: number, minQuorum?: number, members?: number, now?: number}} [input] Escolhas da pessoa.
 * @returns {{valid: true, closesAt: number, durationMs: number, minQuorum: number}|{valid: false, error: string}} Regras válidas ou o motivo da recusa.
 */
export function validateVotingRules({ days = PROPOSAL_DEFAULT_DAYS, minQuorum, members = 0, now = Date.now() } = {}) {
  const d = Number(days);
  if (!Number.isFinite(d) || d * DAY_MS < 3600 * 1000 || d > 30) {
    return { valid: false, error: "O prazo deve ficar entre 1 hora e 30 dias." };
  }
  const max = Math.max(2, Math.floor(Number(members)) || 0);
  const q = minQuorum === undefined || minQuorum === "" ? defaultMinQuorum(members) : Number(minQuorum);
  if (!Number.isInteger(q) || q < 2) return { valid: false, error: "Peça pelo menos 2 pessoas votando." };
  if (q > max) return { valid: false, error: `O círculo tem ${max} ${max === 1 ? "pessoa" : "pessoas"}: peça no máximo ${max}.` };
  const durationMs = Math.round(d * DAY_MS);
  return { valid: true, closesAt: now + durationMs, durationMs, minQuorum: q };
}

/**
 * Frase que diz, em uma linha, o que o prazo e o quórum significam.
 *
 * @param {{minQuorum: number, closesAt: number}} rules Quórum e prazo escolhidos.
 * @returns {string} Ex.: "A votação vale se pelo menos 4 pessoas votarem, até 20/12."
 */
export function describeVotingRules({ minQuorum, closesAt }) {
  const d = new Date(closesAt);
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  return `A votação vale se pelo menos ${minQuorum} pessoas votarem, até ${dd}/${mm}.`;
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
 * Converte carimbo de tempo numérico (ou string numérica não vazia) em número, ou `NaN`.
 * @param {*} raw Valor bruto.
 * @returns {number} Tempo em ms ou `NaN`.
 */
function parseTs(raw) {
  if (typeof raw === "number") return raw;
  if (typeof raw === "string" && raw.trim() !== "") return Number(raw);
  return Number.NaN;
}

/**
 * Monta o mapa de entrada de cada membro (autor para horário): só adesões com assinatura que confere e `ts` finito
 * e não negativo, valendo o menor `ts`, para que a ordem do registro ou uma entrada corrompida não mude a elegibilidade.
 * @param {object[]} memberships Adesões.
 * @param {(item: object) => boolean} verify Predicado síncrono de assinatura.
 * @returns {Map<string, number>} Horário de entrada por autor.
 */
function buildMembershipTimestampMap(memberships, verify) {
  const memberMap = new Map();
  for (const m of memberships) {
    const author = m?.author || m?.owner;
    if (!author || verify(m) !== true) continue;
    const ts = parseTs(m.joinedAt ?? m.ts ?? m.createdAt);
    if (!Number.isFinite(ts) || ts < 0) continue;
    memberMap.set(author, Math.min(memberMap.get(author) ?? Infinity, ts));
  }
  return memberMap;
}

/**
 * Traduz um voto do post para o formato do núcleo, sem perder a referência ao voto bruto nem coagir `ts` ausente para `0`.
 * @param {*} v Voto bruto.
 * @param {Map<object, object>} origem Mapa do voto traduzido para o bruto (alimentado aqui).
 * @returns {*} Voto no formato do núcleo (ou o valor cru se não for objeto).
 */
function toBallot(v, origem) {
  if (!v || typeof v !== "object") return v;
  const author = typeof v.author === "string" && v.author ? v.author : (typeof v.owner === "string" ? v.owner : "");
  const ts = typeof v.ts === "number" ? v.ts : Number.NaN;
  const ballot = { id: String(v.id || v.sig || `${author}@${ts}`), author, choice: v.choice, ts };
  origem.set(ballot, v);
  return ballot;
}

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

const MOTIVOS = Object.freeze({
  before_open: "antes da abertura (ts anterior a createdAt)",
  late: "fora do prazo",
  unverified: "assinatura inválida",
  invalid_choice: "escolha desconhecida",
});

/**
 * Detalhe por autor: o voto contado e, para quem ficou de fora, o voto excluído mais recente com o motivo. Quem
 * tem voto contado não aparece como excluído por um voto posterior (tardio, forjado) que não valeu.
 * @param {{winners: object[], excluded: {ballot: object, reason: string}[]}} r Resultado do núcleo.
 * @returns {object[]} Detalhe, do mais recente ao mais antigo.
 */
function buildVotesDetail(r) {
  const porAutor = new Map(r.winners.map((w) => [w.author, { author: w.author, choice: normalizeVoteChoice(w.choice), eligible: true, reason: "", ts: w.ts }]));
  for (const { ballot, reason } of r.excluded) {
    const atual = porAutor.get(ballot?.author);
    if (!ballot?.author || reason === "malformed" || atual?.eligible || (atual && atual.ts >= ballot.ts)) continue;
    porAutor.set(ballot.author, { author: ballot.author, choice: normalizeVoteChoice(ballot.choice) || "invalid", eligible: false, reason: MOTIVOS[reason] ?? reason, ts: ballot.ts });
  }
  return [...porAutor.values()].sort((a, b) => b.ts - a.ts);
}

/**
 * Monta o resultado público de `computeTally`.
 * @param {object} r Resultado do núcleo.
 * @param {object[]} votesDetail Detalhe por autor.
 * @param {{state: string, provisional: boolean}} estado Estado derivado da apuração.
 * @param {Map<object, object>} origem Mapa do voto traduzido para o bruto.
 * @returns {object} Contagem, estado, `provisional`, `lateVotes` (votos brutos) e detalhe.
 */
function resultOf(r, votesDetail, { state, provisional }, origem) {
  const { yes, no, abstain } = r.counts;
  return {
    yes,
    no,
    abstain,
    totalEligible: yes + no + abstain,
    totalVotes: votesDetail.length,
    ineligibleCount: votesDetail.filter((d) => !d.eligible).length,
    state,
    provisional,
    isPassed: state === "merged",
    lateVotes: r.lateVotes.map((b) => origem.get(b)),
    votesDetail,
  };
}

/**
 * Realiza a apuração (tally) no cliente, delegando ao núcleo `deliberation-tally.js`.
 * Regras canônicas (`docs/specs/deliberacao-v0.md`):
 * 1. 1 membro = 1 voto (sem multiplicador de badges ou karma); vale o voto de maior (ts, id) de cada autor.
 * 2. Só entram votos da própria proposta, com assinatura que confere, escolha conhecida e `ts` em `[createdAt, closesAt]`;
 *    os posteriores ao prazo saem em `lateVotes` e não contam.
 * 3. Elegível é quem tem adesão assinada até `createdAt` (Eligibility-Cutoff anti-brigading); vale a menor `ts`.
 * 4. O estado vem sempre da apuração (`proposal.state` declarado não vale): `closesAt` sem valor utilizável é
 *    `invalid`; a abstenção conta no quórum e não na maioria; sem quórum ou sem piso de votos decisivos é `expired`;
 *    depois do prazo o resultado é `provisional`.
 *
 * @param {object} [options] `proposal`, `votes`, `memberships`, `now` e `verify` (predicado síncrono de assinatura,
 *   aplicado a votos e adesões; o padrão confia no que já foi verificado a montante).
 * @returns {*} Contagem, estado, `provisional`, `lateVotes` e detalhe por autor.*/
export function computeTally({ proposal, votes = [], memberships = [], now = Date.now(), verify = VERIFIED_UPSTREAM }) {
  if (!proposal) {
    return { yes: 0, no: 0, abstain: 0, totalEligible: 0, totalVotes: 0, ineligibleCount: 0, state: "rejected", provisional: false, isPassed: false, lateVotes: [], votesDetail: [] };
  }
  const proposalCreatedAt = Number(proposal.createdAt || proposal.ts) || 0;
  const closesAt = typeof proposal.closesAt === "number" ? proposal.closesAt : Number.NaN;
  const origem = new Map();
  const doEscopo = votes.filter((v) => v?.proposalId === proposal.id);
  const rules = {
    choices: ["yes", "no", "abstain"],
    window: { openedAt: proposalCreatedAt, closesAt },
    eligibility: cutoffEligibility(buildMembershipTimestampMap(memberships, verify), proposalCreatedAt),
  };
  const r = tally(doEscopo.map((v) => toBallot(v, origem)), rules, { verify: (b) => verify(origem.get(b)) });
  const { state, provisional } = estadoEm(r, { closesAt, minQuorum: proposal.minQuorum }, now);
  return resultOf(r, buildVotesDetail(r), { state, provisional }, origem);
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
