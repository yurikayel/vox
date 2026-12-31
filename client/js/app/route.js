/** @file Hash router — dispatches to screen modules. */
import { parseRoute, routeTitle } from "./route-parse.js";
import { beginAreaMount, getRouteScope, routeLeft, setRoute, setRouteScope, settleAreaMount } from "./navigation.js";
import { checkCantinaGate } from "./onboarding.js";
import { showHome, showCommunities, showTagFeed } from "./screens-home.js";
import { showPeople, showConnect } from "./screens-people.js";
import { showNetworkSettings, showStewardWizard, showLinkedAccounts } from "./screens-network.js";
import { showDmList, showDmThread } from "./screens-dm.js";
import { showStatus } from "./screens-status.js";
import { showNetworkWizard, showBackupWizard, showWalletWizard } from "./screens-guided.js";
import { showSyncScreen } from "./screens-sync.js";
import { showRecoveryPhrase } from "./screens-phrase.js";
import { showGuardians } from "./screens-guardians.js";
import { showGuardianRecover, showGuardianReturn } from "./screens-guardian-return.js";
import { showNotFound } from "./screens-not-found.js";
import { getActiveUser, makeShellProps } from "./context.js";
import { renderShell } from "../render/shell.js";
import { createScope } from "../shared/signals.js";
import { lazyModule, setFailureShell } from "./lazy-module.js";

// Escopo reativo da rota atual (descartado antes de montar a próxima) mora em `navigation.js`, onde as telas o
// leem sem importar o roteador. Em telas async, capture o 2º argumento do handler (`handler(route, scope)`) ou
// `getRouteScope()` **antes** de qualquer `await`.
export { getRouteScope } from "./navigation.js";

/** Voxpédia: `import()` que lembra só o sucesso; sem rede na 1ª vez a tela mostra o aviso com "Tentar de novo". */
export const voxpediaView = lazyModule(() => import("./screens-voxpedia.js"));
/** Ajuda e teste: igual à Voxpédia (`lazy-module.js`). */
export const ajudaTesteView = lazyModule(() => import("./screens-ajuda-teste.js"));
/** Telas de compor: fora do boot; no precache, então abrem sem rede depois da instalação. */
export const composeView = lazyModule(() => import("./screens-compose.js"));
/** Perfil, arroba, carteira e Pix: fora do boot; no precache, então abrem sem rede depois da instalação. */
export const profileView = lazyModule(() => import("./screens-profile.js"));
/** Votação (painel e página da proposta): fora do boot; no precache, então votar sem rede segue funcionando. */
export const voteView = lazyModule(() => import("./screens-vote.js"));
/** Página da comunidade: fora do boot; no precache, então abre sem rede depois da instalação. */
export const communityView = lazyModule(() => import("./screens-community.js"));
/** Tela de detalhe do tópico: fora do boot; no precache, então abre sem rede depois da instalação. */
export const topicView = lazyModule(() => import("./community-topic-screen.js"));
/** Avisos da comunidade e novo aviso: fora do precache; sem rede na 1ª vez, o aviso com "Tentar de novo". */
export const avisoView = lazyModule(() => import("./aviso-flow.js"));
/** Sobre & DPO: igual aos avisos. */
export const aboutView = lazyModule(() => import("../render/about.js"));

/**
 * Entrada da tabela de rotas para uma tela sob demanda. `prepare` carrega o módulo antes de a transição de tela começar
 * (ela congela a página enquanto espera) e devolve a função que desenha a tela, ou o aviso se a carga falhar.
 *
 * @template M
 * @param {{ prepare: (run: (view: M) => unknown) => Promise<() => unknown> }} lazyView Tela criada por `lazyModule`.
 * @param {(view: M, route: object) => unknown} draw Desenha a tela com o módulo carregado.
 * @returns {{ prepare: (route: object) => Promise<() => unknown> }}
 */
function lazyRoute(lazyView, draw) {
  return { prepare: (route) => lazyView.prepare((view) => draw(view, route)) };
}

/**
 * Casca do app para o aviso de uma tela que não carregou, quando não há nenhuma na página (link direto, vindo da Mesa).
 *
 * @param {() => boolean} left Diz se a pessoa já saiu da rota.
 * @returns {Promise<HTMLElement|null>} O miolo da tela, ou `null` se ela já saiu.
 */
