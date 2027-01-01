/**
 * @file DM v2 — entrada e saída de envelopes cifrados: reação, leitura, mensagem, denúncia (PM-69) e papel em
 * aviso (chamada de ação).
 *
 * Na entrada, o envelope já chega decifrado; aqui ele vira mensagem no fio e, conforme o conteúdo,
 * dispara o tratamento especial. Na saída, tenta WebRTC, depois a caixa do relay e, por fim, a caixa de
 * saída local com novas tentativas (PM-78).
 *
 * @module app/dm-wire
 * @see client/js/crypto-dm.js
 * @see client/js/dm-outbox.js
 */

import * as cacheNode from "../cache-node.js";
import * as peers from "../peers.js";
import * as inbox from "../inbox.js";
import * as dmMsg from "../dm-messenger.js";
import * as outbox from "../dm-outbox.js";
import { parseReportDm } from "../report-review.js";
import { parseContactAddedDm } from "../contact-notify.js";
import { receiveContactAddedDm } from "./contact-notify-flow.js";
import { isSeenDmEnvelopeId, markSeenDmEnvelopeId, requiresSenderProof } from "../dm-envelope-ledger.js";
import { isAllowed } from "../age-gate.js";
import { listContacts } from "../contacts.js";
import { isUserBlocked } from "../moderation.js";

/**
 * Liga ou desliga a reação de alguém numa mensagem do fio.
 *
 * @param {string} peerAddress Fio (rota da outra pessoa).
 * @param {string} actorAddress Quem reagiu.
 * @param {string} targetId Mensagem reagida.
 * @param {string} emoji Reação.
 * @returns {Promise<boolean>} `false` se a mensagem não está no fio.
 */
export async function applyBubbleReaction(peerAddress, actorAddress, targetId, emoji) {
  const msgs = await cacheNode.getDmMessages(peerAddress);
  const target = msgs.find((m) => m.id === targetId);
  if (!target) return false;
  target.reactions = dmMsg.toggleReactionMap(target.reactions, emoji, actorAddress);
  await cacheNode.saveDmMessage(target);
  return true;
}

/**
 * Marca como lidas as mensagens enviadas a quem confirmou a leitura, até o instante dado.
 *
 * @param {string} peerAddress Endereço do par.
 * @param {number} upToTs Instante limite em ms.
 * @returns {Promise<boolean>}
 */
async function applyReadReceipt(peerAddress, upToTs) {
  const msgs = await cacheNode.getDmMessages(peerAddress);
  let updated = false;
  for (const m of msgs) {
    if (m.from !== peerAddress && m.status !== "read" && (Number(m.ts) || 0) <= upToTs) {
      m.status = "read";
      await cacheNode.saveDmMessage(m);
      updated = true;
    }
  }
  return updated;
}

/** PM-69: no aparelho de quem modera, a denúncia pode arquivar o post. `quiet`: ela não aparece no fio, por vir de conta bloqueada. */
async function handleReportPayload(env, rawText, quiet = false) {
  const signed = parseReportDm(rawText);
  if (!signed) return;
  try {
    const { receiveReportDm } = await import("./report-dm.js");
    await receiveReportDm(env, signed, null, { quiet });
  } catch {}
}

/** Conta bloqueada: só a denúncia assinada é aproveitada, porque quem denunciou conta com ela. */
const dropBlocked = (env, rawText) => handleReportPayload(env, rawText, true).then(() => false);

const ROLE_CLAIM_KIND = "aviso-papel";
const NATURAL_CASE_KIND = "moderacao-natural";
const GUARDIAN_KIND = "guardian";
const MESH_VAULT_KIND = "cofre-malha";

/** Lê o `kind` de uma DM v2 sem importar os fluxos pesados nas mensagens comuns (PM-01). */
function readDmV2Kind(rawText) {
  const str = String(rawText ?? "");
  if (!str.startsWith("{")) return "";
  try {
    const parsed = JSON.parse(str);
    return parsed?.__vox_dm_v2 === 1 && typeof parsed?.kind === "string" ? parsed.kind : "";
  } catch {
    return "";
  }
}

/** Chamada de ação: a resposta com papel chega só ao aparelho de quem convocou. */
async function handleRoleClaimPayload(rawText) {
  if (readDmV2Kind(rawText) !== ROLE_CLAIM_KIND) return;
  try {
    const { parseRoleClaimDm } = await import("../aviso-roles.js");
    const claim = parseRoleClaimDm(rawText);
    if (!claim) return;
    const { receiveRoleClaimDm } = await import("./aviso-roles-dm.js");
    await receiveRoleClaimDm(claim);
  } catch {}
}

