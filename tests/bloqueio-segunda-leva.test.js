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
import { renderReviewBannerHtml } from "../client/js/render/review-banner.js";
import { loadCommunityMetaAndTopics } from "../client/js/app/community-data.js";
import { dispatchCommunityModAction } from "../client/js/app/community-metadata.js";
import { renderCommunityTabContent } from "../client/js/render/community-page.js";
import { renderModerationSettingsSection } from "../client/js/render/network-sections.js";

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
  const html = await pagina("c-lista");
  assert.match(html, /href="#\/t\/c-lista_p\?c=c-lista"/);
  assert.ok(!html.includes(b), "sem quem denunciou");
  const faixa = await faixaNoPost("c-lista", "c-lista_p");
  assert.match(faixa, /continua no ar/);
  assert.match(faixa, /btn-review-keep/);
  assert.match(faixa, /btn-review-leave/);
  assert.ok(!faixa.includes(b));
  assert.equal(renderReviewBannerHtml({ id: "c-lista_p" }, { isMod: false, topicId: "c-lista_p", communityId: "c-lista" }), "");
  const enviados = [];
  await decideReview("c-lista", "c-lista_p", "left", { dispatch: async (...x) => enviados.push(x) });
  assert.deepEqual(enviados, [], "deixar no ar não publica nada");
  assert.doesNotMatch(await pagina("c-lista"), /c-lista_p/);
});

test("manual e depois arquivada: a página não diz que está no ar, e 'Deixar no ar' numa tela antiga não rejeita ninguém", async () => {
  await comunidade("c-ordem1");
  await denunciaDeBloqueada("c-ordem1");
  await dispatchCommunityModAction("c-ordem1", "review-hide", "c-ordem1_p", { upload: false });
  assert.doesNotMatch(await pagina("c-ordem1"), /c-ordem1_p/);
  const faixa = await faixaNoPost("c-ordem1", "c-ordem1_p");
  assert.match(faixa, /Em revisão/);
  assert.match(faixa, /1 denúncia/, "a denúncia manual entra na revisão");
  await assert.rejects(decideReview("c-ordem1", "c-ordem1_p", "left"), /arquivada/);
  assert.deepEqual(situacoes("c-ordem1"), ["manual"], "segue aberta");
  await decideReview("c-ordem1", "c-ordem1_p", "restored");
  assert.deepEqual(situacoes("c-ordem1"), ["restored"]);
  const [visto] = mod.applyFilters([{ id: "c-ordem1_p", owner: "vx_terceiro" }], await mod.fetchModActions("c-ordem1"), a, "", "vx_outra");
  assert.ok(visto, "voltou mesmo para todos");
});

test("arquivada e depois manual: a denúncia nova não abre faixa de 'no ar'", async () => {
  await comunidade("c-ordem2", { membro: true });
  mod.unblockUser(b);
  assert.equal((await denunciaDeMembro("c-ordem2")).status, "pending");
  review.addCase(review.buildCase({ reportId: "man_o2", postId: "c-ordem2_p", communityId: "c-ordem2", reason: "spam", author: "vx_naomembro", ts: Date.now() }, { archive: false, why: "not-member" }));
  assert.doesNotMatch(await pagina("c-ordem2"), /c-ordem2_p/);
  assert.match(await faixaNoPost("c-ordem2", "c-ordem2_p"), /2 denúncias/);
  await decideReview("c-ordem2", "c-ordem2_p", "kept");
  assert.deepEqual(situacoes("c-ordem2"), ["kept", "kept"]);
});

test("'Ocultar da rede' fecha o caso; ocultar por outra pessoa da moderação também, ao abrir a comunidade", async () => {
  await comunidade("c-oculta");
  await denunciaDeBloqueada("c-oculta");
  await dispatchCommunityModAction("c-oculta", "hide", "c-oculta_p");
  assert.deepEqual(situacoes("c-oculta"), ["kept"]);
  assert.equal(await faixaNoPost("c-oculta", "c-oculta_p"), "");
  await comunidade("c-oculta2");
  await denunciaDeBloqueada("c-oculta2");
  await cacheNode.saveLocalPost({ id: "mod_fora", type: "mod-action", action: "hide", target: "c-oculta2_p", communityId: "c-oculta2", author: a, ts: Date.now() });
  assert.equal(await faixaNoPost("c-oculta2", "c-oculta2_p"), "");
  assert.doesNotMatch(await pagina("c-oculta2"), /c-oculta2_p/);
  assert.deepEqual(situacoes("c-oculta2"), ["kept"]);
});

test("decidir numa comunidade não fecha caso de outra que cita o mesmo post", async () => {
  for (const c of ["c-um", "c-dois"]) review.addCase(review.buildCase({ reportId: `x_${c}`, postId: "p_x", communityId: c, reason: "spam", author: "vx_q", ts: 1 }, { archive: c === "c-um", why: c === "c-um" ? "ok" : "not-member" }));
  await decideReview("c-dois", "p_x", "left");
  assert.deepEqual(situacoes("c-um"), ["pending"]);
  assert.deepEqual(situacoes("c-dois"), ["restored"]);
});

test("post que o aparelho não conhece naquela comunidade: sem faixa, e o caso aparece quando o post chega", async () => {
  await comunidade("c-espera");
  await denunciaDeBloqueada("c-espera", { postId: "c-espera_tarde" });
  await denunciaDeBloqueada("c-espera", { postId: "c-lista_p" });
  assert.doesNotMatch(await pagina("c-espera"), /para você decidir/);
  await cacheNode.saveLocalPost({ id: "c-espera_tarde", type: "topic", communityId: "c-espera", title: "Chegou", author: "vx_terceiro", ts: 1 });
  const html = await pagina("c-espera");
  assert.match(html, /c-espera_tarde/);
  assert.doesNotMatch(html, /c-lista_p/);
});