async function mountShellForFailure(left) {
  const user = await getActiveUser();
  return left() ? null : renderShell(makeShellProps(user, ""));
}

/** @type {Promise<typeof import("./screens-labs.js")>|null} */
let labsRoute = null;

/**
 * Carrega sob demanda as telas de laboratório.
 *
 * @returns {Promise<object>}
 */
function loadLabsRoute() {
  labsRoute ??= import("./screens-labs.js");
  return labsRoute;
}

/** @type {Promise<typeof import("./screens-guardian-link.js")>|null} */
let guardianLinkRoute = null;

/**
 * Carrega sob demanda as telas do vínculo com responsável e da ajuda.
 *
 * @returns {Promise<object>}
 */
function loadGuardianLinkRoute() {
  guardianLinkRoute ??= import("./screens-guardian-link.js");
  return guardianLinkRoute;
}

/** A tela de espera do menor sem vínculo não pode cobrir a rota que leva ao vínculo nem a de ajuda. */
function dropGuardianWait() {
  document.getElementById("guardian-wait-overlay")?.remove();
}

/** @type {Promise<typeof import("./screens-posse-return.js")>|null} */
let posseReturnRoute = null;

/**
 * Carrega sob demanda a tela read-first de caminho de volta POSSE (`PM-105`).
 *
 * @returns {Promise<object>}
 */
function loadPosseReturnRoute() {
  posseReturnRoute ??= import("./screens-posse-return.js");
  return posseReturnRoute;
}

/**
 * Desenha a tela `#/sobre` (`LAN-03`) dentro da casca.
 *
 * @param {typeof import("../render/about.js")} view Módulo da página, já carregado.
 * @returns {Promise<void>}
 */
async function showAbout(view) {
  const main = renderShell(makeShellProps(await getActiveUser(), "", "Sobre & DPO"));
  if (main) main.innerHTML = view.renderAboutPage();
}

const ROUTE_DISPATCH_TABLE = {
  home: (r) => showHome(r.feed),
  vote: lazyRoute(voteView, (view) => view.showVote()),
  "tag-feed": (r) => showTagFeed(r.slug),
  communities: () => showCommunities(),
  people: (r) => showPeople(r.query),
  connect: (r) => showConnect(r.routeId, r.invite),
  perfil: lazyRoute(profileView, (view, r) => view.showProfile(null, r.tab)),
  "pix-lookup": lazyRoute(profileView, (view, r) => view.showPixLookup(r.query)),
  "network-settings": () => showNetworkSettings(),
  "linked-accounts": () => showLinkedAccounts(),
  "steward-wizard": () => showStewardWizard(),
  "handle-lookup": lazyRoute(profileView, (view, r) => view.showHandleLookup(r.slug)),
  "dm-list": () => showDmList(),
  "dm-thread": (r) => showDmThread(r.address),
  voxpedia: lazyRoute(voxpediaView, (view) => view.showVoxpedia()),
  about: lazyRoute(aboutView, (view) => showAbout(view)),
  download: () => { window.location.href = "download.html"; },
  "ajuda-teste": lazyRoute(ajudaTesteView, (view) => view.showAjudaTeste()),
  status: () => showStatus(),
  "labs-frames": async () => { (await loadLabsRoute()).showLabsFrames(); },
  "labs-mofn": async () => { (await loadLabsRoute()).showLabsMofn(); },
  "labs-dungeon": async (_r, scope) => { (await loadLabsRoute()).showLabsDungeon(scope); },
  "ficha-ver": async (r) => { (await import("./screens-ficha-ver.js")).showFichaVer(r); },
  dungeon: async (r, scope) => { (await loadLabsRoute()).showDungeonScreen(r, scope); },
  community: lazyRoute(communityView, (view, r) => view.showCommunity(r.id, r.tab)),
  "community-avisos": lazyRoute(avisoView, (view, r) => view.showAvisos(r.communityId)),
  "compose-aviso": lazyRoute(avisoView, (view, r) => view.showComposeAviso(r.communityId)),
  proposal: lazyRoute(voteView, (view, r) => view.showProposal(r.communityId, r.proposalId)),
  topic: lazyRoute(topicView, (view, r) => view.showTopic(r.id, r.communityId)),
  "posse-return": async (r) => { (await loadPosseReturnRoute()).showPosseReturn(r); },
  profile: lazyRoute(profileView, (view, r) => view.showProfile(r.address, r.tab)),
  wallet: lazyRoute(profileView, (view) => view.showWallet()),
  "wallet-wizard": () => showWalletWizard(),
  "network-wizard": () => showNetworkWizard(),
  "backup-wizard": () => showBackupWizard(),
  "recovery-phrase": () => showRecoveryPhrase(),
  guardians: () => showGuardians(),
  "guardian-return": (r) => showGuardianReturn(r.query),
  "guardian-recover": () => showGuardianRecover(),
  "guardian-link": async () => { dropGuardianWait(); (await loadGuardianLinkRoute()).showGuardianLink(); },
  "urgent-help": async () => { dropGuardianWait(); (await loadGuardianLinkRoute()).showUrgentHelp(); },
  "compose-community": lazyRoute(composeView, (view) => { view.showComposeCommunity(); }),
  "compose-listing": lazyRoute(composeView, (view, r) => { view.showComposeListing(r.communityId); }),
  "compose-proposal": lazyRoute(composeView, (view, r) => { view.showComposeProposal(r.communityId); }),
  "compose-topic": lazyRoute(composeView, (view, r) => { view.showComposeTopic(r.communityId); }),
  "compose-reply": lazyRoute(composeView, (view, r) => { view.showComposeReply(r.topicId, r.communityId, r.parentId); }),
  sync: (r) => showSyncScreen(r),
  "not-found": () => showNotFound(),
};

