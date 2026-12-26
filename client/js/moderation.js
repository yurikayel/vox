/**
 * @file Moderação no aparelho: ações de moderação da comunidade (ocultar, banir, fixar, travar, arquivar por denúncia
 * ou pelo moderador natural) aplicadas ao feed, e as listas pessoais: bloqueados (por conta), silenciados e posts
 * em quarentena local (deste aparelho). Nada aqui apaga conteúdo da malha ou do permaweb: só decide o que este aparelho mostra e ecoa.
 */

import { REVIEW_HIDE_ACTION } from "./report-review.js";
import { accountsOnDevice, activeRouteId, BLOCKED_KEY, mergeData, readAccountData, sharedDataHeirs, writeAccountData } from "./social.js";
export { analyzePrePublishAdvisory, renderLocalAdvisoryBanner } from "./shared/local-advisory.js";

/**
 * Junta as ações de moderação de uma comunidade: as gravadas neste aparelho e as do índice remoto (GraphQL), sem
 * repetir id, mais os arquivamentos do moderador natural quando o carregador estiver ligado. Toda ação que vem de
 * fora perde a marca `naturalVerified`; só o carregador do aparelho a constrói.
 * @param {string} communityId Identificador da comunidade.
 * @param {{localOnly?: boolean}} [options] Com `localOnly`, o índice remoto vale pela última resposta desta visita, sem rede.
 * @returns {Promise<object[]>} Ações de moderação; falha de leitura local ou remota vira lista vazia daquela fonte.
 */
export async function fetchModActions(communityId, options = {}) {
  let localActions = [];
  try {
    const { getLocalPosts } = await import("./cache-node.js");
    localActions = await getLocalPosts({ type: "mod-action", communityId });
  } catch {}

  let remoteActions = [];
  try {
    const { fetchModActions: gqlFetchModActions } = await import("./graphql.js");
    remoteActions = await gqlFetchModActions(communityId, options);
  } catch {}

  const seen = new Set();
  const merged = [];
  for (const a of localActions) {
    seen.add(a.id);
    merged.push({ ...a, owner: a.author || a.owner, naturalVerified: false });
  }
  for (const a of remoteActions) {
    if (!seen.has(a.id)) {
      seen.add(a.id);
      merged.push({ ...a, naturalVerified: false });
    }
  }
  return [...merged, ...(await naturalHideActions(communityId, merged, options))];
}

/** PM-83: quem constrói os arquivamentos firmes conferidos; a camada `app` liga na partida (ADR-035). */
let naturalHideLoader = null;

/**
 * Liga o carregador de arquivamentos de moderadores naturais (PM-83). A camada `app` chama na partida, para que
 * esta camada de base não importe fluxos de `app/` (ADR-035).
 * @param {((communityId: string, modActions: object[], options: {localOnly?: boolean}) => Promise<object[]>)|null} fn Carregador, ou `null` para desligar.
 * @returns {void}
 */
export function setNaturalHideLoader(fn) {
  naturalHideLoader = typeof fn === "function" ? fn : null;
}

/** PM-83: arquivamentos firmes de moderadores naturais, já conferidos (só com a flag de laboratório). */
async function naturalHideActions(communityId, modActions, options) {
  if (!naturalHideLoader) return [];
  try {
    return await naturalHideLoader(communityId, modActions, options);
  } catch {
    return [];
  }
}

/**
 * Lista de moderadores a partir do campo da comunidade (texto separado por vírgula ou lista).
 * @param {string|string[]} [rawModerators=""] Moderadores como vieram dos metadados.
 * @returns {string[]} Identificadores aparados, sem vazios; tipo desconhecido vira lista vazia.
 */
