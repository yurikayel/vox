/**
 * @file Telas e fluxos de governança: detalhe de proposta, apuração e painel global de votação.
 * @module app/screens-vote
 */
import { confirmGovernanceVote } from "./vote-confirm.js";
import * as render from "../render.js";
import { renderProposalDetail } from "../render/proposal.js";
import { renderVoteDashboard } from "../render/vote.js";
import * as mock from "../mock.js";
import * as cacheNode from "../cache-node.js";
import * as localAccount from "../identity/index.js";
import * as gov from "../governance.js";
import * as peers from "../peers.js";
import * as share from "../share.js";
import * as profileDirectory from "../profile-directory.js";
import { buildProposalPossePayload, firePosseWebhooks, loadPosseWebhooks } from "../posse-dispatch.js";
import { buildChatSummaryCopy } from "../chat-bridge.js";
import { getActiveUser, makeShellProps, showLinkVisitorState } from "./context.js";
import { encodeRouteParam } from "../shared/state-card.js";
import { resolveCommunityMetadata, withFounderMembership } from "./community-metadata.js";

/**
 * Monta tela de proposta de governança.
 *
 * @param {string} communityId Identificador da comunidade.
 * @param {string} proposalId Identificador da proposta.
 * @returns {Promise<void>}
 */
export async function showProposal(communityId, proposalId) {
  const user = await getActiveUser();
  const main = render.renderShell(makeShellProps(user, "communities", "Proposta de Governança"));
  render.renderLoading(main);
  const data = await fetchProposalData(communityId, proposalId, user);
  if (!data?.proposal) {
    showMissingProposal(main, { communityId, proposalId, user });
    return;
  }
  const { proposal, votes, tally, userVote, isEligible, isMember } = data;
  const meta = await resolveCommunityMetadata(communityId).catch(() => ({}));
  main.innerHTML = "";
  renderProposalDetail(main, proposal, tally, {
    userVote,
    isEligible,
    community: { id: communityId, title: meta.title || communityId },
    isMember,
    userAddress: user,
  });
  attachProposalVotingHandlers(proposal, user);
  attachProposalBridgeHandlers(proposal, tally);
  attachProposalExportHandlers(proposal, votes, userVote, tally);
}

/**
 * Votação que o link pede e ainda não está no aparelho: sem conta mostra como entrar, com conta espera e tenta de novo
 * sozinha, e depois do prazo diz que não achou e leva de volta à comunidade.
 *
 * @param {HTMLElement} main Miolo da tela.
 * @param {{communityId: string, proposalId: string, user: string}} link Votação pedida e quem está vendo.
 * @returns {void}
 */
function showMissingProposal(main, { communityId, proposalId, user }) {
  const open = () => showProposal(communityId, proposalId);
  showLinkVisitorState(main, {
    what: "votação",
    key: `proposta:${communityId}:${proposalId}`,
    backHref: `#/c/${encodeRouteParam(communityId)}?tab=governance`,
    backLabel: "Voltar para a comunidade",
    probe: async () => Boolean(await fetchProposalData(communityId, proposalId, user)),
    onArrived: () => void open(),
  });
}

/**
 * Busca dados da proposta e apuração de votos no cache local.
 *
 * @param {string} communityId Identificador da comunidade.
 * @param {string} proposalId Identificador da proposta.
 * @param {string} user Rota do usuário atual.
 * @param {object|null} [knownMeta=null] Dados da comunidade, quando a tela já os carregou: evita consultar a rede de novo.
 * @returns {Promise<{ proposal: object, votes: object[], tally: object, userVote: object|null, isEligible: boolean, isMember: boolean }|null>} Dados apurados ou `null`.
 */