/**
 * Atualiza `document.title` e move o foco para o h1 da tela (tabindex -1, sem entrar na ordem de Tab).
 * Sem h1 na tela, o foco não se mexe.
 *
 * @param {{name?: string}} route Descritor da rota aplicada.
 * @param {Document} [doc] Documento (injetável nos testes).
 * @returns {boolean} `true` se um h1 recebeu o foco.
 */
export function announceRoute(route, doc = globalThis.document) {
  if (!doc) return false;
  doc.title = routeTitle(route);
  const h1 = doc.querySelector("#app-root h1") || doc.querySelector("h1");
  if (!h1) return false;
  if (!h1.hasAttribute("tabindex")) h1.setAttribute("tabindex", "-1");
  h1.focus({ preventScroll: true });
  return true;
}

const MAX_SCROLL_HISTORY = 50;
const scrollByHash = new Map();
let lastRenderedHash = "";
let pendingPopHash = null;

/**
 * Hash da rota atual, ou `#/` quando não há.
 *
 * @param {Window} [win=globalThis.window] Janela a consultar.
 * @returns {string}
 */
function currentRouteHash(win = globalThis.window) {
  return win?.location?.hash || "#/";
}

/**
 * Guarda a posição de rolagem vertical da rota atual (para restauração ao voltar no histórico).
 * @param {string} hash Hash da rota que está saindo da tela.
 * @param {Window} [win=globalThis.window] Janela alvo (injetável nos testes).
 * @returns {void}
 */
export function rememberRouteScroll(hash, win = globalThis.window) {
  if (!hash || !win) return;
  scrollByHash.delete(hash);
  scrollByHash.set(hash, Number(win.scrollY) || 0);
  if (scrollByHash.size > MAX_SCROLL_HISTORY) {
    scrollByHash.delete(scrollByHash.keys().next().value);
  }
}

/**
 * Restaura o scroll salvo em retorno pelo histórico (`popstate`) ou sobe para o topo em rota nova.
 * @param {string} hash Hash da rota recém-montada.
 * @param {boolean} isBack `true` quando a navegação veio de `popstate`.
 * @param {Window} [win=globalThis.window] Janela alvo (injetável nos testes).
 * @returns {number} Posição vertical aplicada.
 */
export function restoreRouteScroll(hash, isBack, win = globalThis.window) {
  const y = isBack && scrollByHash.has(hash) ? scrollByHash.get(hash) : 0;
  win?.scrollTo?.(0, y);
  return y;
}

/**
 * Limpa a memória de rolagem entre rotas (uso em testes).
 * @returns {void}
 */
export function __resetRouteScrollForTests() {
  scrollByHash.clear();
  lastRenderedHash = "";
  pendingPopHash = null;
}

