/**
 * @file Utilitários compartilhados entre fluxos de composição (kill-switch, leitura de input, saída pós-publicação) e o envio
 * assinado de resposta, que o comentário da Praça usa sem carregar a tela de responder.
 *
 * @module app/compose-shared
 */

import * as featureFlags from "../feature-flags.js";
import * as render from "../render.js";
import * as share from "../share.js";
import * as cacheNode from "../cache-node.js";
import * as localAccount from "../identity/index.js";
import { getChosenMemoryServer } from "../memory-server-choice.js";
import * as mod from "../moderation.js";
import * as peers from "../peers.js";
import * as permanence from "../permanence-notice.js";
import * as upload from "../upload.js";
import * as wallet from "../wallet.js";
import { randomBase36 } from "../shared/html.js";
import { resolveCommunityMetadata } from "./community-metadata.js";
import { resolveTopicContent } from "./community-topic-screen.js";
import { focusComposeAfterSteppedPublish } from "./compose-stepper.js";

/**
 * Lê e apara o valor textual de um campo de formulário pelo ID.
 *
 * @param {string} id ID do elemento no DOM.
 * @returns {string} Valor aparado ou string vazia se ausente.
 */
export function getInputValue(id) {
  const el = document.getElementById(id);
  return el ? el.value.trim() : "";
}

/**
 * LAN-08: se o recurso estiver pausado no kill-switch, exibe o aviso e retorna true.
 *
 * @param {HTMLElement} main Container principal da tela.
 * @param {string} flag Nome da feature flag a verificar.
 * @returns {boolean} True quando o recurso está pausado.
 */
export function renderIfPaused(main, flag) {
  if (featureFlags.isFeatureEnabled(flag)) return false;
  render.renderError(main, featureFlags.disabledMessage(flag));
  return true;
}

/** Sem internet, ou com a sinalização fora do ar e nenhum aparelho ligado a este. */
function isDisconnected() {
  const { signalingDown, remotePeersConnected } = peers.getRtcStatus();
  return globalThis.navigator?.onLine === false || (signalingDown && !remotePeersConnected);
}

/** A troca entre aparelhos está ligada nos ajustes. */
function isExchangeOn() {
  const { enabled, webrtcEnabled } = peers.getPeerSettings();
  return Boolean(enabled && webrtcEnabled);
}

/**
 * O que foi publicado não saiu deste aparelho: sem conexão, sem nenhum aparelho ligado a este, ou com a troca desligada.
 * @returns {boolean}
 */
export function publishStaysLocal() {
  return isDisconnected() || !isExchangeOn() || !peers.getRtcStatus().remotePeersConnected;
}

/**
 * Mostra o aviso de que a publicação ficou neste aparelho. O envio depois só é prometido com a troca entre aparelhos ligada: ao conectar, cada
 * aparelho conta ao outro o que tem e manda o que falta (`peer-sync.js`), e isso só roda com a Vox aberta.
 * @param {string} kept O que ficou no aparelho, com artigo e concordância ("A comunidade ficou guardada").
 * @returns {HTMLElement|undefined} O aviso na tela.
 */
export function showKeptLocalToast(kept) {
  return share.showToast(keptLocalText(kept), isDisconnected() ? "warning" : "info");
}

/** Texto do aviso: o que ficou guardado, quando segue (se a troca está ligada) e a cópia para o servidor de memória, se há um escolhido. */
function keptLocalText(kept) {
  const offline = isDisconnected();
  const when = offline ? "quando a conexão voltar" : "quando algum se conectar";
  const later = isExchangeOn() ? ` e vai para outros aparelhos ${when}, com a Vox aberta` : "";
  const sendsCopy = globalThis.navigator?.onLine !== false && getChosenMemoryServer();
  const copy = sendsCopy ? " O app também tenta mandar uma cópia ao servidor de memória que você escolheu." : "";
  return `${offline ? "Sem conexão agora. " : ""}${kept} neste aparelho${later}.${copy}`;
}

