/**
 * @file Telas de comunidade: página da comunidade (posts, avisos e termo de convivência). A entrada
 * na comunidade assina o termo vigente (`joinTermoFields`). Demais fluxos ficam em módulos focados.
 *
 * @module app/screens-community
 * @see client/js/app/community-termo-flow.js
 * @see client/js/app/aviso-flow.js
 */
import * as render from "../render.js";
import * as mock from "../mock.js";
import * as wallet from "../wallet.js";
import * as upload from "../upload.js";
import * as share from "../share.js";
import * as cacheNode from "../cache-node.js";
import * as peers from "../peers.js";
import * as localAccount from "../identity/index.js";
import * as i18n from "../i18n-pt-br.js";
import * as featureFlags from "../feature-flags.js";
import * as communityMirror from "../community-mirror.js";
import * as gatewayTelemetry from "../gateway-telemetry.js";
import {
  computeCommunityNeighborStats,
  insertPendingVote,
  renderCommunity,
  renderCommunityPanels,
  renderNewKeyHeldNoticeHtml,
} from "../render/community.js";
import * as newKeyGuard from "../new-key-guard.js";
import { markCommunitySeen } from "../community-unread.js";
import { runButtonAction } from "./action-runner.js";
import { getActiveUser, makeShellProps, attachPostShareHandlers, showLinkVisitorState } from "./context.js";
import { getRouteScope, holdRedraw, routeLeft } from "./navigation.js";
import { parseRoute } from "./route-parse.js";
import { resolveCommunityMetadata, checkCommunityMembership, dispatchCommunityModAction, countCommunityMembers, isUnknownCommunity } from "./community-metadata.js";
import { loadCommunityMetaAndTopics, loadCommunityTabSpecifics, buildCommunityRecentPeople, resolveCommunitySeedChecklist, findPendingVote } from "./community-data.js";
import { bindCommunityHeaderEvents, bindCommunityPanelEvents, remountCommunity } from "./community-controls.js";
import { attachCommunityListingHandlers, handleListingStatusUpdate, handleListingRetract } from "./community-listing-handlers.js";
import { resolveTopicContent } from "./community-topic-screen.js";

export {
  resolveCommunityMetadata,
  checkCommunityMembership,
  dispatchCommunityModAction,
  buildCommunityRecentPeople,
  attachCommunityListingHandlers,
  handleListingStatusUpdate,
  handleListingRetract,
  resolveTopicContent,
};

/**
 * Marca a aba escolhida na faixa; aba desconhecida cai em Tópicos.
 *
 * @param {HTMLElement} page Raiz da comunidade.
 * @param {string} tab Aba ativa.
 */
function updateCommunityTabIndicator(page, tab) {
  const tabs = [...page.querySelectorAll('.community-vox-nav [role="tab"]')];
  const target = tabs.some((el) => el.dataset.tab === tab) ? tab : "posts";
  for (const el of tabs) {
    el.setAttribute("aria-selected", String(el.dataset.tab === target));
    el.setAttribute("tabindex", el.dataset.tab === target ? "0" : "-1");
  }
}

/** Posição da aba para onde a tecla leva; `undefined` se a tecla não é da faixa. */
const tabKeyTarget = (key, at, count) => ({ Home: 0, End: count - 1, ArrowRight: (at + 1) % count, ArrowLeft: (at - 1 + count) % count })[key];

/**
 * Troca de aba sem sair do lugar: o endereço muda, mas a rota não roda de novo, porque ela rolaria a página ao alto e
 * tiraria o foco da aba. Clique entra no histórico; as setas trocam a entrada atual, para o Voltar não repassar cada aba.
 *
 * @param {HTMLElement} page Raiz da comunidade.
 * @param {string} communityId Comunidade.
 * @returns {void}
 */