/**
 * Indica se a navegação pode usar View Transitions (API presente e sem `prefers-reduced-motion`).
 *
 * @param {Document} [doc=globalThis.document] Documento alvo (injetável nos testes).
 * @param {typeof globalThis} [env=globalThis] Ambiente com `matchMedia` (injetável nos testes).
 * @returns {boolean}
 */
export function canUseViewTransition(doc = globalThis.document, env = globalThis) {
  if (typeof doc?.startViewTransition !== "function") return false;
  return !env?.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
}

/**
 * Executa a troca de tela dentro de `document.startViewTransition` quando permitido,
 * mantendo fallback imediato e seguro caso a API esteja indisponível ou lance erro.
 *
 * @template T
 * @param {() => Promise<T>|T} update Callback que atualiza `#app-main`, `announceRoute` e scroll.
 * @param {Document} [doc=globalThis.document] Documento alvo (injetável nos testes).
 * @param {typeof globalThis} [env=globalThis] Ambiente com `matchMedia` (injetável nos testes).
 * @returns {Promise<T>}
 */
export async function runWithViewTransition(update, doc = globalThis.document, env = globalThis) {
  if (!canUseViewTransition(doc, env)) return await update();
  let pending = null;
  try {
    const transition = doc.startViewTransition(() => {
      pending = (async () => await update())();
      return pending;
    });
    transition?.ready?.catch?.(() => {});
    transition?.finished?.catch?.(() => {});
    if (transition?.updateCallbackDone) await transition.updateCallbackDone;
  } catch (err) {
    if (pending) return await pending;
    void err;
  }
  return pending ? await pending : await update();
}

/** Fecha a folha do menu ⋯ se ela já foi carregada e está aberta. */
function closePostMoreMenu() {
  if (!document.getElementById("post-more-sheet")?.classList.contains("is-open")) return;
  void import("./post-more-menu.js").then((m) => m.closePostMoreMenu()).catch(() => {});
}

/**
 * Aplica a rota atual: fecha menus, checa portão, desmonta a tela anterior (escopo da rota), despacha, restaura a
 * rolagem e, no fim, desmonta as áreas de tela que a rota nova não reivindicou (`onAreaUnmount` em `navigation.js`).
 *
 * @returns {Promise<void>}
 */
export async function routeImpl() {
  const nextHash = currentRouteHash();
  if (lastRenderedHash && lastRenderedHash !== nextHash) rememberRouteScroll(lastRenderedHash);
  const isBack = pendingPopHash !== null && pendingPopHash === nextHash;
  pendingPopHash = null;

  closePostMoreMenu();
  checkCantinaGate();
  getRouteScope()?.dispose?.();
  const scope = createScope();
  setRouteScope(scope);
  const r = parseRoute();
  const handler = ROUTE_DISPATCH_TABLE[r.name] || ((_route, _scope) => showHome());
  const claim = beginAreaMount();
  try {
    const draw = handler.prepare ? await handler.prepare(r) : () => handler(r, scope);
    if (routeLeft(scope)) return undefined; // a pessoa saiu enquanto a tela carregava
    return await runWithViewTransition(async () => {
      const result = await draw();
      if (result === false) return result; // a tela esperou quem digita: título, foco e rolagem ficam
      if (routeLeft(scope)) return result; // carga atrasada de uma rota que já ficou para trás: título, foco e rolagem são da nova
      announceRoute(r);
      lastRenderedHash = nextHash;
      restoreRouteScroll(nextHash, isBack);
      return result;
    });
  } finally {
    settleAreaMount(claim); // a tela nova já reivindicou a sua área; as outras fecham o que abriram
  }
}

/**
 * Registra {@link routeImpl} no desvio de {@link navigation.route} e a casca usada pelo aviso de carga que falhou.
 *
 * @returns {void}
 */
export function wireRoute() {
  setRoute(routeImpl);
  setFailureShell(mountShellForFailure);
}

/**
 * Re-rota quando o hash da URL muda e marca retornos pelo histórico (`popstate`).
 *
 * @returns {void}
 */
export function setupHashchangeListener() {
  window.addEventListener("popstate", () => {
    pendingPopHash = currentRouteHash();
  });
  window.addEventListener("hashchange", () => routeImpl());
}
