/**
 * @file Porteiro do host da Mesa (MVP-29/E1): corta o expulso e, com a admissão manual, segura na porta quem o Mestre
 * ainda não deixou entrar. As duas listas (`safety.expelled` e `safety.admitted`) são lidas do documento da campanha a
 * cada mensagem, então sobrevivem ao F5 do Mestre. Quem espera fica numa fila em memória, fora de `connectedPlayers`:
 * não recebe snapshot, `COMMIT_OP`, crônica nem blob, só a resposta neutra `PENDING`.
 * Não troca a `roomKey` (token de portador): quem a conhece ainda pode pedir para entrar, e por isso há teto na fila e
 * limite de taxa por remetente não admitido. No `BroadcastChannel` (mesma origem) o porteiro não é fronteira de sigilo.
 * @module dungeon/vtt-sync-expel
 * @see docs/specs/mesa-kit-seguranca-mvp29.md (seção "Admissão manual")
 */
import { sanitizeDisplayName } from "./vtt-fairplay-nome.js";
import { isTableAdmittedIn } from "./vtt-safety-reducer.js";

/** Teto da fila de quem pede para entrar; cheia, sai o pedido mais antigo. */
export const MAX_TABLE_QUEUE = 20;
/** Mensagens que um remetente não admitido pode mandar por janela antes de ser ignorado sem resposta. */
export const DOOR_RATE_LIMIT = 6;
/** Janela (ms) do limite de taxa do porteiro. */
export const DOOR_RATE_WINDOW_MS = 2000;
/** Teto de mensagens de todos os não admitidos somados, por janela (cada aba nova é um `routeId` novo). */
export const DOOR_RATE_LIMIT_TOTAL = 40;
/** Quantos remetentes o limite de taxa lembra; passou disso, esquece o mais antigo. */
const MAX_RATE_ENTRIES = 200;
/** Chave do balde somado de todos os não admitidos (não colide com `routeId`, que começa com `vx_`). */
const ALL_STRANGERS = "*";

/**
 * Diz se o Mestre expulsou esse `routeId` (`SAFETY_EXPEL`).
 * @param {object|null|undefined} campaign Documento da campanha completo.
 * @param {string} routeId Rota do par.
 * @returns {boolean} `true` quando o par está na lista de expulsos.
 */
export function isExpelledIn(campaign, routeId) {
  return (campaign?.safety?.expelled || []).includes(routeId);
}

/** Estado do porteiro no contexto do par do Mestre: a fila de espera e a contagem do limite de taxa. */
function doorOf(ctx) {
  ctx.door ??= { waiting: new Map(), rate: new Map() };
  return ctx.door;
}

function leavePresence(ctx, routeId) {
  if (ctx.connectedPlayers.delete(routeId)) ctx.onPeerCountChange?.(ctx.connectedPlayers.size);
}

function sendFinalRefusal(ctx, routeId) {
  ctx.transport.send(routeId, { kind: "OP_REJECTED", roomKey: ctx.roomKey, opId: "", reason: "revoked", scope: "table" });
}

/** Recusa o `JOIN` (HELLO_SYNC) de um expulso: sai da presença, das filas e dos nomes, e recebe recusa final sem estado. */
function refuseExpelledJoin(ctx, routeId) {
  ctx.pendingFairplay.delete(routeId);
  ctx.peerNames.delete(routeId);
  if (doorOf(ctx).waiting.delete(routeId)) ctx.onFairplayAccessChange?.();
  ctx.connectedPlayers.delete(routeId);
  ctx.onPeerCountChange?.(ctx.connectedPlayers.size);
  sendFinalRefusal(ctx, routeId);
}

/** Conta a mensagem num balde por janela; `true` quando o balde já estourou. */
function overRate(rate, key, { now, limit }) {
  const hit = rate.get(key);
  if (!hit || now - hit.since >= DOOR_RATE_WINDOW_MS) {
    rate.delete(key);
    rate.set(key, { since: now, count: 1 });
    if (rate.size > MAX_RATE_ENTRIES) rate.delete(rate.keys().next().value);
    return false;
  }
  hit.count += 1;
  return hit.count > limit;
}

/** Remetente não admitido acima do limite (o dele ou o somado): a mensagem é descartada sem tocar no disco nem responder. */
function strangerOverRate(ctx, routeId) {
  const { rate } = doorOf(ctx);
  const now = ctx.now();
  const own = overRate(rate, routeId, { now, limit: DOOR_RATE_LIMIT });
  return overRate(rate, ALL_STRANGERS, { now, limit: DOOR_RATE_LIMIT_TOTAL }) || own;
}

/** Põe o pedido na fila (vale o nome do primeiro pedido); com a fila cheia, descarta o mais antigo. */
function enqueueAtDoor(ctx, msg) {
  const { waiting } = doorOf(ctx);
  if (!waiting.has(msg.from)) {
    waiting.set(msg.from, sanitizeDisplayName(msg.name));
    if (waiting.size > MAX_TABLE_QUEUE) waiting.delete(waiting.keys().next().value);
    ctx.onFairplayAccessChange?.();
  }
  ctx.transport.send(msg.from, { kind: "PENDING", roomKey: ctx.roomKey });
}

/**
 * Quem não foi admitido fica na porta: o pedido de entrada vai para a fila do Mestre e recebe `PENDING`; recusado
 * recebe a recusa final e não volta à fila; op é recusada; pedido de blob (e o que mais vier) é descartado.
 */