export async function fetchProposalData(communityId, proposalId, user, knownMeta = null) {
  let proposal = await cacheNode.getLocalPost(proposalId);
  if (!proposal) proposal = mock.MOCK_DEMO_PROPOSALS.find((p) => p.id === proposalId) || null;
  if (!proposal) return null;

  const votes = await loadProposalVotes(proposalId);
  const storedMems = await cacheNode.getLocalPosts({ type: "membership", communityId: proposal.communityId });
  const meta = knownMeta || await resolveCommunityMetadata(proposal.communityId).catch(() => null);
  const localMems = withFounderMembership(storedMems, meta); // comunidades antigas não publicaram a adesão do fundador
  const userMem = localMems.find((m) => m.author === user);
  const isMember = Boolean(userMem);
  const isEligible = isMember && gov.isEligibleToVote({
    membershipTs: Number(userMem?.joinedAt || userMem?.ts || 0),
    proposalCreatedAt: Number(proposal.createdAt || proposal.ts || 0),
  });
  const tally = gov.computeTally({ proposal, votes, memberships: localMems, now: Date.now() });
  const userVote = votes.filter((v) => (v.author || v.owner) === user).sort((a, b) => (b.ts || 0) - (a.ts || 0))[0] || null;
  return { proposal, votes, tally, userVote, isEligible, isMember };
}

/**
 * Carrega votos já registrados na proposta (locais e demo sem duplicação).
 *
 * @param {string} proposalId Identificador da proposta.
 * @returns {Promise<object[]>} Lista consolidada de votos.
 */
export async function loadProposalVotes(proposalId) {
  const localVotes = await cacheNode.getLocalPosts({ type: "governance-vote", proposalId });
  const mockVotesList = mock.MOCK_DEMO_VOTES[proposalId] || [];
  const seenV = new Set();
  const votes = [];
  for (const v of localVotes) { seenV.add(v.id || `${v.author}_${v.choice}`); votes.push(v); }
  for (const v of mockVotesList) {
    const key = v.id || `${v.author}_${v.choice}`;
    if (!seenV.has(key)) { seenV.add(key); votes.push(v); }
  }
  return votes;
}

/**
 * Liga os botões que copiam o resumo da proposta para chats.
 *
 * @param {object} proposal Proposta.
 * @param {object} tally Apuração.
 */
function attachProposalBridgeHandlers(proposal, tally) {
  const payload = buildProposalPossePayload(proposal, tally);
  document.getElementById("btn-proposal-whatsapp")?.addEventListener("click", () => {
    const message = share.proposalShareMessage({ title: proposal.title, communityId: proposal.communityId, proposalId: proposal.id });
    void share.shareViaWhatsApp(message, "Votação na Vox");
  });
  document.getElementById("btn-proposal-copy-discord")?.addEventListener("click", async () => {
    const summary = buildChatSummaryCopy(payload, { format: "discord" });
    try {
      await navigator.clipboard.writeText(summary);
      share.showToast("Resumo da proposta copiado. Cole no chat do grupo.");
    } catch {
      share.showToast(summary.slice(0, 120), "info");
    }
  });
  document.getElementById("btn-proposal-webhook-echo")?.addEventListener("click", async () => {
    const urls = loadPosseWebhooks();
    if (!urls.length) {
      share.showToast("Cadastre o endereço do chat do grupo em Configurações → Rede.", "info");
      return;
    }
    const res = await firePosseWebhooks(payload, urls);
    share.showToast(res.sent > 0 ? `Aviso enviado para ${res.sent} ${res.sent === 1 ? "chat" : "chats"}!` : "Não deu para avisar o chat do grupo.", res.sent > 0 ? "info" : "error");
  });
}

/** Carregador do módulo de exportação (por `import()`, fora do boot); trocável em teste para simular a falha de carga. */
export const exportModule = { load: () => import("./deliberation-export.js") };
const EXPORT_OFFLINE_MSG = "Sem internet, este botão ainda não abre. Tente de novo quando a conexão voltar.";
const EXPORT_LOAD_MSG = "Não consegui abrir o download agora. Tente de novo em instantes.";
const EXPORT_FAIL_MSG = "Não deu para montar o arquivo. Nada foi alterado; tente de novo.";