/** PM-83: aviso de caso para o moderador natural (só com a flag de laboratório). */
async function handleNaturalCasePayload(env, rawText) {
  if (readDmV2Kind(rawText) !== NATURAL_CASE_KIND) return;
  try {
    const { parseCaseDm } = await import("../natural-mod.js");
    const notice = parseCaseDm(rawText);
    if (!notice) return;
    const [flow, cases] = await Promise.all([import("./natural-mod-flow.js"), import("./natural-case-flow.js")]);
    if (flow.naturalModLabOn() && cases.receiveCase(notice)) {
      (await import("../share.js")).showToast("Chegou uma denúncia para você decidir como moderador natural (Pessoas → Meus vínculos).");
    }
  } catch {}
}

/** Folga de relógio aceita entre quem manda e quem recebe; acima disso o `ts` do envelope não vale. */
const MAX_CLOCK_SKEW_MS = 10 * 60 * 1000;

/**
 * Hora da mensagem no fio. Na v2 o `ts` é assinado; na v1 não era, e quem manda (ou o relay) podia pôr
 * qualquer valor. Número positivo e não além da folga vale; o resto vira a hora de chegada. Sem isso, um `ts` no
 * futuro prende a mensagem no fim do fio e a conversa no topo, e ela nunca sai de "não lida".
 */
function arrivalTs(ts, now = Date.now()) {
  const valid = typeof ts === "number" && Number.isFinite(ts) && ts > 0 && ts <= now + MAX_CLOCK_SKEW_MS;
  return valid ? ts : now;
}

/** Conta de adolescente só recebe DM de contato salvo; do resto, descarte local sem recibo nem aviso ao remetente. */
function isStrangerBlocked(from) {
  return !isAllowed("strangerDm") && !listContacts().some((c) => c.routeId === from);
}

/** Texto, cartão, foto ou citação: sem nenhum dos quatro (tipo desconhecido ou vazio) não há o que mostrar. */
function hasContent(parsed) {
  return Boolean(parsed.text || parsed.contextCard || parsed.mediaDataUrl || parsed.replyTo);
}

/** O id é a chave da mensagem em todas as conversas de todas as contas do aparelho: reaproveitá-lo reescreveria a mensagem (e as reações) de outro fio. */
async function isKnownMessageId(id) {
  return (await cacheNode.getAllDmMessagesOnDevice()).some((m) => m.id === id);
}

/**
 * Guarda no aparelho uma mensagem recebida já aberta.
 *
 * @param {object} env Envelope recebido, com o `from` já conferido (ou só declarado, se `unverified`).
 * @param {object} parsed Conteúdo já interpretado.
 * @param {boolean} [unverified=false] `true` quando o remetente não foi provado (a interface avisa).
 * @returns {Promise<*>}
 */
function saveIncomingMessage(env, parsed, unverified = false) {
  return cacheNode.saveDmMessage({
    id: env.id,
    peerAddress: env.from,
    from: env.from,
    to: env.to,
    text: parsed.text,
    replyTo: parsed.replyTo,
    contextCard: parsed.contextCard,
    mediaDataUrl: parsed.mediaDataUrl,
    ts: arrivalTs(env.ts),
    status: "received",
    ...(unverified ? { unverified: true } : {}),
  });
}

/** JSON de objeto que não é DM de conversa (aviso de contato, guardião, malha...): sem remetente provado, não vira texto no fio. */
function isOtherJsonPayload(rawText) {
  try {
    const o = JSON.parse(rawText);
    return Boolean(o) && typeof o === "object" && !o.__vox_dm_v2;
  } catch {
    return false;
  }
}

/**
 * Parte de guardião, cópia do cofre da malha e aviso de contato trazem assinatura própria no conteúdo (autor e
 * destinatário): quem prova o remetente é essa assinatura, conferida por cada fluxo, e não o envelope.
 * Guardião e cofre da malha são a volta da conta de alguém e valem mesmo de conta bloqueada; não viram conversa. O aviso
 * de contato de conta bloqueada ou de desconhecido recusado não alerta nem aparece ({@link receiveContactAddedDm}).
 *
 * @param {object} env Envelope, com o `from` provado ou só declarado.
 * @param {string} rawText Texto decifrado.
 * @returns {Promise<false|"guardian"|"contact_added">} `false` se o conteúdo não é de nenhum dos três.
 */
async function ingestSelfSigned(env, rawText) {
  const kind = readDmV2Kind(rawText);
  if (kind === GUARDIAN_KIND) {
    const { receiveGuardianDm } = await import("./guardians-flow.js");
    if (await receiveGuardianDm(env, rawText)) return "guardian";
  } else if (kind === MESH_VAULT_KIND) {
    const { receiveMeshDm } = await import("./mesh-vault-flow.js");
    if (await receiveMeshDm(env, rawText)) return "guardian";
  }
  const notice = parseContactAddedDm(rawText);
  if (!notice) return false;
  await receiveContactAddedDm(env, rawText, null, { silent: isStrangerBlocked(notice.author) });
  return "contact_added";
}

