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
import { resolveCommunityMetadata, withFounderMembership } from "./community-metadata.js";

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
 * @param {Set<string>} [synthetic] Ids de itens criados só em memória (adesão do fundador de comunidade antiga).
 * @returns {{kept: object[], omitted: number, details: {id: string, author: string, reason: string}[]}} Conferíveis, quantos ficaram de fora e quem.
 */
function splitVerifiable(items, synthetic = new Set()) {
  const list = items || [];
  const kept = list.filter(isVerifiable);
  const reasonOf = (x) => (synthetic.has(x?.id) ? "adesao_sintetica_do_fundador" : "sem_assinatura");
  const details = list.filter((x) => !isVerifiable(x)).map((x) => ({ id: String(x?.id ?? ""), author: String(x?.author ?? x?.owner ?? ""), reason: reasonOf(x) }));
  return { kept, omitted: details.length, details };
}

/**
 * Ordem estável (instante e depois id), para dois aparelhos com o mesmo registro gerarem a mesma lista.
 * @param {object[]} items Lista de posts.
 * @returns {object[]} Cópia ordenada.
 */
function byTsThenId(items) {
  return [...items].sort((a, b) => (Number(a.ts) || 0) - (Number(b.ts) || 0) || String(a.id).localeCompare(String(b.id)));
}

/**
 * Instante da apuração gravado no pacote: depois do prazo vale o próprio prazo, para a mesma votação encerrada dar o mesmo resultado em qualquer aparelho.
 * @param {object} proposal Proposta.
 * @param {number} now Relógio atual.
 * @returns {number} Instante usado na apuração.
 */
function auditNow(proposal, now) {
  const closesAt = Number(proposal?.closesAt);
  return Number.isFinite(closesAt) && closesAt > 0 && now > closesAt ? closesAt : now;
}

/**
 * Monta o pacote da deliberação, só com posts assinados, e diz quais itens não puderam entrar e por quê.
 * As adesões levadas são só as de quem votou nesta proposta, o que a apuração precisa.
 * @param {{proposal: object, votes: object[], memberships: object[], now?: number, syntheticIds?: string[]}} input Registro conhecido no aparelho, na forma assinada.
 * @returns {object} Pacote `vox-deliberation-bundle-v0`, que também é entrada válida do verificador.
 */
export function buildDeliberationBundle({ proposal, votes, memberships, now = Date.now(), syntheticIds = [] }) {
  const own = (votes || []).filter((x) => x?.proposalId === proposal.id);
  const v = splitVerifiable(byTsThenId(own));
  const voters = new Set(own.map((x) => x.author));
  const m = splitVerifiable(byTsThenId((memberships || []).filter((x) => voters.has(x?.author))), new Set(syntheticIds));
  return {
    schemaVersion: BUNDLE_SCHEMA,
    exportedAt: now,
    now: auditNow(proposal, now),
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
      + " Para ver se o voto entrou na contagem, baixe o pacote da proposta, rode node scripts/verify-deliberation.mjs pacote.json --signatures e procure o valor de voteId no campo id de winners.",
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
 * Posts na forma assinada (a que `sig` cobre), indexados por id. O leitor normal do cache acrescenta campos de tela
 * e quebra a assinatura; o pacote precisa do registro como foi assinado.
 * @returns {Promise<Map<string, object>>} Posts assinados por id.
 */
async function wirePostsById() {
  return new Map((await cacheNode.getWirePosts()).map((p) => [p.id, p]));
}

/**
 * Baixa o pacote da deliberação (proposta, adesões e votos, na forma assinada).
 * @param {object} proposal Proposta (a lida pela tela; a assinada é buscada pelo id).
 * @param {object[]} votes Votos conhecidos da proposta (os assinados são buscados pelo id).
 * @returns {Promise<object>} O pacote entregue.
 */
export async function downloadDeliberationBundle(proposal, votes) {
  const wire = await wirePostsById();
  const signed = (x) => wire.get(x.id) ?? x;
  const stored = [...wire.values()].filter((p) => p.type === "membership" && p.communityId === proposal.communityId);
  const meta = await resolveCommunityMetadata(proposal.communityId).catch(() => null);
  const memberships = withFounderMembership(stored, meta);
  const syntheticIds = memberships.filter((x) => !stored.includes(x)).map((x) => x.id);
  const bundle = buildDeliberationBundle({ proposal: signed(proposal), votes: (votes || []).map(signed), memberships, syntheticIds });
  saveJson(bundle, `vox-pacote-${proposal.id}.json`);
  return bundle;
}

/**
 * Baixa o recibo do voto próprio, com o voto na forma assinada.
 * @param {object} proposal Proposta.
 * @param {object} vote Voto da pessoa (o assinado é buscado pelo id).
 * @param {object} [tally] Apuração atual.
 * @returns {Promise<object>} O recibo entregue.
 */
export async function downloadVoteReceipt(proposal, vote, tally) {
  const signed = (await wirePostsById()).get(vote.id);
  if (!signed) throw new Error("voto assinado não encontrado neste aparelho");
  const receipt = await buildVoteReceipt({ proposal, vote: signed, tally });
  saveJson(receipt, `vox-recibo-${proposal.id}.json`);
  return receipt;
}