/**
 * Liga os botões que baixam o pacote da deliberação e o recibo do voto próprio (módulo carregado no clique).
 *
 * @param {object} proposal Proposta.
 * @param {object[]} votes Votos conhecidos da proposta.
 * @param {object|null} userVote Voto mais recente da pessoa, se houver.
 * @param {object} tally Apuração atual.
 * @returns {void}
 */
function attachProposalExportHandlers(proposal, votes, userVote, tally) {
  const run = (btnId, action) => {
    const btn = document.getElementById(btnId);
    btn?.addEventListener("click", async () => {
      if (btn.disabled) return;
      btn.disabled = true;
      try {
        const m = await exportModule.load().catch(() => null);
        if (!m) share.showToast(navigator.onLine === false ? EXPORT_OFFLINE_MSG : EXPORT_LOAD_MSG, "error");
        else share.showToast(await action(m));
      } catch {
        share.showToast(EXPORT_FAIL_MSG, "error");
      } finally {
        btn.disabled = false;
      }
    });
  };
  run("btn-proposal-export-bundle", async (m) => {
    const bundle = await m.downloadDeliberationBundle(proposal, votes);
    const out = bundle.omitted.votes + bundle.omitted.memberships;
    return out ? `Pacote baixado. ${out} item(ns) sem assinatura ficaram de fora (por exemplo, o fundador de comunidade antiga); a conferência fora do app pode contar diferente.` : "Pacote baixado.";
  });
  run("btn-proposal-export-receipt", async (m) => {
    await m.downloadVoteReceipt(proposal, userVote, tally);
    return "Recibo do seu voto baixado.";
  });
}

/**
 * Assina e propaga um voto de governança (mesmo formato usado pelo detalhe da pauta).
 *
 * @param {object} proposal Pauta com `id` e `communityId`.
 * @param {string} user Rota do votante.
 * @param {string} choice Opção escolhida.
 * @returns {Promise<object>} Voto assinado.
 */
export async function castGovernanceVote(proposal, user, choice) {
  const normalized = gov.normalizeVoteChoice(choice);
  if (!normalized) throw new Error("Escolha de voto inválida");
  const signedVote = await localAccount.signPayload({
    id: `vote_${proposal.id}_${user}_${Date.now()}`,
    type: "governance-vote",
    proposalId: proposal.id,
    choice: normalized,
    communityId: proposal.communityId,
    author: user,
    owner: user,
    ts: Date.now(),
  });
  await cacheNode.saveLocalPost(signedVote);
  peers.broadcastGossip(signedVote);
  return signedVote;
}

/**
 * Liga botões de voto na tela de proposta.
 *
 * @param {object} proposal Objeto da proposta.
 * @param {string} user Rota do usuário atual.
 * @returns {void}
 */
export function attachProposalVotingHandlers(proposal, user) {
  const buttons = document.querySelectorAll(".vote-btn");
  buttons.forEach((btn) => {
    btn.addEventListener("click", async () => {
      const choice = btn.dataset.choice;
      if (!choice || !user) return;
      if (!(await confirmGovernanceVote(proposal, choice))) return;
      buttons.forEach((b) => (b.disabled = true));
      btn.textContent = "Assinando…";
      try {
        await castGovernanceVote(proposal, user, choice);
        share.showToast(`Voto registrado: ${gov.voteChoiceLabel(choice) || choice}.`);
        void showProposal(proposal.communityId, proposal.id);
      } catch (err) {
        share.showToast(`Erro ao votar: ${err.message}`, "error");
        buttons.forEach((b) => (b.disabled = false));
      }
    });
  });
}

/**
 * Monta o mapa de identificador para título das comunidades da tela de votos.
 *
 * @returns {Promise<Map<string, string>>}
 */
async function buildVoteCommunityTitles() {
  const titles = new Map([["vox", mock.MOCK_OFFICIAL_COMMUNITY_VOX.title]]);
  const local = await cacheNode.getLocalCommunities().catch(() => []);
  for (const c of local) if (c?.id) titles.set(c.id, c.title || c.id);
  return titles;
}