export function bindCommunityTabs(page, communityId) {
  const nav = page?.querySelector(".community-vox-nav");
  const select = (el, method) => {
    history[method](null, "", el.getAttribute("href"));
    updateCommunityTabIndicator(page, el.dataset.tab);
    void showCommunity(communityId, el.dataset.tab);
  };
  nav?.addEventListener("click", (e) => {
    const el = e.target.closest('[role="tab"]');
    if (!el || e.ctrlKey || e.metaKey || e.shiftKey) return; // com tecla, o navegador abre em outra aba ou janela
    e.preventDefault();
    if (el.getAttribute("aria-selected") !== "true") select(el, "pushState");
  });
  nav?.addEventListener("keydown", (e) => {
    const tabs = [...nav.querySelectorAll('[role="tab"]')];
    const next = tabs[tabKeyTarget(e.key, tabs.indexOf(e.target.closest('[role="tab"]')), tabs.length)];
    if (!next || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    next.focus();
    select(next, "replaceState");
  });
}

/**
 * Mostra o aviso de chaves novas retidas e liga o botão de revelar.
 *
 * @param {HTMLElement} main Raiz da tela.
 * @param {string} communityId Comunidade.
 * @param {number} count Quantidade retida.
 * @param {string} tab Aba ativa.
 */
function renderNewKeyHeldNotice(main, communityId, count, tab) {
  if (!count || tab !== "posts") return;
  main.insertAdjacentHTML("beforeend", renderNewKeyHeldNoticeHtml(count));
  main.querySelector(".btn-reveal-new-keys")?.addEventListener("click", () => {
    newKeyGuard.revealHeld(communityId);
    main.querySelector(".community-newkey-notice")?.remove();
    main.querySelector(".community-vox-page")?.remove();
    void showCommunity(communityId, tab);
  });
}

/**
 * Grava a entrada da pessoa na comunidade.
 *
 * @param {string} communityId Comunidade.
 * @param {string} user Rota de quem entra.
 * @param {HTMLElement} btn Botão de entrar.
 */
async function submitCommunityJoin(communityId, user, btn) {
  btn.disabled = true;
  btn.textContent = "Gravando…";
  try {
    // O id leva a rota que assina (não o endereço da carteira): os outros aparelhos só aceitam o id com a rota do autor.
    const routeId = (await localAccount.getRouteId()) || user;
    const termoFields = await import("./community-termo-flow.js").then((m) => m.joinTermoFields(communityId)).catch(() => ({}));
    const signed = await localAccount.signPayload({ id: `mem_${communityId}_${routeId}`, type: "membership", communityId, joinedAt: Date.now(), ...termoFields });
    await cacheNode.saveLocalPost(signed);
    peers.broadcastGossip(signed);
    if (featureFlags.isFeatureEnabled("arweaveUpload") && wallet.hasWallet()) {
      try { await upload.postData(new Uint8Array(), upload.buildTags("membership", { "Community-Id": communityId })); } catch {}
    }
    share.showToast(i18n.joinedToast);
    remountCommunity(communityId);
  } catch (err) {
    share.showToast(`Erro ao participar: ${err.message}`, "error");
    btn.disabled = false;
    btn.textContent = "Entrar";
  }
}

/**
 * Grava a saída da pessoa da comunidade.
 *
 * @param {string} communityId Comunidade.
 * @param {string} user Rota de quem sai.
 * @param {HTMLElement} btn Botão de sair.
 */
async function submitCommunityLeave(communityId, user, btn) {
  await runButtonAction(btn, async () => {
    const signed = await localAccount.signPayload({ id: `mem_leave_${communityId}_${(await localAccount.getRouteId()) || user}`, type: "membership_leave", communityId, leftAt: Date.now() });
    await cacheNode.saveLocalPost(signed);
    peers.broadcastGossip(signed);
    if (featureFlags.isFeatureEnabled("arweaveUpload") && wallet.hasWallet()) {
      try { await upload.postData(new Uint8Array(), upload.buildTags("membership_leave", { "Community-Id": communityId })); } catch {}
    }
    share.showToast(i18n.leftToast);
    remountCommunity(communityId);
  }, {
    busyText: "Gravando…",
    onError: (err) => share.showToast(`Erro ao sair: ${err.message}`, "error"),
  });
}

/** Voltar conta como entrada nova, e só vota quem já participava quando a votação abriu. */
const LEAVE_CONFIRM = "Sair da comunidade? Se você voltar depois, não vota nas votações que já estavam abertas.";

/**
 * Liga os botões de entrar e sair da comunidade.
 *
 * @param {string} communityId Comunidade.
 * @param {string} user Rota de quem vê.
 * @param {boolean} isMember Já é membro.
 */
function bindCommunityMembershipToggle(communityId, user, isMember) {
  const btnJoin = document.getElementById("btn-join-comm");
  if (btnJoin && !isMember) btnJoin.addEventListener("click", () => void submitCommunityJoin(communityId, user, btnJoin));
  const btnLeave = document.getElementById("btn-leave-comm");
  if (btnLeave && isMember) btnLeave.addEventListener("click", () => {
    if (globalThis.confirm?.(LEAVE_CONFIRM) !== false) void submitCommunityLeave(communityId, user, btnLeave);
  });
}

/**
 * Mostra os avisos de demonstração ou de gateway da comunidade.
 *
 * @param {HTMLElement} main Raiz da tela.
 * @param {object} base Dados base da comunidade.
 * @param {string} tab Aba ativa.
 */
function renderCommunityBanners(main, base, tab) {
  if (base.demo && !base.localTopics.length && tab !== "listings" && tab !== "governance") {
    render.renderDemoBanner(main);
  } else if (base.gateway) {
    render.renderGatewayBanner(main, base.gateway);
  }
}

/**
 * Procura o voto que falta depois de a página estar na tela e acrescenta o aviso, se a pessoa ainda estiver nela.
 *
 * @param {HTMLElement|null} page Raiz da comunidade.
 * @param {{communityId: string, proposals: object[], user: string, isMember: boolean, meta: object}} ctx Dados já carregados.
 * @returns {Promise<void>}
 */
export async function showPendingVote(page, { communityId, proposals, user, isMember, meta }) {
  const vote = await findPendingVote(communityId, proposals, user, isMember, meta).catch(() => null);
  const here = parseRoute();
  if (!vote || page?.isConnected !== true || here.name !== "community" || here.id !== communityId) return;
  insertPendingVote(page, communityId, vote);
}

/**
 * Participa da comunidade e já passou pela entrada. Sem conta, a pessoa é visitante, mesmo na comunidade oficial.
 *
 * @param {string} communityId Comunidade.
 * @param {string} user Rota de quem vê.
 * @param {object} meta Metadados da comunidade.
 * @param {{localOnly?: boolean}} options Com `localOnly`, não consulta a rede.
 * @returns {Promise<boolean>}
 */
async function isEnteredMember(communityId, user, meta, options) {
  const { hasFullEntry } = await import("./onboarding.js"); // sob demanda: a importação direta fecharia um ciclo
  return hasFullEntry() && checkCommunityMembership(communityId, user, meta, options);
}

/**
 * Monta, na aba de publicações, o aviso e o termo da comunidade; se um módulo não carrega, a página segue sem ele.
 *
 * @param {HTMLElement} main Container da página.
 * @param {{communityId: string, meta: object, isMember: boolean, isMod: boolean}} options Dados da comunidade.
 * @returns {void}
 */
function mountPostsNotices(main, options) {
  void import("./aviso-flow.js").then((m) => m.mountCommunityAvisoBanner(main, options.communityId)).catch(() => {});
  void import("./community-termo-flow.js").then((m) => m.mountCommunityTermo(main, options)).catch(() => {});
}

/**
 * Monta a página completa da comunidade.
 *
 * @param {{communityId: string, tab: string, user: string, base: object, specifics: object, meta: object, isMember: boolean, recentPeople: object[], memberCount: number, routeId: string, routeScope?: {signal: AbortSignal}|null}} options Dados já carregados da comunidade.
 */
async function mountFullCommunityPage({ communityId, tab, user, base, specifics, meta, isMember, recentPeople, memberCount, routeId, routeScope }) {
  if (routeScope?.signal?.aborted) return;
  const main = render.renderShell(makeShellProps(user, "communities", "Comunidade"));
  render.renderLoading(main);
  main.innerHTML = "";
  renderCommunityBanners(main, base, tab);
  renderNewKeyHeldNotice(main, communityId, base.heldCount, tab);

  const peerSettings = peers.getPeerSettings();
  const neighborStats = computeCommunityNeighborStats({
    recentPeople, communityId, memberCount, gatewayState: gatewayTelemetry.getGatewayHealthState(),
    isDemo: Boolean(base.demo || meta.demo || communityId === mock.MOCK_DEMO_COMMUNITY.id),
  });
  const seedChecklist = resolveCommunitySeedChecklist(communityId, user, meta, base.filteredTopics.length, peerSettings);

  renderCommunity(main, communityId, base.filteredTopics, meta, {
    isMember, isMod: base.isUserMod, manualCases: base.manualCases, walletAddress: user, routeId, activeTab: tab, listings: specifics.listings,
    proposals: specifics.proposals, recentPeople, neighborStats, commOnly: peerSettings.commOnly,
    seedChecklist, mirrorStatus: communityMirror.getMirrorStatusForCommunity(communityId),
  });
  attachCommunityListingHandlers(main);
  attachPostShareHandlers();
  bindCommunityHeaderEvents({ main, communityId, meta, user, peerSettings, filteredTopics: base.filteredTopics });
  const page = main.querySelector(".community-vox-page");
  if (page) Object.assign(page, { voxTab: tab, voxAccount: routeId, voxCover: coverSignature({ meta, isMember, base }) }); // a conta é a de quem escreve aqui
  bindCommunityTabs(page, communityId);
  void showPendingVote(page, { communityId, proposals: specifics.proposals, user, isMember, meta });
  bindCommunityMembershipToggle(communityId, user, isMember);
  if (tab === "posts") mountPostsNotices(main, { communityId, meta, isMember, isMod: base.isUserMod });
}

/**
 * Monta as propriedades das abas da comunidade.
 *
 * @param {{communityId: string, meta: object, base: object, specifics: object, recentPeople: object[], isMember: boolean, memberCount: number}} options Dados já carregados da comunidade.
 * @returns {object}
 */
function buildCommunityTabProps({ communityId, meta, base, specifics, recentPeople, isMember, memberCount }) {
  return {
    communityId, commTitle: meta.title || communityId, meta, topics: base.filteredTopics,
    listings: specifics.listings, proposals: specifics.proposals, recentPeople, isMember, memberCount, isMod: base.isUserMod, manualCases: base.manualCases,
  };
}

/**
 * Aplica o que uma proposta já aprovada liga na comunidade (ofertas comerciais).
 *
 * @param {object} meta Metadados da comunidade.
 * @param {object[]} proposals Propostas da comunidade.
 * @returns {object} Metadados, com `commercialEnabled` quando uma proposta aprovada o ligou.
 */
function withMergedCommercial(meta, proposals) {
  const merged = proposals.some((p) => p.state === "merged" && (p.diffText || "").includes("commercialEnabled: true"));
  return merged ? { ...meta, commercialEnabled: true } : meta;
}

/**
 * Link de uma comunidade que este aparelho não conhece: sem conta mostra como entrar, com conta espera e tenta de novo
 * sozinha, e depois do prazo diz que não achou e leva de volta à lista de comunidades.
 *
 * @param {{communityId: string, tab: string, user: string}} request Pedido de tela.
 * @returns {void}
 */
function showMissingCommunity(request) {
  const { communityId, tab, user } = request;
  const main = render.renderShell(makeShellProps(user, "communities", "Comunidade"));
  showLinkVisitorState(main, {
    what: "comunidade",
    key: `comunidade:${communityId}`,
    backHref: "#/communities",
    backLabel: "Ver as comunidades",
    probe: async () => Boolean(await loadCommunityState(request, { localOnly: true }) || await loadCommunityState(request)),
    onArrived: () => { if (!communityPage(communityId)) void showCommunity(communityId, tab); },
  });
}

/**
 * Troca só o painel da aba, com a capa e a faixa no lugar.
 *
 * @param {HTMLElement} page Raiz da comunidade.
 * @param {HTMLElement} slot Lugar dos painéis.
 * @param {string} tab Aba pedida.
 * @param {object} tabProps Dados de {@link buildCommunityTabProps}.
 * @returns {void}
 */
function swapCommunityPanel(page, slot, tab, tabProps) {
  updateCommunityTabIndicator(page, tab);
  slot.innerHTML = renderCommunityPanels(tab, tabProps);
  attachCommunityListingHandlers(page);
  attachPostShareHandlers();
  bindCommunityPanelEvents({ main: page.parentElement || page, communityId: tabProps.communityId, meta: tabProps.meta, filteredTopics: tabProps.topics });
}

/** Página da comunidade que está na tela, se houver. @returns {HTMLElement|null} */
const communityPage = (communityId) => document.querySelector(`.community-vox-page[data-community-id="${communityId}"]`);

/**
 * Junta tudo o que a tela da comunidade mostra.
 *
 * @param {{communityId: string, tab: string, user: string}} request Pedido de tela.
 * @param {{localOnly?: boolean}} [options] Com `localOnly`, só o que há no aparelho e o que o servidor já mandou nesta visita, sem rede.
 * @returns {Promise<object|null>} Dados de {@link mountFullCommunityPage}, ou `null` se nenhuma fonte consultada conhece a comunidade.
 */
async function loadCommunityState({ communityId, tab, user }, options = {}) {
  const base = await loadCommunityMetaAndTopics(communityId, user, options);
  if (await isUnknownCommunity(communityId, base)) return null;
  const specifics = await loadCommunityTabSpecifics(communityId, tab, user, base.demo);
  const meta = withMergedCommercial(base.meta, specifics.proposals);
  const isMember = await isEnteredMember(communityId, user, meta, options);
  const recentPeople = await buildCommunityRecentPeople({ filteredTopics: base.filteredTopics, meta, user, isMember, tab, communityId });
  const memberCount = meta.memberCount != null ? Number(meta.memberCount)
    : (communityId === "vox" ? Math.max(1, recentPeople.length) : await countCommunityMembers(communityId, meta));
  const routeId = await localAccount.getRouteId(); // última espera: a conta não muda entre a comparação e a troca do painel
  return { communityId, tab, user, routeId, base, specifics, meta, isMember, recentPeople, memberCount };
}

/** Resumo do que a capa mostra: mudou, a página inteira é refeita. */
const coverSignature = ({ meta, isMember, base }) => JSON.stringify([{ ...meta, ownerPending: undefined }, isMember, base.isUserMod, base.heldCount]);

/**
 * Desenha a comunidade: só o painel da aba, se a página dela já está na tela com a mesma capa, ou a página inteira.
 *
 * @param {object} state Dados de {@link loadCommunityState}.
 * @param {{signal: AbortSignal}|null} routeScope Escopo da rota que pediu a tela.
 * @returns {Promise<boolean>} `true` se desenhou a página inteira.
 */
async function drawCommunity(state, routeScope) {
  const page = communityPage(state.communityId);
  const slot = page?.querySelector("#community-tab-content");
  const sameRole = [undefined, String(state.isMember)].includes(page?.dataset.member);
  if (slot && sameRole && [undefined, coverSignature(state)].includes(page.voxCover)) {
    page.voxTab = state.tab;
    page.voxAccount = state.routeId; // o painel novo é desta conta: é o texto dela que segura o próximo redesenho
    swapCommunityPanel(page, slot, state.tab, buildCommunityTabProps(state));
    return false;
  }
  await mountFullCommunityPage({ ...state, routeScope });
  return true;
}

/** Resumo do que o painel da aba mostra, sem as mídias (pesadas para comparar em celular simples). */
const panelSignature = ({ base, memberCount, recentPeople }) => JSON.stringify([memberCount, recentPeople.map((p) => p.routeId), base.filteredTopics.map((t) => [
  t.id, t.title, t.editedAt, t.repliesCount, t.lastReplyTs, t.isPinned, t.isLocked, t.inReview, t.newKeyHeld,
])]);

/** Abre a lista até ter ao menos as linhas que estavam abertas; para quando não há mais o que abrir. */
function reopenRows(page, rows) {
  const count = () => page?.querySelectorAll(".community-topic-row").length || 0;
  for (let shown = count(), before = -1; shown < rows && shown > before; shown = count()) {
    before = shown;
    page.querySelector(".btn-load-more-topics")?.click();
  }
}

/**
 * Guarda a busca, a ordem e quantas linhas a pessoa abriu na lista de tópicos.
 *
 * @returns {(page: HTMLElement|null) => void} Repõe as três na lista redesenhada.
 */
function keepListChoices() {
  const query = document.querySelector("#input-comm-topic-search")?.value;
  const sort = document.querySelector(".btn-sort-topic.active")?.dataset.sort;
  const rows = document.querySelectorAll(".community-topic-row").length;
  return (page) => {
    const sortBtn = sort && [...(page?.querySelectorAll(".btn-sort-topic") || [])].find((btn) => btn.dataset.sort === sort);
    if (sortBtn && !sortBtn.classList.contains("active")) sortBtn.click();
    reopenRows(page, rows);
    const search = query && page?.querySelector("#input-comm-topic-search");
    if (!search) return;
    search.value = query;
    search.dispatchEvent(new Event("input"));
  };
}

/**
 * Redesenha a mesma aba sem tirar a pessoa do lugar: rolagem, foco no título, busca, ordem e linhas abertas da lista ficam.
 *
 * @param {object} state Dados de {@link loadCommunityState}.
 * @param {{signal: AbortSignal}|null} routeScope Escopo da rota que pediu a tela.
 * @returns {Promise<boolean>} `true` se desenhou a página inteira.
 */
async function redrawInPlace(state, routeScope) {
  const top = globalThis.scrollY || 0;
  const onTitle = document.activeElement?.tagName === "H1";
  const restoreChoices = keepListChoices();
  const fullPage = await drawCommunity(state, routeScope);
  const page = communityPage(state.communityId);
  restoreChoices(page);
  const title = onTitle && page?.querySelector("h1");
  if (title) {
    title.setAttribute("tabindex", "-1");
    title.focus({ preventScroll: true });
  }
  if (top) globalThis.scrollTo?.(0, top);
  return fullPage;
}

/** Último pedido de tela: a resposta do servidor a um pedido anterior (outra aba, outra comunidade) não desenha nada. */
let lastRequest = null;

/** Espera depois de a pessoa sair da busca: o toque que tirou o foco do campo ainda precisa chegar ao que foi tocado. */
const AFTER_SEARCH_MS = 400;

/** O pedido ficou para trás: há outro mais novo, ou a pessoa saiu da comunidade. */
function isStale(request, routeScope) {
  const here = parseRoute();
  return lastRequest !== request || routeLeft(routeScope) || here.name !== "community" || here.id !== request.communityId;
}

/** A aba pedida já está na tela, desenhada para a mesma conta. */
const isSameTab = ({ communityId, tab, routeId }) => {
  const page = communityPage(communityId);
  return Boolean(page) && page.voxTab === tab && page.voxAccount === routeId;
};

/**
 * Diz se o redesenho tem de esperar quem escreve na busca, num comentário ou na assembleia; a tela é refeita, com os dados
 * de então, quando a pessoa termina. Vale só para a aba que já está na tela: o texto não prende a troca de aba, e o de outra
 * conta não segura nada.
 *
 * @param {{communityId: string, tab: string, user: string}} request Pedido de tela.
 * @param {{communityId: string, tab: string, routeId: string}} state Dados a desenhar; `routeId` é a conta local. O endereço da carteira não serve: é o mesmo para todas as contas do aparelho.
 * @param {{signal: AbortSignal}|null} routeScope Escopo da rota que pediu a tela.
 * @returns {boolean} `true` se ficou para depois: não desenhe agora.
 */
function mustWait(request, state, routeScope) {
  if (!isSameTab(state)) return false;
  const redraw = () => (isStale(request, routeScope) ? undefined : showCommunity(request.communityId, request.tab));
  const search = document.activeElement?.closest?.("#input-comm-topic-search");
  if (!search) return holdRedraw(redraw, "[data-assembly-form], .post-comment-composer");
  search.addEventListener("blur", () => setTimeout(redraw, AFTER_SEARCH_MS), { once: true });
  return true;
}

/**
 * Consulta o servidor com a tela já desenhada e a atualiza só se veio novidade e a pessoa continua nela.
 *
 * @param {{communityId: string, tab: string, user: string}} request Pedido que desenhou a tela.
 * @param {object|null} shown Dados que estão na tela; `null` se é o cartão de comunidade que ainda não chegou.
 * @param {{routeScope: {signal: AbortSignal}|null, mirror: boolean}} options Escopo da rota e se a lista completa vai para o espelho.
 * @returns {Promise<void>}
 */
async function refreshFromServer(request, shown, { routeScope, mirror }) {
  const fresh = await loadCommunityState(request);
  if (!fresh || isStale(request, routeScope)) return;
  if (mirror) void communityMirror.tryMirrorCommunityToRelay(fresh.meta, fresh.base.filteredTopics);
  const same = shown && coverSignature(fresh) === coverSignature(shown) && panelSignature(fresh) === panelSignature(shown);
  if (!same && !mustWait(request, fresh, routeScope)) await redrawInPlace(fresh, routeScope);
}

/**
 * Monta página da comunidade e suas abas (`posts`, `listings`, `governance`, `members`) com o que há no aparelho, sem
 * esperar o servidor; o que ele tiver de novo entra depois, na mesma tela.
 *
 * @param {string} communityId Identificador da comunidade.
 * @param {string} [tab="posts"] Aba ativa.
 * @returns {Promise<void|false>} `false` se a tela ficou como estava: o roteador não mexe em título, foco nem rolagem.
 */
export async function showCommunity(communityId, tab = "posts") {
  const routeScope = getRouteScope(); // antes do 1º await: depois dele já pode ser a rota seguinte
  markCommunitySeen(communityId);
  const user = await getActiveUser();
  const request = { communityId, tab, user };
  lastRequest = request;
  const local = await loadCommunityState(request, { localOnly: true });
  if (routeLeft(routeScope) || lastRequest !== request) return; // a pessoa já foi para outra rota ou pediu outra aba
  if (local && mustWait(request, local, routeScope)) return false;
  if (!local) showMissingCommunity(request);
  const draw = local && isSameTab(local) ? redrawInPlace : drawCommunity;
  const fullPage = local ? await draw(local, routeScope) : false;
  void refreshFromServer(request, local, { routeScope, mirror: fullPage && tab === "posts" }).catch(() => {}); // sem servidor, fica o que há no aparelho
}
