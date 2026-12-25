/**
 * @file Bloqueio e denúncia, casos de borda: aba antiga que grava na lista do aparelho depois da migração, denúncia que não
 * arquiva sozinha à vista de quem modera, comunidade ainda não carregada, aviso único por pessoa e publicação, e ida e volta
 * do arquivo de regras.
 */
import "./setup.js";
import test, { before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { installFakeDom, captureToasts } from "./helpers/cov-t6-dom.mjs";
import { installRelay, settle } from "./helpers/cov-t1-dm-env.mjs";
import * as localAccount from "../client/js/identity/local-account.js";
import * as cacheNode from "../client/js/cache-node.js";
import * as mod from "../client/js/moderation.js";
import * as review from "../client/js/report-review.js";
import * as reportDm from "../client/js/app/report-dm.js";
import { decideReview } from "../client/js/app/report-review-flow.js";
import { canonicalCommunityPostId } from "../client/js/community-updates.js";
import { ingestDecryptedEnvelope } from "../client/js/app/dm-wire.js";
import { pollInboxMessages } from "../client/js/app/screens-dm-inbox.js";
import * as banner from "../client/js/render/review-banner.js";
import { renderCommunityTabContent } from "../client/js/render/community-page.js";
import { renderModerationSettingsSection } from "../client/js/render/network-sections.js";

const { renderReviewBannerHtml } = banner;
const renderManualCasesHtml = (id) => banner.renderManualCasesHtml(id);
const ANTIGA = "vox-moderation-blocked-v1";
const toasts = captureToasts(installFakeDom());
globalThis.location ||= { hash: "", origin: "https://vox.test", pathname: "/app/", search: "" };
let a = "";
let b = "";
let seq = 0;

before(async () => {
  localStorage.clear();
  a = (await localAccount.ensureLocalAccount()).routeId;
  b = (await localAccount.createAdditionalAccount({ displayName: "Outra conta" })).routeId;
});

beforeEach(async () => {
  await localAccount.switchActiveAccount(a);
  for (const k of [ANTIGA, `${ANTIGA}:contas`, `${ANTIGA}:${a}`, `${ANTIGA}:${b}`, review.REVIEW_QUEUE_KEY, "vox-report-waiting-v1"]) localStorage.removeItem(k);
  toasts.length = 0;
});

const entradas = (...ids) => JSON.stringify(ids.map((routeId) => ({ routeId, reason: "", blockedAt: 1 })));
/** O que uma aba na versão anterior grava: a lista do aparelho, sem conta. */
const abaAntiga = (...ids) => localStorage.setItem(ANTIGA, entradas(...ids));
const lista = (id = "") => mod.getBlockedUsers(id).map((x) => x.routeId).sort();
const migra = (...ids) => { abaAntiga(...ids); lista(); };

test("bloqueio feito numa aba antiga depois da migração entra na conta ativa", () => {
  migra("vx_1");
  abaAntiga("vx_2");
  assert.equal(mod.isUserBlocked("vx_2"), true);
  assert.deepEqual(lista(), ["vx_1", "vx_2"]);
  assert.deepEqual(lista(b), ["vx_1"], "a outra conta não muda");
  assert.equal(localStorage.getItem(ANTIGA), null);
});

test("aba antiga em aparelho que nunca teve bloqueio: também entra só na conta ativa", () => {
  assert.deepEqual(lista(), []);
  abaAntiga("vx_2");
  assert.deepEqual(lista(), ["vx_2"]);
  assert.deepEqual(lista(b), []);
});

test("conta criada depois não herda o bloqueio da aba antiga; quem estava ativa fica com ele", async () => {
  migra("vx_1");
  abaAntiga("vx_3");
  const c = (await localAccount.createAdditionalAccount({ displayName: "Nova" })).routeId;
  await localAccount.switchActiveAccount(c);
  assert.deepEqual(lista(), []);
  assert.deepEqual(lista(a), ["vx_1", "vx_3"]);
  await localAccount.switchActiveAccount(a);
  localAccount.removeVaultAccount(c);
});

test("desbloqueio não ressuscita, nem com a junção interrompida por falta de espaço", () => {
  migra("vx_1");
  mod.unblockUser("vx_1");
  abaAntiga("vx_2");
  assert.deepEqual(lista(), ["vx_2"]);
  abaAntiga("vx_4");
  const real = localStorage.setItem;
  localStorage.setItem = () => { throw new Error("cheio"); };
  try {
    assert.deepEqual(lista(), ["vx_2", "vx_4"], "sem espaço, o bloqueio novo já vale");
    localStorage.setItem = (k, v) => { if (String(v).includes("vx_4")) throw new Error("cheio"); real.call(localStorage, k, v); };
    mod.unblockUser("vx_4");
  } finally {
    localStorage.setItem = real;
  }
  assert.deepEqual(lista(), ["vx_2"]);
});

test("migração incompleta: desbloquear na conta que já copiou não é desfeito quando a outra copia", () => {
  abaAntiga("vx_1");
  const real = localStorage.setItem;
  localStorage.setItem = (k, v) => { if (k === `${ANTIGA}:${b}`) throw new Error("cheio"); real.call(localStorage, k, v); };
  try {
    mod.unblockUser("vx_1");
  } finally {
    localStorage.setItem = real;
  }
  assert.deepEqual(lista(b), ["vx_1"]);
  assert.deepEqual(lista(a), []);
});

test("lista com erro: vale o que dá para ler, e nem o feed nem a tela quebram", () => {
  const ruim = JSON.stringify([null, 7, {}, { routeId: { x: 1 } }, "vx_texto", { routeId: "vx_ok", blockedAt: 1 }]);
  localStorage.setItem(`${ANTIGA}:${a}`, ruim);
  localStorage.setItem("vox-moderation-muted-v1", ruim);
  assert.deepEqual(lista(), ["vx_ok", "vx_texto"]);
  assert.equal(mod.isUserMuted("vx_ok"), true);
  assert.equal(mod.filterFeedPosts([{ id: "1", author: "vx_ok" }, { id: "2", author: "vx_z" }]).length, 1);
  assert.match(renderModerationSettingsSection(mod.getBlockedUsers(), mod.getMutedUsers()), /vx_ok/);
  assert.equal(mod.importModerationBundle({ kind: "vox-moderation-list", blocked: [null, 3, { routeId: {} }, { routeId: "vx_novo" }], muted: "x" }), true);
  assert.deepEqual(lista(), ["vx_novo", "vx_ok", "vx_texto"]);
  localStorage.setItem("vox-moderation-muted-v1", "{}");
  assert.deepEqual(mod.getMutedUsers(), []);
  localStorage.removeItem("vox-moderation-muted-v1");
});

test("arquivo de regras gravado duas vezes por versões anteriores ainda é aceito", () => {
  mod.blockUser("vx_arq");
  const antigo = JSON.stringify(mod.exportModerationBundle(), null, 2);
  mod.unblockUser("vx_arq");
  assert.equal(mod.importModerationBundle(antigo), true);
  assert.deepEqual(lista(), ["vx_arq"]);
  assert.equal(mod.importModerationBundle(JSON.stringify("texto solto")), false);
});

test("a pergunta de remover conta cita as contas bloqueadas", () => {
  const src = readFileSync(new URL("../client/js/app/profile-screen-account.js", import.meta.url), "utf8");
  assert.match(src.match(/REMOVE_ACCOUNT_QUESTION =\s*"([^"]+)"/)[1], /contas bloqueadas/);
});

// ---- Denúncia no aparelho de quem modera ----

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
const recebidas = () => toasts.filter((t) => /Denúncia recebida/.test(t.text));

test("denúncia de bloqueada que não arquiva: aviso sem conversa nem nome, com botão para a publicação", async () => {
  await comunidade("c-manual");
  await denunciaDeBloqueada("c-manual");
  assert.equal(recebidas().length, 1);
  const { text } = recebidas()[0];
  assert.match(text, /não arquivou sozinha/);
  assert.doesNotMatch(text, /pela conversa/);
  assert.ok(!text.includes(b) && !text.includes("Outra conta"));
  const botao = [...document.querySelectorAll(".vox-toast button")].filter((x) => x.textContent === "Ver publicação").at(-1);
  botao.click();
  assert.equal(location.hash, "#/t/c-manual_p?c=c-manual");
  assert.deepEqual(await cacheNode.getDmMessages(b), []);
});

test("describeReceivedCase: só manda à conversa quando ela existe", () => {
  const caso = { status: "manual", why: "not-member" };
  assert.match(reportDm.describeReceivedCase(caso), /Revise pela conversa/);
  assert.doesNotMatch(reportDm.describeReceivedCase(caso, true), /conversa/);
});

test("caso manual aparece na comunidade e no post de quem modera, sem dizer quem denunciou", async () => {
  await comunidade("c-lista");
  await denunciaDeBloqueada("c-lista");
  const ctx = { communityId: "c-lista", commTitle: "Bairro", meta: { id: "c-lista", title: "Bairro" }, topics: [], recentPeople: [] };
  const pagina = renderCommunityTabContent("posts", { ...ctx, isMod: true });
  assert.match(pagina, /href="#\/t\/c-lista_p\?c=c-lista"/);
  assert.ok(!pagina.includes(b), "sem quem denunciou");
  assert.doesNotMatch(renderCommunityTabContent("posts", { ...ctx, isMod: false }), /c-lista_p/);
  const faixa = renderReviewBannerHtml({ id: "c-lista_p" }, { isMod: true, topicId: "c-lista_p", communityId: "c-lista" });
  assert.match(faixa, /btn-review-keep/);
  assert.match(faixa, /btn-review-leave/);
  assert.ok(!faixa.includes(b));
  assert.equal(renderReviewBannerHtml({ id: "c-lista_p" }, { isMod: false, topicId: "c-lista_p" }), "");
  const enviados = [];
  await decideReview("c-lista", "c-lista_p", "left", { dispatch: async (...x) => enviados.push(x) });
  assert.deepEqual(enviados, [], "deixar no ar não publica nada");
  assert.equal(renderManualCasesHtml("c-lista"), "");
});

test("caso sobre publicação da própria pessoa que modera não aparece para ela", async () => {
  await comunidade("c-propria");
  await cacheNode.saveLocalPost({ id: "c-propria_meu", type: "topic", communityId: "c-propria", title: "t", author: a, ts: 1 });
  await denunciaDeBloqueada("c-propria", { postId: "c-propria_meu" });
  assert.equal(renderManualCasesHtml("c-propria"), "");
  assert.equal(renderReviewBannerHtml({ id: "c-propria_meu" }, { isMod: true, topicId: "c-propria_meu", communityId: "c-propria" }), "");
  assert.equal(recebidas().length, 0);
});

test("várias denúncias da mesma pessoa sobre a mesma publicação: um aviso e uma denúncia na conta", async () => {
  await comunidade("c-repete");
  for (let i = 0; i < 4; i++) await denunciaDeBloqueada("c-repete");
  assert.equal(recebidas().length, 1);
  assert.match(renderManualCasesHtml("c-repete"), /1 denúncia:/);
  await denunciaDeBloqueada("c-repete", { reason: "assedio" });
  assert.equal(recebidas().length, 1, "outro motivo entra no caso, sem outro aviso");
  assert.match(renderManualCasesHtml("c-repete"), /1 denúncia: .*;/);
});

test("comunidade ainda não carregada: a denúncia espera e vira caso quando a comunidade chega", async () => {
  installRelay(a);
  const rec = await denunciaDeBloqueada("c-tarde");
  const consulta = async (who) => { await pollInboxMessages(who); await settle(80); };
  const caso = () => review.listCases().filter((c) => c.reportId === rec.id).length;
  assert.equal(caso(), 0);
  await consulta(a);
  assert.equal(caso(), 0, "ainda não chegou: segue esperando");
  await comunidade("c-tarde", { membro: true });
  await localAccount.switchActiveAccount(b);
  await consulta(b);
  assert.equal(caso(), 0, "outra conta do aparelho não trata a denúncia");
  await localAccount.switchActiveAccount(a);
  await consulta(a);
  assert.equal(caso(), 1);
  assert.equal(recebidas().length, 1);
  await consulta(a);
  assert.equal(recebidas().length, 1, "saiu da espera");
});

test("denúncia em espera: limite por pessoa, e a que venceu sai", async () => {
  const store = new Map();
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  const agora = Date.now();
  const s = (i, author = "vx_q", ts = agora) => ({ reportId: `r${i}`, postId: "p", communityId: "c", author, ts });
  for (let i = 0; i < 9; i++) review.holdReport({ signed: s(i), to: "vx_m", quiet: true }, storage, agora);
  assert.equal(review.heldReportsFor("vx_outra", storage).length, 0);
  assert.equal(review.heldReportsFor("vx_m", storage).length, review.MAX_HELD_PER_REPORTER);
  review.dropHeldReport({ signed: s(0), to: "vx_m" }, storage);
  assert.equal(review.heldReportsFor("vx_m", storage).length, review.MAX_HELD_PER_REPORTER - 1);
  store.clear();
  review.holdReport({ signed: s(1, "vx_v", agora - review.REPORT_MAX_AGE_MS - 1), to: "vx_m" }, storage, agora);
  assert.equal(review.heldReportsFor("vx_m", storage).length, 0);
});