export function parseModerators(rawModerators = "") {
  if (!rawModerators) return [];
  if (Array.isArray(rawModerators)) {
    return rawModerators.map((s) => String(s).trim()).filter(Boolean);
  }
  if (typeof rawModerators !== "string") return [];
  return rawModerators
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Indica se a conta é dona ou moderadora da comunidade (comparação sem diferenciar maiúsculas).
 * @param {string} userAddress Conta a conferir.
 * @param {string} communityOwner Dono da comunidade.
 * @param {string|string[]} [rawModerators=""] Moderadores como vieram dos metadados.
 * @returns {boolean} Verdadeiro para o dono ou um moderador listado; falso sem conta.
 */
export function isModerator(userAddress, communityOwner, rawModerators = "") {
  if (!userAddress) return false;
  if (communityOwner && userAddress.toLowerCase() === communityOwner.toLowerCase()) {
    return true;
  }
  const list = parseModerators(rawModerators);
  return list.some((m) => m.toLowerCase() === userAddress.toLowerCase());
}

/**
 * Monta o conjunto de moderadores válidos (dono e lista informada).
 * @param {string} [communityOwner=""] Dono da comunidade
 * @param {string} [rawModerators=""] Lista bruta de moderadores
 * @returns {Set<string>} Endereços em minúsculas.
 */
function buildValidModeratorsSet(communityOwner = "", rawModerators = "") {
  const validModerators = new Set();
  if (communityOwner) validModerators.add(communityOwner.toLowerCase());
  for (const m of parseModerators(rawModerators)) {
    validModerators.add(m.toLowerCase());
  }
  return validModerators;
}

/**
 * Arquivamento natural: escondido como "em revisão"; vale só para posts do afilhado. Construído no aparelho.
 * Se a moderação já escondeu o post, a decisão dela fica como está: o arquivamento natural não a substitui.
 */
function applyNaturalHide(state, act) {
  if (state.hiddenTargets.has(act.target) && !state.naturalAuthors.has(act.target)) return;
  state.hiddenTargets.add(act.target);
  state.reviewTargets.set(act.target, Number(act.ts) || 0);
  state.naturalAuthors.set(act.target, String(act.targetAuthor || "").toLowerCase());
}

const MOD_ACTION_APPLY = Object.freeze({
  hide: (s, t) => { s.hiddenTargets.add(t); s.reviewTargets.delete(t); s.naturalAuthors.delete(t); },
  [REVIEW_HIDE_ACTION]: (s, t, ts) => { s.hiddenTargets.add(t); s.reviewTargets.set(t, ts); s.naturalAuthors.delete(t); },
  unhide: (s, t) => { s.hiddenTargets.delete(t); s.reviewTargets.delete(t); s.naturalAuthors.delete(t); },
  ban: (s, t) => s.bannedOwners.add(t.toLowerCase()),
  unban: (s, t) => s.bannedOwners.delete(t.toLowerCase()),
  pin: (s, t) => s.pinState.set(t, true),
  unpin: (s, t) => s.pinState.set(t, false),
  lock: (s, t) => s.lockState.set(t, true),
  unlock: (s, t) => s.lockState.set(t, false),
});

/** Fail-closed: sem dono/moderadores conhecidos, nenhuma ação de terceiros é aplicada. */
function collectModerationState(actions, validModerators) {
  const state = { hiddenTargets: new Set(), reviewTargets: new Map(), bannedOwners: new Set(), pinState: new Map(), lockState: new Map(), naturalAuthors: new Map() };
  const sortedActions = [...actions].sort((a, b) => (Number(a.ts) || 0) - (Number(b.ts) || 0));
  for (const act of sortedActions) {
    if (act.naturalVerified === true && act.action === "natural-hide" && act.target) {
      applyNaturalHide(state, act);
      continue;
    }
    const actOwner = (act.owner || act.author || "").toLowerCase();
    const apply = Object.hasOwn(MOD_ACTION_APPLY, act.action) ? MOD_ACTION_APPLY[act.action] : null;
    if (!actOwner || !validModerators.has(actOwner) || !act.target || !apply) continue;
    apply(state, act.target, Number(act.ts) || 0);
  }
  return state;
}

/** PM-69: item arquivado por denúncia continua visível, marcado "em revisão", para o autor e para a moderação. */
function canSeeInReview(item, reviewTargets, viewerKey, viewerIsMod) {
  if (!viewerKey || !reviewTargets.has(item.id)) return false;
  return viewerIsMod || String(item.owner || item.author || "").toLowerCase() === viewerKey;
}

/**
 * Arquivamento natural só vale sobre post do afilhado: sobre post de outra pessoa, não esconde nada.
 * `naturalAuthors` só tem posts escondidos apenas pelo arquivamento natural; o que a moderação escondeu não passa por aqui.
 */
function keepNaturalHidesOnTheirAuthor(items, state) {
  for (const [postId, author] of state.naturalAuthors) {
    const item = items.find((i) => i.id === postId);
    if (item && String(item.owner || item.author || "").toLowerCase() !== author) state.hiddenTargets.delete(postId);
  }
}

/**
 * Aplica ao feed as ações de moderação válidas, em ordem de data. Só valem ações do dono ou de um moderador (sem
 * nenhum conhecido, nenhuma ação de terceiros vale) e arquivamentos naturais construídos no aparelho. Post oculto
 * some, salvo o arquivado "em revisão", que o autor e a moderação continuam vendo marcado (`inReview`).
 * @param {object[]} items Posts do feed.
 * @param {object[]} [actions=[]] Ações de moderação (ver `fetchModActions`).
 * @param {string} [communityOwner=""] Dono da comunidade.
 * @param {string|string[]} [rawModerators=""] Moderadores da comunidade.
 * @param {string} [viewer=""] Conta de quem está vendo.
 * @returns {object[]} Posts visíveis, com `isPinned`, `isLocked` e a marca de revisão aplicados.
 */
export function applyFilters(items, actions = [], communityOwner = "", rawModerators = "", viewer = "") {
  if (!Array.isArray(items) || !items.length) return [];
  if (!Array.isArray(actions) || !actions.length) return items;

  const validModerators = buildValidModeratorsSet(communityOwner, rawModerators);
  const state = collectModerationState(actions, validModerators);
  keepNaturalHidesOnTheirAuthor(items, state);
  const { hiddenTargets, reviewTargets, bannedOwners, pinState, lockState } = state;
  const viewerKey = String(viewer || "").toLowerCase();
  const viewerIsMod = Boolean(viewerKey) && validModerators.has(viewerKey);

  return items
    .filter((item) => {
      if (hiddenTargets.has(item.id)) return canSeeInReview(item, reviewTargets, viewerKey, viewerIsMod);
      if (item.owner && bannedOwners.has(item.owner.toLowerCase())) return false;
      return true;
    })
    .map((item) => {
      const isPinned = pinState.has(item.id) ? pinState.get(item.id) : item.isPinned;
      const isLocked = lockState.has(item.id) ? lockState.get(item.id) : item.isLocked;
      const review = hiddenTargets.has(item.id) ? { inReview: true, reviewSince: reviewTargets.get(item.id) } : null;
      if (review || isPinned !== item.isPinned || isLocked !== item.isLocked) {
        return { ...item, isPinned, isLocked, ...review };
      }
      return item;
    });
}

/**
 * Tópico aberto por link direto: quem não pode vê-lo recebe `archived: true` (a tela mostra "arquivado").
 * A moderação continua abrindo tópicos ocultos, marcados com `hiddenForOthers`.
 * @param {object} topic Tópico aberto.
 * @param {object[]} [actions=[]] Ações de moderação da comunidade.
 * @param {string} [communityOwner=""] Dono da comunidade.
 * @param {string|string[]} [rawModerators=""] Moderadores da comunidade.
 * @param {string} [viewer=""] Conta de quem está vendo.
 * @returns {object} O tópico com os filtros aplicados, ou uma cópia com `archived: true` para quem não pode vê-lo.
 */
export function filterTopicForViewer(topic, actions = [], communityOwner = "", rawModerators = "", viewer = "") {
  if (!topic) return topic;
  const [visible] = applyFilters([topic], actions, communityOwner, rawModerators, viewer);
  if (visible) return visible;
  if (isModerator(viewer, communityOwner, rawModerators)) return { ...topic, hiddenForOthers: true };
  return { ...topic, archived: true };
}

const MUTED_STORAGE = "vox-moderation-muted-v1";
/** Chave do `localStorage` com os ids de posts em quarentena local. */
export const QUARANTINE_STORAGE_KEY = "vox-quarantine-posts-v1";
/** Chave do `localStorage` com os ids de posts borrados localmente neste aparelho. */
export const BLURRED_STORAGE_KEY = "vox-blurred-posts-v1";
/** Rótulo da ação de quarentena local no menu do post. */
export const QUARANTINE_ACTION_LABEL = "Quarentena local / não ecoar";
/** Explicação curta do que a quarentena local faz (e do que não faz). */
export const QUARANTINE_HINT =
  "Só neste aparelho. Não apaga o permaweb nem é ban da plataforma.";

/**
 * Lê uma lista do `localStorage`; se falhar, devolve lista vazia.
 * @param {string} key Chave
 * @returns {Array} Lista lida.
 */
function loadStorage(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

/**
 * Grava uma lista no `localStorage`; se falhar, segue sem gravar.
 * @param {string} key Chave
 * @param {Array} list Lista
 */
function saveStorage(key, list) {
  try {
    localStorage.setItem(key, JSON.stringify(list));
  } catch {}
}

/**
 * Entradas aproveitáveis de uma lista de contas; o que veio com erro sai. Conta solta em texto vira entrada.
 * @param {*} list Lista guardada ou importada.
 * @returns {object[]} Entradas com `routeId` em texto; vazia se não for lista.
 */
function validEntries(list) {
  if (!Array.isArray(list)) return [];
  return list.map((e) => (typeof e === "string" ? { routeId: e } : e)).filter((e) => e?.routeId && typeof e.routeId === "string");
}

/**
 * Junta duas listas de contas; a entrada nova substitui a da mesma conta.
 * @param {object[]} current Lista guardada.
 * @param {object[]} added Entradas novas.
 * @returns {object[]}
 */
const joinEntries = (current, added) => [...new Map([...current, ...added].map((e) => [e.routeId, e])).values()];

/**
 * Passa a cada conta o que está na chave sem conta e só então a apaga. Lança se não couber: nada se perde e a próxima leitura
 * tenta de novo. Quem já copiou na primeira passagem não recebe outra vez, para um desbloqueio não ser desfeito.
 */
function splitOldBlocks() {
  const active = activeRouteId();
  if (!active) return;
  const ids = [...new Set([active, ...Object.keys(accountsOnDevice())])].sort();
  const old = localStorage.getItem(BLOCKED_KEY);
  const before = localStorage.getItem(`${BLOCKED_KEY}:contas`);
  const seen = JSON.parse(before || "null");
  for (const id of old === null ? [] : sharedDataHeirs(seen, active, ids)) {
    const mine = localStorage.getItem(`${BLOCKED_KEY}:${id}`);
    if (mine === null || seen) localStorage.setItem(`${BLOCKED_KEY}:${id}`, mergeData(BLOCKED_KEY, mine, old));
  }
  const now = JSON.stringify({ last: active, known: ids });
  if (now !== before) localStorage.setItem(`${BLOCKED_KEY}:contas`, now);
  if (old !== null) localStorage.removeItem(BLOCKED_KEY);
}

/**
 * Lê a lista de bloqueados, que era do aparelho inteiro e passou a ser de cada conta. Sem espaço para separar, o que está na chave sem conta
 * segue valendo.
 * @param {string} routeId Conta, ou "" para a ativa.
 * @returns {string|null} Texto guardado, ou `null`.
 */
function readBlocked(routeId) {
  try {
    splitOldBlocks();
  } catch {
    /* armazenamento cheio: a próxima leitura tenta de novo */
  }
  const mine = readAccountData(BLOCKED_KEY, routeId);
  const old = localStorage.getItem(BLOCKED_KEY);
  const pending = old !== null && localStorage.getItem(`${BLOCKED_KEY}:contas`) !== null && (!routeId || routeId === activeRouteId());
  return pending ? mergeData(BLOCKED_KEY, mine, old) : (mine ?? old);
}

/**
 * Grava a lista de bloqueados da conta ativa. O que ainda estava na chave sem conta já veio na
 * leitura; ela sai, para não trazer de volta o que a pessoa acabou de tirar.
 * @param {string} value Texto a guardar.
 * @returns {boolean} `true` se gravou.
 */
function writeBlocked(value) {
  if (!writeAccountData(BLOCKED_KEY, value)) return false;
  if (activeRouteId() && localStorage.getItem(`${BLOCKED_KEY}:contas`) !== null) localStorage.removeItem(BLOCKED_KEY);
  return true;
}

/**
 * Conta cuja lista vale: endereço de carteira não tem lista própria e usa a da conta ativa.
 * @param {string} owner Rota pedida, ou "".
 * @returns {string} `vx_…`, ou "" para a conta ativa.
 */
const blockListOwner = (owner) => (String(owner || "").startsWith("vx_") ? owner : "");

/**
 * Contas que uma conta bloqueou. Outra conta do mesmo aparelho tem a lista dela.
 * @param {string} [owner=""] Conta dona da lista; sem ela, a ativa.
 * @returns {{routeId: string, reason: string, blockedAt: number}[]} Lista guardada; vazia se não houver ou falhar a leitura.
 */
export function getBlockedUsers(owner = "") {
  try {
    return validEntries(JSON.parse(readBlocked(blockListOwner(owner)) || "[]"));
  } catch {
    return [];
  }
}

/**
 * Indica se a conta está bloqueada.
 * @param {string} routeId Conta a conferir.
 * @param {string} [owner=""] De quem é a lista: numa mensagem, a conta destinatária; sem ela, a ativa.
 * @returns {boolean} Verdadeiro se estiver na lista de bloqueados.
 */
export function isUserBlocked(routeId, owner = "") {
  if (!routeId) return false;
  return getBlockedUsers(owner).some((b) => b?.routeId === routeId);
}

/**
 * Bloqueia a conta para a conta ativa (substitui um bloqueio anterior da mesma conta). O que ela assina deixa de ser
 * mostrado e repassado por aqui, e as mensagens dela são descartadas.
 * @param {string} routeId Conta a bloquear.
 * @param {string} [reason=""] Motivo, guardado com até 100 caracteres.
 * @returns {boolean} Falso só sem conta.
 */
export function blockUser(routeId, reason = "") {
  if (!routeId) return false;
  const list = getBlockedUsers().filter((b) => b.routeId !== routeId);
  list.push({ routeId, reason: String(reason || "").slice(0, 100), blockedAt: Date.now() });
  writeBlocked(JSON.stringify(list));
  return true;
}

/**
 * Tira a conta da lista de bloqueados da conta ativa.
 * @param {string} routeId Conta a desbloquear.
 * @returns {boolean} Falso só sem conta.
 */
export function unblockUser(routeId) {
  if (!routeId) return false;
  const list = getBlockedUsers().filter((b) => b.routeId !== routeId);
  writeBlocked(JSON.stringify(list));
  return true;
}

/**
 * Contas silenciadas neste aparelho: somem do feed, mas o que assinam continua sendo repassado na malha.
 * @returns {{routeId: string, mutedAt: number}[]} Lista guardada; vazia se não houver ou falhar a leitura.
 */
export function getMutedUsers() {
  return validEntries(loadStorage(MUTED_STORAGE));
}

/**
 * Indica se a conta está silenciada neste aparelho.
 * @param {string} routeId Conta a conferir.
 * @returns {boolean} Verdadeiro se estiver na lista de silenciados.
 */
export function isUserMuted(routeId) {
  if (!routeId) return false;
  const list = getMutedUsers();
  return list.some((m) => m.routeId === routeId);
}

/**
 * Silencia a conta neste aparelho.
 * @param {string} routeId Conta a silenciar.
 * @returns {boolean} Falso só sem conta.
 */
export function muteUser(routeId) {
  if (!routeId) return false;
  const list = getMutedUsers().filter((m) => m.routeId !== routeId);
  list.push({ routeId, mutedAt: Date.now() });
  saveStorage(MUTED_STORAGE, list);
  return true;
}

/**
 * Tira a conta da lista de silenciados deste aparelho.
 * @param {string} routeId Conta a reativar.
 * @returns {boolean} Falso só sem conta.
 */
export function unmuteUser(routeId) {
  if (!routeId) return false;
  const list = getMutedUsers().filter((m) => m.routeId !== routeId);
  saveStorage(MUTED_STORAGE, list);
  return true;
}

/**
 * Indica se o que chega da malha assinado por esta conta deve ser descartado (conta bloqueada aqui).
 * @param {string} authorRouteId Autor do item recebido.
 * @returns {boolean} Verdadeiro para autor bloqueado.
 */
export function shouldDropGossip(authorRouteId) {
  if (!authorRouteId) return false;
  return isUserBlocked(authorRouteId);
}

/**
 * Converte o valor bruto em lista de ids de post.
 * @param {*} raw Valor bruto
 * @returns {string[]} Ids.
 */
function asPostIdList(raw) {
  if (!Array.isArray(raw)) return [];
  const ids = [];
  for (const item of raw) {
    const id = typeof item === "string" ? item : item?.id;
    if (id) ids.push(id);
  }
  return ids;
}

/**
 * Ids dos posts em quarentena local (aceita também o formato antigo, com objetos `{id}`).
 * @returns {string[]} Ids guardados neste aparelho.
 */
export function getQuarantinedPostIds() {
  return asPostIdList(loadStorage(QUARANTINE_STORAGE_KEY));
}

/**
 * Indica se o post está em quarentena local.
 * @param {string} postId Id do post.
 * @returns {boolean} Verdadeiro se estiver na quarentena.
 */
export function isPostQuarantined(postId) {
  if (!postId) return false;
  return getQuarantinedPostIds().includes(postId);
}

/**
 * Indica se este aparelho pode repassar o post na malha (tem id e não está em quarentena local).
 * @param {string} postId Id do post.
 * @returns {boolean} Verdadeiro se pode ecoar.
 */
export function canEchoPost(postId) {
  return Boolean(postId) && !isPostQuarantined(postId);
}

/**
 * Põe o post em quarentena local: some do feed e não é repassado por este aparelho. Não apaga nada em outro lugar.
 * @param {string} postId Id do post.
 * @returns {boolean} Falso só sem id.
 */
export function quarantinePost(postId) {
  if (!postId) return false;
  const ids = getQuarantinedPostIds().filter((id) => id !== postId);
  ids.push(postId);
  saveStorage(QUARANTINE_STORAGE_KEY, ids);
  return true;
}

/**
 * Tira o post da quarentena local.
 * @param {string} postId Id do post.
 * @returns {boolean} Falso só sem id.
 */
export function unquarantinePost(postId) {
  if (!postId) return false;
  const ids = getQuarantinedPostIds().filter((id) => id !== postId);
  saveStorage(QUARANTINE_STORAGE_KEY, ids);
  return true;
}

/**
 * Ids dos posts marcados como borrados localmente neste aparelho.
 * @returns {string[]} Ids guardados localmente.
 */
export function getBlurredPostIds() {
  return asPostIdList(loadStorage(BLURRED_STORAGE_KEY));
}

/**
 * Indica se o post está borrado localmente na visualização deste aparelho.
 * @param {string} postId Id do post.
 * @returns {boolean} Verdadeiro se o post estiver borrado localmente.
 */
export function isPostBlurredLocally(postId) {
  if (!postId) return false;
  return getBlurredPostIds().includes(postId);
}

/**
 * Aplica borrão local imediato (1 toque) ao post apenas neste aparelho, sem tocar servidor ou relay.
 * @param {string} postId Id do post.
 * @returns {boolean} Falso só sem id.
 */
export function blurPostLocally(postId) {
  if (!postId) return false;
  const ids = getBlurredPostIds().filter((id) => id !== postId);
  ids.push(postId);
  saveStorage(BLURRED_STORAGE_KEY, ids);
  return true;
}

/**
 * Remove o borrão local do post neste aparelho ("Mostrar novamente").
 * @param {string} postId Id do post.
 * @returns {boolean} Falso só sem id.
 */
export function unblurPostLocally(postId) {
  if (!postId) return false;
  const ids = getBlurredPostIds().filter((id) => id !== postId);
  saveStorage(BLURRED_STORAGE_KEY, ids);
  return true;
}

/**
 * Ação rápida local de 1 toque: borra e coloca o post em quarentena local neste aparelho
 * (some do feed e deixa de ser ecoável pela malha P2P), sem tocar servidor ou relay.
 * @param {string} postId Id do post.
 * @param {string} [reason=""] Motivo opcional registrado apenas no resumo de retorno (até 100 caracteres).
 * @returns {{ ok: boolean, postId: string, blurred: boolean, quarantined: boolean, localOnly: true, reason: string }}
 * Resumo da ocultação local imediata.
 */
export function quickHidePost(postId, reason = "") {
  if (!postId) {
    return { ok: false, postId: "", blurred: false, quarantined: false, localOnly: true, reason: "" };
  }
  const blurred = blurPostLocally(postId);
  const quarantined = quarantinePost(postId);
  return {
    ok: blurred && quarantined,
    postId,
    blurred,
    quarantined,
    localOnly: true,
    reason: String(reason || "").slice(0, 100),
  };
}

/**
 * Monta o conjunto de autores bloqueados ou silenciados.
 * @returns {Set<string>} Autores ocultos.
 */
function hiddenAuthorSet() {
  const blocked = getBlockedUsers().map((b) => b.routeId);
  const muted = getMutedUsers().map((m) => m.routeId);
  return new Set([...blocked, ...muted]);
}

/**
 * Diz se o post aparece no feed (nem oculto, nem de autor oculto).
 * @param {object} post Post
 * @param {Set<string>} hiddenAuthors Autores ocultos
 * @param {Set<string>} hiddenIds Posts ocultos
 * @returns {boolean} `true` se aparece.
 */
function isFeedPostVisible(post, hiddenAuthors, hiddenIds) {
  if (post?.id && hiddenIds.has(post.id)) return false;
  const author = post?.author || post?.owner || "";
  return !author || !hiddenAuthors.has(author);
}

/**
 * Tira do feed os posts de contas bloqueadas ou silenciadas e os posts em quarentena local.
 * @param {object[]} posts Posts do feed.
 * @returns {object[]} Posts visíveis neste aparelho; entrada que não é lista vira lista vazia.
 */
export function filterFeedPosts(posts) {
  if (!Array.isArray(posts)) return [];
  const hiddenAuthors = hiddenAuthorSet();
  const hiddenIds = new Set(getQuarantinedPostIds());
  return posts.filter((post) => isFeedPostVisible(post, hiddenAuthors, hiddenIds));
}

/**
 * Exporta as listas de bloqueados e silenciados deste aparelho, para levar a outro aparelho ou compartilhar.
 * @returns {string} JSON `vox-moderation-list` (versão 1) com `blocked`, `muted` e `exportedAt`.
 */
export function exportModerationBundle() {
  return JSON.stringify({
    voxVersion: 1,
    kind: "vox-moderation-list",
    blocked: getBlockedUsers(),
    muted: getMutedUsers(),
    exportedAt: Date.now(),
  }, null, 2);
}

/**
 * Junta às listas deste aparelho as de um pacote exportado; a entrada do pacote substitui a da mesma conta.
 * @param {string|object} bundleInput Pacote `vox-moderation-list`, em texto JSON ou objeto. Versões anteriores gravavam o texto
 * codificado duas vezes; esse arquivo também vale.
 * @returns {boolean} Falso se o pacote não puder ser lido ou não for desse tipo.
 */
export function importModerationBundle(bundleInput) {
  let parsed = bundleInput;
  try {
    for (let i = 0; i < 2 && typeof parsed === "string"; i++) parsed = JSON.parse(parsed);
  } catch {
    return false;
  }
  if (parsed?.kind !== "vox-moderation-list") return false;
  const [blocked, muted] = [validEntries(parsed.blocked), validEntries(parsed.muted)];
  if (blocked.length) writeBlocked(JSON.stringify(joinEntries(getBlockedUsers(), blocked)));
  if (muted.length) saveStorage(MUTED_STORAGE, joinEntries(getMutedUsers(), muted));
  return true;
}
