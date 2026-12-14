/**
 * @file Exportação local da deliberação: pacote assinado da proposta e recibo do voto da própria pessoa.
 *
 * O pacote tem o formato que `scripts/verify-deliberation.mjs` aceita (`proposal`, `votes`, `memberships`,
 * `now`), então qualquer pessoa reapura o resultado fora do app. Tudo é JSON gerado no aparelho, sem rede.
 * Carregado por `import()` no clique da tela da proposta: não entra no grafo do boot.
 *
 * @module app/deliberation-export
 * @see docs/specs/deliberacao-v0.md
 */
import * as cacheNode from "../cache-node.js";
import * as gov from "../governance.js";
import { downloadBlob } from "../share.js";

/** Versão do esquema do pacote exportado. */
export const BUNDLE_SCHEMA = "vox-deliberation-bundle-v0";
/** Versão do esquema do recibo de voto. */
export const VOTE_RECEIPT_SCHEMA = "vox-vote-receipt-v0";

/**
 * Item que pode ser conferido por terceiros: tem assinatura e a chave pública que a confere.
 * @param {object} item Voto ou adesão.
 * @returns {boolean} `true` se carrega `sig` e `pubKey`.
 */
function isVerifiable(item) {
  return typeof item?.sig === "string" && item.sig.length > 0 && Boolean(item.pubKey) && typeof item.pubKey === "object";
}

/**
 * Separa o que entra no pacote do que não pode ser conferido (demonstração, adesão sintética do fundador).
 * @param {object[]} items Lista bruta.
 * @returns {{kept: object[], omitted: number, details: {id: string, author: string, reason: string}[]}} Conferíveis, quantos ficaram de fora e quem.
 */
function splitVerifiable(items) {
  const list = items || [];
  const kept = list.filter(isVerifiable);
  const details = list.filter((x) => !isVerifiable(x)).map((x) => ({ id: String(x?.id ?? ""), author: String(x?.author ?? x?.owner ?? ""), reason: "sem_assinatura" }));
  return { kept, omitted: details.length, details };
}

/**
 * Monta o pacote da deliberação, só com posts assinados, e diz quais itens não puderam entrar e por quê.
 * As adesões levadas são só as de quem votou nesta proposta, o que a apuração precisa.
 * @param {{proposal: object, votes: object[], memberships: object[], now?: number}} input Registro conhecido no aparelho.
 * @returns {object} Pacote `vox-deliberation-bundle-v0`, que também é entrada válida do verificador.
 */
export function buildDeliberationBundle({ proposal, votes, memberships, now = Date.now() }) {
  const v = splitVerifiable((votes || []).filter((x) => x?.proposalId === proposal.id));
  const voters = new Set((votes || []).filter((x) => x?.proposalId === proposal.id).map((x) => x.author));
  const m = splitVerifiable((memberships || []).filter((x) => voters.has(x?.author)));
  return {
    schemaVersion: BUNDLE_SCHEMA,
    exportedAt: now,
    now,
    proposal,
    votes: v.kept,
    memberships: m.kept,
    omitted: { votes: v.omitted, memberships: m.omitted, details: [...v.details.map((d) => ({ ...d, kind: "vote" })), ...m.details.map((d) => ({ ...d, kind: "membership" }))] },
  };
}

/**
 * JSON com chaves ordenadas em qualquer profundidade, para o resumo do voto ser estável.
 * @param {*} value Valor serializável.
 * @returns {string} JSON canônico.
 */
function stableJson(value) {
  const sort = (x) => {
    if (Array.isArray(x)) return x.map(sort);
    if (!x || typeof x !== "object") return x;
    return Object.fromEntries(Object.keys(x).sort().map((k) => [k, sort(x[k])]));
  };
  return JSON.stringify(sort(value));
}

/**
 * SHA-256 em hexadecimal minúsculo.
 * @param {string} text Texto UTF-8.
 * @returns {Promise<string>} 64 caracteres hex.
 */
async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Monta o recibo legível do voto da própria pessoa, com o voto assinado inteiro para conferência.
 * @param {{proposal: object, vote: object, tally?: object, now?: number}} input Proposta, voto próprio e apuração atual.
 * @returns {Promise<object>} Recibo `vox-vote-receipt-v0`.
 */
export async function buildVoteReceipt({ proposal, vote, tally, now = Date.now() }) {
  const choice = gov.normalizeVoteChoice(vote.choice);
  const when = Number.isFinite(Number(vote.ts)) ? new Date(Number(vote.ts)).toISOString() : "data desconhecida";
  return {
    schemaVersion: VOTE_RECEIPT_SCHEMA,
    exportedAt: now,
    informativo: true,
    leitura: `Voto "${gov.voteChoiceLabel(choice) || choice}" na proposta "${proposal.title || proposal.id}", registrado em ${when}.`,
    verificacao: "O voto abaixo é assinado: quem tem a chave pública (pubKey) confere sig e autor. Este arquivo não é lido pelo verificador."
      + " Para ver se o voto entrou na contagem, baixe o pacote da proposta, rode node scripts/verify-deliberation.mjs pacote.json --signatures e procure voteId em winners.",
    proposalId: proposal.id,
    communityId: proposal.communityId,
    voteId: vote.id,
    choice,
    votedAt: vote.ts,
    author: vote.author,
    stateAtExport: tally?.state ?? null,
    voteSha256: await sha256Hex(stableJson(vote)),
    vote,
  };
}

/**
 * Entrega um objeto como arquivo JSON, sem rede.
 * @param {object} data Conteúdo.
 * @param {string} name Nome do arquivo.
 * @returns {void}
 */
function saveJson(data, name) {
  downloadBlob(new Blob([`${JSON.stringify(data, null, 2)}\n`], { type: "application/json" }), name);
}

/**
 * Baixa o pacote da deliberação (proposta, adesões e votos assinados).
 * @param {object} proposal Proposta.
 * @param {object[]} votes Votos conhecidos da proposta.
 * @returns {Promise<object>} O pacote entregue.
 */
export async function downloadDeliberationBundle(proposal, votes) {
  const memberships = await cacheNode.getLocalPosts({ type: "membership", communityId: proposal.communityId });
  const bundle = buildDeliberationBundle({ proposal, votes, memberships });
  saveJson(bundle, `vox-pacote-${proposal.id}.json`);
  return bundle;
}

/**
 * Baixa o recibo do voto próprio.
 * @param {object} proposal Proposta.
 * @param {object} vote Voto assinado da pessoa.
 * @param {object} [tally] Apuração atual.
 * @returns {Promise<object>} O recibo entregue.
 */
export async function downloadVoteReceipt(proposal, vote, tally) {
  const receipt = await buildVoteReceipt({ proposal, vote, tally });
  saveJson(receipt, `vox-recibo-${proposal.id}.json`);
  return receipt;
}
