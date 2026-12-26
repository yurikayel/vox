/**
 * @file Comunidade moderada neste aparelho, denúncias que chegam a ela e o que a página e o post mostram a quem modera.
 * @module tests/helpers/denuncia-na-comunidade
 */
import { settle } from "./cov-t1-dm-env.mjs";
import * as localAccount from "../../client/js/identity/local-account.js";
import * as cacheNode from "../../client/js/cache-node.js";
import * as mod from "../../client/js/moderation.js";
import * as review from "../../client/js/report-review.js";
import * as reportDm from "../../client/js/app/report-dm.js";
import { canonicalCommunityPostId } from "../../client/js/community-updates.js";
import { ingestDecryptedEnvelope } from "../../client/js/app/dm-wire.js";
import { loadCommunityMetaAndTopics } from "../../client/js/app/community-data.js";
import { renderCommunityTabContent } from "../../client/js/render/community-page.js";
import { renderReviewBannerHtml } from "../../client/js/render/review-banner.js";

/**
 * Monta os auxiliares para as duas contas do aparelho.
 *
 * @param {string} a Conta que modera.
 * @param {string} b Conta que denuncia.
 * @returns {object} Funções de cenário (comunidade, denúncias, ação de fora) e de leitura (página, faixa, situações).
 */
export function denunciasNaComunidade(a, b) {
  let seq = 0;
  const env = (from, to) => ({ id: `leva2_${++seq}`, from, to, ts: Date.now() });

  /** Comunidade moderada por `a`, com um post de terceiro; `b` só é membro se pedido. */
  async function comunidade(id, { membro = false } = {}) {
    await cacheNode.saveLocalPost({ id: canonicalCommunityPostId(id), type: "community", communityId: id, title: "Bairro", author: a, ts: 1 });
    await cacheNode.saveLocalPost({ id: `${id}_p`, type: "topic", communityId: id, title: "t", author: "vx_terceiro", ts: 1 });
    if (membro) await cacheNode.saveLocalPost({ id: `${id}_m`, type: "membership", communityId: id, author: b, joinedAt: 1, ts: 1 });
  }

  /** `b`, bloqueada por `a`, manda uma denúncia assinada. */
  async function denunciaDeBloqueada(communityId, over = {}) {
    const rec = { id: `rep2_${++seq}`, postId: `${communityId}_p`, communityId, reason: "spam", detail: "", ts: Date.now(), ...over };
    await localAccount.switchActiveAccount(b);
    const signed = await localAccount.signPayload(review.buildSignedReportBody(rec));
    await localAccount.switchActiveAccount(a);
    mod.blockUser(b);
    await ingestDecryptedEnvelope(env(b, a), review.serializeReportDm(signed, review.buildReportDmMessage(rec)), { level: "verified", from: b });
    return rec;
  }
  /** Aba Tópicos da comunidade como `a` a vê, com os dados que a tela carrega. */
  async function pagina(id) {
    const base = await loadCommunityMetaAndTopics(id, a);
    return renderCommunityTabContent("posts", { communityId: id, commTitle: "Bairro", meta: base.meta, topics: [], recentPeople: [], isMod: base.isUserMod, manualCases: base.manualCases });
  }
  /** O tópico como a tela de `a` o recebe. */
  async function faixaNoPost(id, postId) {
    const topic = mod.filterTopicForViewer(await cacheNode.getLocalPost(postId), await mod.fetchModActions(id), a, "", a);
    return renderReviewBannerHtml(topic, { isMod: true, topicId: postId, communityId: id });
  }
  const situacoes = (id) => review.listCases().filter((c) => c.communityId === id).map((c) => c.status);
  /** Denúncia de alguém que é membro e não está bloqueado, direto no aparelho de quem modera. */
  async function denunciaDeMembro(communityId, over = {}) {
    await localAccount.switchActiveAccount(b);
    const signed = await localAccount.signPayload(review.buildSignedReportBody({ id: `rep2_${++seq}`, postId: `${communityId}_p`, communityId, reason: "spam", ts: Date.now(), ...over }));
    await localAccount.switchActiveAccount(a);
    return reportDm.receiveReportDm({ to: a }, signed);
  }
  /** Ação de moderação que chega de outro aparelho, com alguns milissegundos de distância do que veio antes. */
  async function acaoDeFora(communityId, action, target) {
    await settle(5);
    await cacheNode.saveLocalPost({ id: `fora_${++seq}`, type: "mod-action", action, target, communityId, author: a, ts: Date.now() });
    await settle(5);
  }

  return { comunidade, denunciaDeBloqueada, denunciaDeMembro, pagina, faixaNoPost, situacoes, acaoDeFora };
}