/** Os três conteúdos com assinatura própria vindos em envelope v1: o `id` aplicado é anotado para o reenvio não repetir o efeito. */
async function ingestSelfSignedV1(env, rawText) {
  const seenKey = `v1:${env.id}`;
  if (isSeenDmEnvelopeId(seenKey)) return "duplicate"; // só entra na lista quem foi aplicado aqui
  const out = await ingestSelfSigned(env, rawText);
  if (out) markSeenDmEnvelopeId(seenKey);
  return out;
}

/**
 * Envelope cujo remetente não foi provado (v1 antigo). Texto vira mensagem no fio, marcada "não verificada".
 * Parte de guardião, cópia do cofre da malha e aviso de contato valem pela assinatura do próprio conteúdo
 * ({@link ingestSelfSigned}). Reação e leitura sem prova são descartadas. Denúncia, papel, caso e qualquer outro conteúdo que
 * mexe em estado exigem remetente provado: não são aplicados e o envelope fica retido (`"held"`), nunca apagado em silêncio; de conta bloqueada, é descartado.
 *
 * @param {object} env Envelope recebido, com o `from` apenas declarado.
 * @param {string} rawText Texto decifrado.
 * @returns {Promise<boolean|string>} `"guardian"` ou `"contact_added"` se aplicou conteúdo com assinatura própria; `"held"` se não pôde aplicar e o envelope deve continuar na caixa do relay; `false` se descartou (sem remetente declarado, sem conteúdo, reação, leitura, conta bloqueada ou desconhecido recusado); `"duplicate"` se já tinha sido aplicado; `true` se guardou.
 */
async function ingestUnverifiedEnvelope(env, rawText) {
  const selfSigned = await ingestSelfSignedV1(env, rawText);
  if (selfSigned) return selfSigned;
  if (isUserBlocked(env.from, env.to)) return false;
  const parsed = dmMsg.parseDmPayload(rawText);
  if (parsed.kind === "react" || parsed.kind === "read") return false;
  if (parsed.kind !== "message" || isOtherJsonPayload(rawText)) return "held";
  if (!env.from || !hasContent(parsed) || isStrangerBlocked(env.from)) return false;
  // Id próprio da v1: ela não pode ocupar o id que uma v2 legítima usaria (o id é a chave da mensagem em todos os fios).
  const v1 = { ...env, id: `v1_${env.from}_${env.id}` };
  if (await isKnownMessageId(v1.id)) return "duplicate";
  await saveIncomingMessage(v1, parsed, true);
  return true;
}

/**
 * Processa um envelope recebido e já decifrado.
 *
 * Só com remetente provado (`auth.level === "verified"`, vindo de `crypto-dm.openVerified`) a reação, a confirmação
 * de leitura e o aviso de contato atualizam o estado local, e a denúncia, a resposta de papel e o caso rodam o
 * tratamento especial. O `from` usado é sempre o provado, nunca o do envelope. Sem prova (v1 antigo), ou sem `auth`, só o texto
 * entra no fio, marcado "não verificada" ({@link ingestUnverifiedEnvelope}).
 * Conta 13-17 ou de responsável com vínculo (`dm-envelope-ledger.js`) só aplica remetente provado: o resto é descartado
 * aqui, antes de qualquer tratamento, sem gravar, reter nem avisar (um `from` declarado poderia ser o de um contato).
 * Conta bloqueada por quem recebe não entrega mensagem, reação nem leitura; só a denúncia assinada segue para o caso.
 * Mensagem sem conteúdo, ou com um `id` que já existe em qualquer fio, não é guardada (replay não reescreve nada).
 *
 * @param {{id: string, from?: string, to: string, ts?: number}} envelope Envelope.
 * @param {string} rawText Texto decifrado.
 * @param {{level: string, from: string}|null} [auth=null] Resultado de `crypto-dm.openVerified`.
 * @returns {Promise<boolean|string>} `false` quando reação/leitura não acham mensagem, a mensagem vem vazia, quem mandou está bloqueado ou a conta exige remetente provado e ele não veio; `"contact_added"` para aviso de contato; `"guardian"` para mensagem de guardião (não vai para o fio); `"duplicate"` quando o `id` já estava guardado.
 */