/**
 * Normaliza uma proposta com sua apuração para o painel de votos.
 *
 * @param {{proposal: object, tally: object, userVote: string|null, isEligible: boolean, isMember: boolean}} options Proposta e situação de quem vê.
 * @param {Map<string, string>} titles Títulos das comunidades.
 * @returns {object}
 */
function normalizeVoteItem({ proposal, tally, userVote, isEligible, isMember }, titles) {
  return {
    id: proposal.id,
    communityId: proposal.communityId,
    communityTitle: titles.get(proposal.communityId) || proposal.communityId,
    title: proposal.title,
    body: proposal.body,
    author: proposal.author || proposal.owner || "",
    authorLabel: profileDirectory.getAuthorDisplaySync(proposal.author || proposal.owner || "") || "",
    createdAt: Number(proposal.createdAt || proposal.ts) || 0,
    closesAt: Number(proposal.closesAt) || 0,
    minQuorum: Number(proposal.minQuorum) || 1,
    state: tally.state,
    tally,
    userVote,
    isEligible,
    isMember,
    proposal,
  };
}

/**
 * Carrega todas as pautas de governança conhecidas por este aparelho, com apuração real.
 *
 * @param {string} user Rota ativa para elegibilidade.
 * @returns {Promise<object[]>} Itens normalizados para a tela de votos.
 */
export async function loadVoteItems(user) {
  const proposals = await cacheNode.getLocalPosts({ type: "governance-proposal" }).catch(() => []);
  const titles = await buildVoteCommunityTitles();
  const items = [];
  for (const p of proposals) {
    const data = await fetchProposalData(p.communityId, p.id, user).catch(() => null);
    if (data) items.push(normalizeVoteItem(data, titles));
  }
  const order = { open: 0, merged: 1, rejected: 2, expired: 2 };
  items.sort((a, b) => (order[a.state] ?? 3) - (order[b.state] ?? 3) || (a.closesAt || 0) - (b.closesAt || 0));
  return items;
}

/**
 * Liga os botões de escolha de voto.
 *
 * @param {HTMLElement} main Raiz da tela.
 * @param {object[]} items Itens do painel.
 * @param {string} user Rota de quem vota.
 * @param {Function} rerender Redesenha a tela.
 */
function bindVoteChoiceButtons(main, items, user, rerender) {
  main.querySelectorAll(".agora-vote-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const item = items.find((i) => i.id === btn.dataset.proposalId);
      if (!item || !user) {
        share.showToast("Crie sua identidade neste aparelho para votar.", "warning");
        return;
      }
      if (!(await confirmGovernanceVote(item.proposal, btn.dataset.voteChoice))) return;
      main.querySelectorAll(".agora-vote-btn").forEach((b) => (b.disabled = true));
      btn.textContent = "Assinando…";
      try {
        await castGovernanceVote(item.proposal, user, btn.dataset.voteChoice);
        share.showToast("Voto assinado e registrado neste aparelho.");
        rerender(true);
      } catch (err) {
        share.showToast(`Erro ao votar: ${err.message}`, "error");
        rerender(false);
      }
    });
  });
}

/**
 * Monta tela global de votos da democracia direta.
 *
 * @param {{ filter?: string }} [options] Filtro inicial (`all`, `open`, etc.).
 * @returns {Promise<void>}
 */
export async function showVote({ filter = "all" } = {}) {
  const user = await getActiveUser();
  const main = render.renderShell(makeShellProps(user, "vote", "Vote"));
  render.renderLoading(main);
  const items = await loadVoteItems(user);
  let activeFilter = filter;
  /**
   * Redesenha o painel de votos e liga os filtros.
   */
  const paint = () => {
    main.innerHTML = renderVoteDashboard(items, { filter: activeFilter });
    main.querySelectorAll("[data-vote-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeFilter = btn.dataset.voteFilter || "all";
        paint();
      });
    });
    bindVoteChoiceButtons(main, items, user, (reload) => (reload ? showVote({ filter: activeFilter }) : paint()));
  };
  paint();
}