test("uma conta sozinha não enche a fila, os avisos nem a página, e não tira caso real", async () => {
  await comunidade("c-cheia");
  review.addCase(review.buildCase({ reportId: "real", postId: "c-cheia_p", communityId: "c-cheia", reason: "spam", author: "vx_membro", ts: 1 }, { archive: false, why: "rejected-streak" }));
  for (let i = 0; i < 8; i++) await denunciaDeBloqueada("c-cheia", { postId: `inventado_${i}` });
  assert.equal(situacoes("c-cheia").length, 1 + review.MAX_MANUAL_WEAK);
  assert.equal(recebidas().length, review.MAX_MANUAL_WEAK);
  assert.match(await pagina("c-cheia"), /c-cheia_p/);
});

test("página mostra poucos casos e 'mais N', com os de membro antes", async () => {
  await comunidade("c-muitas");
  for (let i = 0; i < 6; i++) {
    await cacheNode.saveLocalPost({ id: `m_${i}`, type: "topic", communityId: "c-muitas", title: `Post ${i}`, author: "vx_terceiro", ts: 1 });
    const membro = i === 0;
    review.addCase(review.buildCase({ reportId: `mm_${i}`, postId: `m_${i}`, communityId: "c-muitas", reason: "spam", author: `vx_${i}`, ts: 1 }, { archive: false, why: membro ? "rejected-streak" : "not-member" }));
  }
  const html = await pagina("c-muitas");
  assert.equal(html.match(/href="#\/t\/m_\d/g).length, 3);
  assert.match(html, /#\/t\/m_0/);
  assert.match(html, /mais 3/);
});

test("corte da fila: saem primeiro os resolvidos, depois os de não membro; caso real fica", () => {
  const caso = (i, over) => ({ reportId: `c${i}`, postId: `p${i}`, communityId: "c", reporter: `r${i}`, reason: "spam", status: "manual", why: "rejected-streak", ...over });
  const fila = [
    ...Array.from({ length: 200 }, (_, i) => caso(i, { why: "not-member" })),
    ...Array.from({ length: 99 }, (_, i) => caso(1000 + i, { status: "restored" })),
    caso("real"), caso("real2", { status: "pending", why: "ok" }),
  ];
  const cortada = review.saveCases(fila);
  assert.equal(cortada.length, 300);
  assert.equal(cortada.filter((c) => c.status === "restored").length, 98);
  const cheia = review.saveCases([...Array.from({ length: 310 }, (_, i) => caso(i, { why: "not-member" })), caso("real")]);
  assert.ok(cheia.some((c) => c.reportId === "creal"));
});

test("caso sobre publicação da própria pessoa que modera não aparece para ela, nem se o post chega depois", async () => {
  await comunidade("c-propria");
  await cacheNode.saveLocalPost({ id: "c-propria_meu", type: "topic", communityId: "c-propria", title: "t", author: a, ts: 1 });
  await denunciaDeBloqueada("c-propria", { postId: "c-propria_meu" });
  await denunciaDeBloqueada("c-propria", { postId: "c-propria_meu2" });
  await cacheNode.saveLocalPost({ id: "c-propria_meu2", type: "topic", communityId: "c-propria", title: "t", author: a, ts: 1 });
  assert.doesNotMatch(await pagina("c-propria"), /c-propria_meu/);
  assert.equal(await faixaNoPost("c-propria", "c-propria_meu"), "");
});

test("remover a conta apaga as denúncias em espera dela, e só as dela", () => {
  const s = (i) => ({ reportId: `r${i}`, postId: "p", communityId: "c", author: "vx_quem", authorDisplay: "Nome", ts: Date.now() });
  review.holdReport({ signed: s(1), to: a });
  review.holdReport({ signed: s(2), to: b });
  review.dropHeldReports(b);
  assert.equal(review.heldReportsFor(b).length, 0);
  assert.equal(review.heldReportsFor(a).length, 1);
  const src = readFileSync(new URL("../client/js/app/profile-screen-account.js", import.meta.url), "utf8");
  assert.match(src, /dropAccountData\(targetRoute\);\s*dropHeldReports\(targetRoute\);/);
});

test("várias denúncias da mesma pessoa sobre a mesma publicação: um aviso e uma denúncia na conta", async () => {
  await comunidade("c-repete");
  for (let i = 0; i < 4; i++) await denunciaDeBloqueada("c-repete");
  assert.equal(recebidas().length, 1);
  assert.match(await pagina("c-repete"), /1 denúncia:/);
  await denunciaDeBloqueada("c-repete", { reason: "assedio" });
  assert.equal(recebidas().length, 1, "outro motivo entra no caso, sem outro aviso");
  assert.match(await pagina("c-repete"), /1 denúncia: [^<]*;/);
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
  review.dropHeldReports("vx_m", "r0", storage);
  assert.equal(review.heldReportsFor("vx_m", storage).length, review.MAX_HELD_PER_REPORTER - 1);
  store.clear();
  review.holdReport({ signed: s(1, "vx_v", agora - review.REPORT_MAX_AGE_MS - 1), to: "vx_m" }, storage, agora);
  assert.equal(review.heldReportsFor("vx_m", storage).length, 0);
});