function holdAtDoor(ctx, campaign, msg) {
  leavePresence(ctx, msg.from);
  if (msg.kind === "ACTION_OP" && msg.op) return rejectAtDoor(ctx, msg, "not_admitted");
  if (msg.kind !== "HELLO_SYNC") return undefined;
  if ((campaign?.safety?.refused || []).includes(msg.from)) return sendFinalRefusal(ctx, msg.from);
  return enqueueAtDoor(ctx, msg);
}

function rejectAtDoor(ctx, msg, reason) {
  ctx.transport.send(msg.from, { kind: "OP_REJECTED", roomKey: ctx.roomKey, opId: msg.op.opId, reason });
}

/** Op só vale quando quem a envia é quem a assinou: sem isso, um não admitido repassaria a op assinada de um admitido. */
function isRelayedOp(msg) {
  return msg.kind === "ACTION_OP" && Boolean(msg.op) && msg.op.actor !== msg.from;
}

/**
 * Porteiro das mensagens do Mestre. De expulso nada passa (o `HELLO_SYNC` dele recebe a recusa final). Op repassada
 * (`op.actor` diferente de `msg.from`) é recusada. Com a admissão manual, quem não está em `safety.admitted` fica na
 * porta ({@link MAX_TABLE_QUEUE}, {@link DOOR_RATE_LIMIT}). Só quem passa por tudo isso segue para o tratador normal.
 * `PLAYER_BYE` (o jogador saiu do subVersus) só tira o remetente de `connectedPlayers`; o próximo `HELLO_SYNC` o devolve.
 * @param {object} ctx Contexto do par do Mestre (`store`, `campaignId`, `transport`, `roomKey`, `now`, presença e filas).
 * @param {{kind?: string, from?: string, op?: object, name?: string}} msg Mensagem recebida.
 * @param {(ctx: object, msg: object) => Promise<unknown>} next Tratador normal do Mestre.
 * @returns {Promise<unknown>} Resultado do tratador, ou `undefined` quando a mensagem ficou na porta.
 */
export async function handleUnlessExpelled(ctx, msg, next) {
  if (msg.kind === "PLAYER_BYE") return leavePresence(ctx, msg.from); // o jogador foi à Praça: sai da contagem, nada mais
  if (!msg.from) return isRelayedOp(msg) ? undefined : next(ctx, msg);
  const seenAtDoor = doorOf(ctx).rate.has(msg.from); // já ficou na porta: conta antes de ler o disco
  if (seenAtDoor && strangerOverRate(ctx, msg.from)) return undefined;
  const campaign = await ctx.store.loadCampaign(ctx.campaignId);
  if (isExpelledIn(campaign, msg.from)) return msg.kind === "HELLO_SYNC" ? refuseExpelledJoin(ctx, msg.from) : undefined;
  if (isRelayedOp(msg)) return rejectAtDoor(ctx, msg, "unauthorized");
  if (isTableAdmittedIn(campaign, msg.from)) return next(ctx, msg);
  if (!seenAtDoor && strangerOverRate(ctx, msg.from)) return undefined;
  return holdAtDoor(ctx, campaign, msg);
}

/** Tira o par da fila e do limite de taxa; devolve o nome anunciado, ou `null` se ele não estava esperando. */
function takeFromQueue(ctx, routeId) {
  const { waiting, rate } = doorOf(ctx);
  if (ctx.role !== "gm" || !waiting.has(routeId)) return null;
  const name = waiting.get(routeId);
  waiting.delete(routeId);
  rate.delete(routeId);
  ctx.onFairplayAccessChange?.();
  return { name };
}

/**
 * Deixa entrar: grava `SAFETY_ADMIT` e `FAIRPLAY_ADMIT` no documento (uma aprovação só vale para a mesa e para as
 * rolagens) e trata a entrada como um `HELLO_SYNC` normal, que põe o par na presença e manda o snapshot.
 */
async function approveAtDoor(ctx, routeId, { dispatch, hello }) {
  const taken = takeFromQueue(ctx, routeId);
  if (!taken) return false;
  await dispatch(ctx, { type: "SAFETY_ADMIT", payload: { routeId } });
  await dispatch(ctx, { type: "FAIRPLAY_ADMIT", payload: { actor: routeId } });
  await hello(ctx, { kind: "HELLO_SYNC", from: routeId, name: taken.name });
  return true;
}

/** Recusa: grava `SAFETY_REFUSE` no documento (o recusado não volta à fila nem depois do F5) e avisa o par. */
async function refuseAtDoor(ctx, routeId, { dispatch }) {
  if (!takeFromQueue(ctx, routeId)) return false;
  await dispatch(ctx, { type: "SAFETY_REFUSE", payload: { routeId } });
  sendFinalRefusal(ctx, routeId);
  return true;
}

/**
 * Métodos da fila de entrada para o controlador do par do Mestre (em par de jogador a fila fica sempre vazia).
 * @param {object} ctx Contexto do par.
 * @param {{dispatch: (ctx: object, rawOp: object) => Promise<unknown>, hello: (ctx: object, msg: object) => Promise<unknown>}} deps Despacho de op assinada e tratador normal do Mestre.
 * @returns {{getPendingTablePeers: () => Array<{routeId: string, name: string}>, approveTablePeer: (routeId: string) => Promise<boolean>, refuseTablePeer: (routeId: string) => Promise<boolean>}} Fila e ações do Mestre.
 */
export function tableDoorApi(ctx, deps) {
  return {
    getPendingTablePeers: () => [...doorOf(ctx).waiting].map(([routeId, name]) => ({ routeId, name })),
    approveTablePeer: (routeId) => approveAtDoor(ctx, String(routeId), deps),
    refuseTablePeer: (routeId) => refuseAtDoor(ctx, String(routeId), deps),
  };
}
