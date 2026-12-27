/**
 * @file O caso de denúncia segue o que a moderação fez de fato: devolução e ocultação vindas de outro aparelho, ação sem
 * assinatura, denúncia atrasada, e a lista de quem modera com título inválido ou uma conta só.
 */
import "./setup.js";
import test, { before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { installFakeDom, captureToasts } from "./helpers/cov-t6-dom.mjs";
import { settle } from "./helpers/cov-t1-dm-env.mjs";
import { denunciasNaComunidade } from "./helpers/denuncia-na-comunidade.mjs";
import * as localAccount from "../client/js/identity/local-account.js";
import * as cacheNode from "../client/js/cache-node.js";
import * as mod from "../client/js/moderation.js";
import * as review from "../client/js/report-review.js";
import { decideReview } from "../client/js/app/report-review-flow.js";
import { dispatchCommunityModAction } from "../client/js/app/community-metadata.js";

const toasts = captureToasts(installFakeDom());
globalThis.location ||= { hash: "", origin: "https://vox.test", pathname: "/app/", search: "" };
let a = "";
let b = "";
let comunidade, denunciaDeBloqueada, denunciaDeMembro, pagina, faixaNoPost, situacoes, acaoDeFora;

before(async () => {
  localStorage.clear();
  a = (await localAccount.ensureLocalAccount()).routeId;
  b = (await localAccount.createAdditionalAccount({ displayName: "Outra conta" })).routeId;
  ({ comunidade, denunciaDeBloqueada, denunciaDeMembro, pagina, faixaNoPost, situacoes, acaoDeFora } = denunciasNaComunidade(a, b));
});

beforeEach(async () => {
  await localAccount.switchActiveAccount(a);
  mod.unblockUser(b);
  localStorage.removeItem(review.REVIEW_QUEUE_KEY);
  toasts.length = 0;
});

test("devolvida em outro aparelho: o caso fecha, e a denúncia nova volta a arquivar", async () => {
  await comunidade("c-volta", { membro: true });
  await denunciaDeMembro("c-volta");
  await acaoDeFora("c-volta", "unhide", "c-volta_p");
  const nova = await denunciaDeMembro("c-volta");
  assert.equal(nova.why, "ok", "não diz que já está arquivada");
  assert.deepEqual(situacoes("c-volta"), ["pending", "restored"]);
  assert.match(await faixaNoPost("c-volta", "c-volta_p"), /Em revisão/);
});

test("devolvida em outro aparelho: abrir a comunidade fecha o caso, e o que chegou depois da devolução continua", async () => {
  await comunidade("c-volta2", { membro: true });
  await denunciaDeMembro("c-volta2");
  await acaoDeFora("c-volta2", "unhide", "c-volta2_p");
  review.addCase(review.buildCase({ reportId: "depois", postId: "c-volta2_p", communityId: "c-volta2", reason: "spam", author: "vx_naomembro", ts: 1 }, { archive: false, why: "not-member" }));
  assert.match(await pagina("c-volta2"), /c-volta2_p/);
  assert.deepEqual(situacoes("c-volta2"), ["manual", "restored"]);
});

test("caso pendente de post no ar sem devolução conhecida volta para decisão manual", async () => {
  await comunidade("c-presa");
  review.addCase(review.buildCase({ reportId: "presa", postId: "c-presa_p", communityId: "c-presa", reason: "spam", author: "vx_membro", ts: 1 }, { archive: true, why: "ok" }, Date.now() - 120_000));
  assert.match(await pagina("c-presa"), /c-presa_p/);
  assert.deepEqual(situacoes("c-presa"), ["manual"]);
});

test("arquivada em outro aparelho: a denúncia nova entra na revisão, sem recomeçar o prazo", async () => {
  await comunidade("c-prazo", { membro: true });
  await acaoDeFora("c-prazo", "review-hide", "c-prazo_p");
  assert.equal((await denunciaDeMembro("c-prazo")).why, "already-in-review");
  assert.equal((await cacheNode.getLocalPosts({ type: "mod-action", communityId: "c-prazo" })).length, 1);
});

test("ocultar ou decidir sem conseguir assinar não fecha o caso", async () => {
  await comunidade("c-semassina");
  await denunciaDeBloqueada("c-semassina");
  const { sign } = crypto.subtle;
  crypto.subtle.sign = async () => { throw new Error("sem chave"); };
  try {
    await dispatchCommunityModAction("c-semassina", "hide", "c-semassina_p");
    assert.deepEqual(situacoes("c-semassina"), ["manual"]);
    await assert.rejects(decideReview("c-semassina", "c-semassina_p", "kept", { dispatch: dispatchCommunityModAction }), /assinar/);
    assert.deepEqual(situacoes("c-semassina"), ["manual"]);
  } finally {
    crypto.subtle.sign = sign;
  }
});

test("título que não é texto não derruba a página de quem modera", async () => {
  await comunidade("c-titulo");
  await cacheNode.saveLocalPost({ id: "c-titulo_p", type: "topic", communityId: "c-titulo", title: Array(90).fill("x"), author: "vx_terceiro", ts: 1 });
  await denunciaDeBloqueada("c-titulo");
  assert.match(await pagina("c-titulo"), /c-titulo_p[^>]*>Ver publicação</);
});

test("denúncia atrasada não devolve à revisão um post já ocultado", async () => {
  await comunidade("c-atrasada", { membro: true });
  await dispatchCommunityModAction("c-atrasada", "hide", "c-atrasada_p");
  await settle(5);
  assert.equal(await denunciaDeMembro("c-atrasada"), null);
  assert.equal(toasts.length, 0, "sem aviso");
  const visto = mod.filterTopicForViewer(await cacheNode.getLocalPost("c-atrasada_p"), await mod.fetchModActions("c-atrasada"), a, "", a);
  assert.equal(visto.hiddenForOthers, true);
  assert.equal(visto.inReview, undefined);
});

test("uma conta ocupa no máximo um dos três lugares visíveis da lista", async () => {
  await comunidade("c-lugar");
  const denuncia = async (postId, author) => {
    await cacheNode.saveLocalPost({ id: postId, type: "topic", communityId: "c-lugar", title: postId, author: "vx_terceiro", ts: 1 });
    review.addCase(review.buildCase({ reportId: `l_${postId}`, postId, communityId: "c-lugar", reason: "spam", author, ts: 1 }, { archive: false, why: "not-member" }));
  };
  await denuncia("l_real", "vx_real");
  for (let i = 0; i < 3; i++) await denuncia(`l_so_${i}`, "vx_so");
  const html = await pagina("c-lugar");
  assert.match(html, /#\/t\/l_real/);
  assert.equal(html.match(/#\/t\/l_so_/g).length, 1);
  assert.match(html, /mais 2/);
});