/**
 * Mostra toast, reposiciona foco acessível do compositor em etapas e navega para a rota destino.
 *
 * @param {string} done Mensagem de confirmação, com outro aparelho ligado a este.
 * @param {string} kept Se nada saiu do aparelho, o que ficou guardado (ver {@link showKeptLocalToast}).
 * @param {string} hash Rota hash de destino.
 * @returns {void}
 */
export function leaveComposeAfterPublish(done, kept, hash) {
  const local = publishStaysLocal();
  if (local) showKeptLocalToast(kept);
  else share.showToast(done);
  focusComposeAfterSteppedPublish(local ? keptLocalText(kept) : done);
  location.hash = hash;
}

/**
 * Diz se o tópico está trancado pela moderação.
 *
 * @param {string} topicId Tópico.
 * @param {string} communityId Comunidade.
 * @param {string} user Rota de quem vê.
 * @returns {Promise<boolean>}
 */
export async function resolveTopicLockState(topicId, communityId, user) {
  if (!topicId) return false;
  try {
    const { topic } = await resolveTopicContent(topicId, communityId, user);
    if (!topic) return false;
    const meta = await resolveCommunityMetadata(communityId).catch(() => null);
    const modActions = await mod.fetchModActions(communityId).catch(() => []);
    const filtered = mod.applyFilters([topic], modActions, meta?.owner, meta?.moderators);
    return Boolean(filtered[0]?.isLocked);
  } catch {
    return false;
  }
}

/**
 * Envia a resposta para a Permaweb se houver carteira e a pessoa confirmar.
 *
 * @param {string} topicId Tópico.
 * @param {string} communityId Comunidade.
 * @param {string} body Texto da resposta.
 * @param {string} replyId Identificador da resposta.
 * @param {string} authorDisplay Nome exibido do autor.
 */
async function tryUploadReplyToPermaweb(topicId, communityId, body, replyId, authorDisplay) {
  if (!featureFlags.isFeatureEnabled("arweaveUpload") || !wallet.hasWallet()) return;
  if (!(await permanence.confirmPermanentPublish())) return;
  try {
    const tags = upload.buildTags("reply", {
      "Reply-To": topicId,
      "Community-Id": communityId,
      "Local-Origin-Id": replyId,
    });
    await upload.postData({ replyTo: topicId, body, communityId, authorDisplay }, tags);
  } catch {}
}

/**
 * Assina pela conta que escreveu. Se a ativa mudou enquanto o envio corria, recusa: o texto de uma conta não sai por outra.
 *
 * @param {string} author Conta que escreveu; vazio se ainda não havia conta.
 * @param {object} payload Conteúdo a assinar.
 * @returns {Promise<object>} Conteúdo assinado.
 */
export async function signAs(author, payload) {
  const signed = await localAccount.signPayload(payload);
  if (author && signed.author !== author) throw new Error("a conta ativa mudou durante o envio.");
  return signed;
}

/**
 * Salva resposta local assinada, propaga no gossip P2P e envia à Permaweb se habilitado.
 *
 * @param {string} topicId ID do tópico respondido.
 * @param {string} communityId ID da comunidade.
 * @param {string} body Corpo textual da resposta.
 * @param {object} [arg3] Opções adicionais (`parentId`; `author`, a conta que escreveu).
 * @returns {Promise<object>} Resposta assinada persistida.
 */
export async function persistLocalReply(topicId, communityId, body, { parentId = "", author = "" } = {}) {
  const isLocked = await resolveTopicLockState(topicId, communityId, null);
  if (isLocked) {
    throw new Error("Este debate foi encerrado pela moderação e não aceita novas respostas.");
  }

  const replyId = "rep_" + randomBase36(8);
  const myDisplayName = localAccount.getDisplayName() || localAccount.getProfileEnrichment()?.displayName || "";
  const myAvatar = localAccount.getProfileEnrichment()?.avatarUrl || "";
  const signed = await signAs(author, {
    id: replyId,
    type: "reply",
    replyTo: topicId,
    communityId,
    body,
    parentId: parentId || "",
    authorDisplay: myDisplayName,
    authorAvatar: myAvatar,
  });
  await cacheNode.saveLocalPost(signed);
  peers.broadcastGossip(signed);
  await tryUploadReplyToPermaweb(topicId, communityId, body, replyId, myDisplayName);
  return signed;
}
