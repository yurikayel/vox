/**
 * @file Governança comunitária — propostas, voto e apuração no cliente.
 
 * Módulo de Governança Comunitária e Deliberação FOSS (Fase G1 / Snapshot-style).
 * Implementa propostas com diff, votação descentralizada assinada localmente (ECDSA P-256),
 * regra canônica de marco de corte anti-brigading (Eligibility-Cutoff) e apuração no cliente.*/

import { tally, VERIFIED_UPSTREAM } from "./deliberation-tally.js";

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
 * Determina o estado da proposta com base nos votos e no encerramento.
 
 * @param {*} [proposal] Proposta de governança.
 * @param {*} [yesCount] Votos sim contabilizados.
 * @param {*} [noCount] Votos não contabilizados.
 * @param {*} [now] Instante de referência, em ms.
 * @returns {*} Resultado da operação.*/
export function resolveProposalState(proposal, yesCount, noCount, now = Date.now()) {
  const closesAt = Number(proposal.closesAt) || 0;
  const isClosed = closesAt > 0 && now >= closesAt;

  if (proposal.state && proposal.state !== "open") {
    return proposal.state;
  }

  if (!isClosed) return "open";

  const totalVotes = yesCount + noCount;
  const minVotes = Number(proposal.minQuorum) || 1;
  if (totalVotes < minVotes) return "expired";

  return yesCount > noCount ? "merged" : "rejected";
}

/**
 * Monta o mapa de entrada de cada membro (autor para horário).
 * @param {object[]} memberships Entradas
 * @returns {Map<string, number>} Horário de entrada por autor.
 */
function buildMembershipTimestampMap(memberships) {
  const memberMap = new Map();
  for (const m of memberships) {
    const author = m.author || m.owner;
    if (author) memberMap.set(author, Number(m.ts || m.createdAt || 0));
  }
  return memberMap;
}

/**
 * Traduz um voto do post para o formato do núcleo, sem perder a referência ao voto bruto.
 * @param {object} v Voto bruto.
 * @param {Map<object, object>} origem Mapa do voto traduzido para o bruto (alimentado aqui).
 * @returns {object} Voto no formato do núcleo.
 */
function toBallot(v, origem) {
  const author = v.author || v.owner || "";
  const ts = Number(v.ts || 0);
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

/**
 * Detalhe por autor: os votos contados e, para quem ficou de fora por elegibilidade, o voto mais recente.
 * @param {{winners: object[], excluded: {ballot: object, reason: string}[]}} r Resultado do núcleo.
 * @returns {object[]} Detalhe, do mais recente ao mais antigo.
 */
function buildVotesDetail(r) {
  const porAutor = new Map(r.winners.map((w) => [w.author, { author: w.author, choice: normalizeVoteChoice(w.choice), eligible: true, reason: "", ts: w.ts }]));
  for (const { ballot, reason } of r.excluded) {
    const atual = porAutor.get(ballot?.author);
    if (!ballot?.author || reason === "malformed" || (atual && atual.ts >= ballot.ts)) continue;
    porAutor.set(ballot.author, { author: ballot.author, choice: normalizeVoteChoice(ballot.choice) || "invalid", eligible: false, reason, ts: ballot.ts });
  }
  return [...porAutor.values()].sort((a, b) => b.ts - a.ts);
}

/**
 * Realiza a apuração (tally) no cliente, delegando ao núcleo `deliberation-tally.js`.
 * Regras canônicas:
 * 1. 1 membro = 1 voto (sem multiplicador de badges ou karma).
 * 2. Vale o voto de maior (ts, id) de cada autor; escolha desconhecida e voto de não elegível não entram.
 * 3. Votos de quem entrou depois do Eligibility-Cutoff são catalogados como inelegíveis (não alteram a contagem).
 * O prazo (janela do voto), o quórum com abstenção e o estado derivado do registro ainda não valem aqui (RS-13).
 *
 * @param {object} [options] `proposal`, `votes`, `memberships`, `now` e `verify` (predicado síncrono de assinatura;
 *   o padrão confia no que já foi verificado a montante).
 * @returns {*} Contagem, estado e detalhe por autor.*/
export function computeTally({ proposal, votes = [], memberships = [], now = Date.now(), verify = VERIFIED_UPSTREAM }) {
  if (!proposal) {
    return { yes: 0, no: 0, abstain: 0, totalEligible: 0, totalVotes: 0, ineligibleCount: 0, state: "rejected", votesDetail: [] };
  }
  const proposalCreatedAt = Number(proposal.createdAt || proposal.ts) || 0;
  const origem = new Map();
  const rules = { choices: ["yes", "no", "abstain"], window: null, eligibility: cutoffEligibility(buildMembershipTimestampMap(memberships), proposalCreatedAt) };
  const r = tally(votes.map((v) => toBallot(v, origem)), rules, { verify: (b) => verify(origem.get(b)) });
  const { yes, no, abstain } = r.counts;
  const votesDetail = buildVotesDetail(r);
  const state = resolveProposalState(proposal, yes, no, now);
  return {
    yes,
    no,
    abstain,
    totalEligible: yes + no + abstain,
    totalVotes: votesDetail.length,
    ineligibleCount: votesDetail.filter((d) => !d.eligible).length,
    state,
    isPassed: yes > no && state === "merged",
    votesDetail,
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