export async function ingestDecryptedEnvelope(envelope, rawText, auth = null) {
  if (auth?.level !== "verified" || !auth.from) return requiresSenderProof() ? false : ingestUnverifiedEnvelope({ ...envelope, from: auth?.from || "" }, rawText);
  const env = { ...envelope, from: auth.from };
  const selfSigned = await ingestSelfSigned(env, rawText);
  if (selfSigned) return selfSigned;
  if (isUserBlocked(env.from, env.to)) return dropBlocked(env, rawText);
  const parsed = dmMsg.parseDmPayload(rawText);
  if (parsed.kind === "react") return ingestReaction(env, parsed);
  if (parsed.kind === "read") return ingestReadReceipt(env, parsed);
  if (!hasContent(parsed) || isStrangerBlocked(env.from)) return false;
  if (await isKnownMessageId(env.id)) return "duplicate";
  await saveIncomingMessage(env, parsed);
  await handleReportPayload(env, rawText);
  await handleRoleClaimPayload(rawText);
  await handleNaturalCasePayload(env, rawText);
  return true;
}

/** Reação de remetente provado: aplica uma vez por `id` de envelope. */
async function ingestReaction(env, parsed) {
  if (isSeenDmEnvelopeId(env.id)) return "duplicate";
  const applied = await applyBubbleReaction(env.from, env.from, parsed.targetId, parsed.emoji);
  if (applied) markSeenDmEnvelopeId(env.id);
  return applied;
}

/** Confirmação de leitura de remetente provado: aplica uma vez por `id` de envelope. */
async function ingestReadReceipt(env, parsed) {
  if (isSeenDmEnvelopeId(env.id)) return "duplicate";
  const updated = await applyReadReceipt(env.from, parsed.upToTs);
  markSeenDmEnvelopeId(env.id);
  return updated;
}

/**
 * Entrega um envelope cifrado pelo melhor caminho disponível.
 *
 * @param {string} peerAddress Destinatário.
 * @param {object} envelope Envelope já selado (`crypto-dm.seal`).
 * @returns {Promise<"delivered"|"queued-relay"|"pending-retry"|"failed">} `pending-retry` quando ficou na caixa de saída local; `failed` quando nem a caixa guardou (armazenamento cheio ou bloqueado).
 */
export async function dispatchSealedEnvelope(peerAddress, envelope) {
  if (peers.sendDirectMessageTransport(peerAddress, envelope) === "rtc") {
    return "delivered";
  }
  try {
    await inbox.pushSealed(peerAddress, envelope);
    return "queued-relay";
  } catch {
    const { queued, dropped } = outbox.enqueueEnvelope(peerAddress, envelope);
    for (const e of dropped) markDmStatus(e.to, e.envelope.id, "failed").catch(() => {});
    return queued ? "pending-retry" : "failed";
  }
}

/** PM-78: atualiza o status de uma mensagem do próprio fio (não rebaixa "Lido"). */
async function markDmStatus(peerAddress, id, status) {
  const msgs = await cacheNode.getDmMessages(peerAddress);
  const msg = msgs.find((m) => m.id === id);
  if (!msg || msg.status === "read") return false;
  msg.status = status;
  await cacheNode.saveDmMessage(msg);
  return true;
}

/**
 * Dependências reais da fila de saída: armazenamento, relógio e transportes.
 *
 * @returns {object}
 */
function defaultOutboxDeps() {
  return {
    storage: globalThis.localStorage,
    now: () => Date.now(),
    isConnected: (addr) => peers.isAddressConnectedRtc(addr),
    sendDirect: (addr, env) => peers.sendDirectMessageTransport(addr, env) === "rtc",
    pushRelay: (addr, env) => inbox.pushSealed(addr, env),
    markStatus: markDmStatus,
  };
}

const OUTBOX_FLUSH_MS = 20 * 1000;
let outboxTimer = null;
let flushing = false;

/**
 * Faz uma passada pela caixa de saída; ignora a chamada enquanto outra passada está em curso.
 *
 * @param {object|null} [deps=null] Dependências injetáveis; `null` usa as reais.
 * @returns {Promise<object|null>} Resumo da passada (`dm-outbox.flushOutbox`), ou `null` se outra passada estava em curso ou se falhou.
 */
export async function flushDmOutbox(deps = null) {
  if (flushing) return null;
  flushing = true;
  try {
    return await outbox.flushOutbox(deps || defaultOutboxDeps());
  } catch {
    return null;
  } finally {
    flushing = false;
  }
}

/**
 * Com o app aberto: repassa a caixa de saída a cada 20 s, ao voltar a internet e já na chamada.
 *
 * @param {Window|typeof globalThis} [win=globalThis] Janela (injetável nos testes).
 * @returns {boolean} `false` se já estava ligado ou se não há `setInterval`.
 */
export function startDmOutbox(win = globalThis) {
  if (outboxTimer || typeof win?.setInterval !== "function") return false;
  outboxTimer = win.setInterval(() => flushDmOutbox(), OUTBOX_FLUSH_MS);
  win.addEventListener?.("online", () => flushDmOutbox());
  flushDmOutbox();
  return true;
}
