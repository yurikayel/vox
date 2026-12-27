/**
 * @file A denúncia nunca chega a quem é denunciado, e motivo grave não vai à moderação da comunidade: envio
 * automático, link manual, aviso que volta do moderador natural e o que a tela final diz. Relay em memória, com a
 * chave de DM de quem modera conhecida: sem a correção, o envelope sai de verdade.
 */
import "./setup.js";
import test, { before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { installFakeDom } from "./helpers/cov-t6-dom.mjs";
import { installRelay } from "./helpers/cov-t1-dm-env.mjs";
import { waitUntil } from "./helpers/wait-until.js";
import * as cryptoDm from "../client/js/crypto-dm.js";
import * as localAccount from "../client/js/identity/local-account.js";
import * as cache from "../client/js/cache-node.js";
import * as ageGate from "../client/js/age-gate.js";
import * as report from "../client/js/report.js";
import { cacheUserDmPub, getCachedUserDmPub } from "../client/js/graphql.js";
import { canonicalCommunityPostId } from "../client/js/community-updates.js";

const doc = installFakeDom();
const flow = await import("../client/js/app/report-flow.js");
const naturalCase = await import("../client/js/app/natural-case-flow.js");

const DONO = "vx_Dono_Denuncia";
const AUTOR = "vx_autor_denuncia";
const COMM = "c-denuncia";
let relay = null;
let me = "";

const post = (id, author, extra = {}) => cache.saveLocalPost({ id, type: "topic", communityId: COMM, title: id, author, ts: 1, ...extra });

before(async () => {
  localStorage.clear();
  me = (await localAccount.ensureLocalAccount()).routeId;
  cacheUserDmPub(DONO, (await cryptoDm.ensureDmKeys()).publicJwk);
  localStorage.setItem("vox-cantina-v1", "true");
  localStorage.setItem("vox-pact-accepted", "true");
  ageGate.confirmAdult();
  await cache.saveLocalPost({ id: canonicalCommunityPostId(COMM), type: "community", communityId: COMM, title: "Bairro", author: DONO, ts: 1 });
  await post("d_dono", DONO);
  await post("d_autor", AUTOR);
  await post("d_grave", AUTOR);
});

let conversaAntes = 0;
beforeEach(async () => {
  relay = installRelay(me);
  conversaAntes = (await cache.getDmMessages(DONO)).length;
});

const modal = () => doc.getElementById("report-modal-container");
const link = () => doc.getElementById("btn-report-to-mod");

async function denuncia(ctx, reason) {
  flow.openReportFlow(ctx);
  const form = doc.getElementById("form-report");
  form.querySelectorAll('input[name="report-reason"]').find((r) => r.value === reason).checked = true;
  form.dispatchEvent({ type: "submit", target: form });
  await waitUntil(() => /Denúncia registrada/.test(modal().textContent), 6000);
}

/** Nada saiu do aparelho, nada ficou na conversa com quem modera e a tela não oferece nem afirma entrega. */
async function assertNinguemRecebeu() {
  assert.deepEqual(relay.pushed.map((p) => p.to), [], "nenhum envelope saiu");
  assert.equal((await cache.getDmMessages(DONO)).length, conversaAntes, "nada na conversa com quem modera");
  assert.equal(link(), null, "sem link manual");
  assert.doesNotMatch(modal().textContent, /enviada à moderação, assinada|caixa de saída|Enviar aos moderadores/);
}

test("denúncia do post de quem modera a comunidade não sai do aparelho e a tela diz por quê", async () => {
  await denuncia({ postId: "d_dono", authorRoute: DONO, communityId: COMM }, "assedio");
  await assertNinguemRecebeu();
  assert.match(modal().textContent, /não foi enviada à moderação, porque quem modera esta comunidade é a pessoa denunciada/);
  assert.ok(report.hasReported("d_dono"), "a denúncia continua guardada no aparelho");
});

test("vale também quando a tela não informa o autor ou informa outro, e sem diferenciar maiúsculas", async () => {
  for (const authorRoute of ["", "vx_nome_errado", DONO.toLowerCase()]) {
    await denuncia({ postId: "d_dono", authorRoute, communityId: COMM }, "odio");
    await assertNinguemRecebeu();
  }
});

test("sem saber quem é denunciado, não envia", async () => {
  await denuncia({ postId: "d_nao_guardado", authorRoute: "", communityId: COMM }, "assedio");
  await assertNinguemRecebeu();
  assert.match(modal().textContent, /Este aparelho não sabe quem publicou/);
  assert.doesNotMatch(modal().textContent, /não tem moderador conhecido/);
});

test("um `owner` escrito pelo autor no próprio post não segura a denúncia nem acusa a moderação", async () => {
  await post("d_owner_falso", AUTOR, { owner: DONO, sig: "s", pubKey: {} });
  for (const authorRoute of [AUTOR, "", DONO]) {
    relay.pushed.length = 0;
    await denuncia({ postId: "d_owner_falso", authorRoute, communityId: COMM }, "assedio");
    assert.deepEqual(relay.pushed.map((p) => p.to), [DONO]);
    assert.doesNotMatch(modal().textContent, /pessoa denunciada/);
  }
});

test("item do índice remoto, sem `author`: vale o `owner` da transação", async () => {
  await cache.saveLocalPost({ id: "d_remoto", type: "topic", communityId: COMM, title: "r", owner: DONO, ts: 1 });
  await denuncia({ postId: "d_remoto", authorRoute: "", communityId: COMM }, "assedio");
  assert.deepEqual(relay.pushed, []);
  assert.match(modal().textContent, /é a pessoa denunciada/);
});

test("dono por carteira e autor por conta local: sem vínculo provado, a denúncia não sai e a tela explica", async () => {
  const carteira = "CarteiraDoDono_0123456789abcdefghijklmnopqrs";
  cacheUserDmPub(carteira, getCachedUserDmPub(DONO));
  await cache.saveLocalPost({ id: canonicalCommunityPostId("c-carteira"), type: "community", communityId: "c-carteira", title: "Loja", owner: carteira, author: carteira, ts: 1 });
  await cache.saveLocalPost({ id: "d_carteira", type: "topic", communityId: "c-carteira", title: "x", author: AUTOR, ts: 1 });
  await denuncia({ postId: "d_carteira", authorRoute: AUTOR, communityId: "c-carteira" }, "assedio");
  assert.deepEqual(relay.pushed, []);
  assert.equal(link(), null);
  assert.match(modal().textContent, /Não deu para confirmar/);
});

test("quem modera denuncia na própria comunidade: a tela não diz que falta moderador", async () => {
  await cache.saveLocalPost({ id: canonicalCommunityPostId("c-minha"), type: "community", communityId: "c-minha", title: "Minha", author: me, ts: 1 });
  await cache.saveLocalPost({ id: "d_minha", type: "topic", communityId: "c-minha", title: "x", author: AUTOR, ts: 1 });
  await denuncia({ postId: "d_minha", authorRoute: AUTOR, communityId: "c-minha" }, "spam");
  assert.match(modal().textContent, /Você modera esta comunidade/);
  assert.doesNotMatch(modal().textContent, /não tem moderador conhecido/);
});

test("motivo grave não vai à moderação da comunidade; a tela manda aos canais oficiais", async () => {
  for (const { id } of report.REPORT_REASONS.filter((r) => r.grave)) {
    await denuncia({ postId: "d_grave", authorRoute: AUTOR, communityId: COMM }, id);
    await assertNinguemRecebeu();
    assert.match(modal().textContent, /não foi enviada a ninguém/);
    assert.match(modal().textContent, /Caso grave: denuncie também às autoridades/);
  }
});

test("falha inesperada ao enviar não vira promessa de caixa de saída", async () => {
  const certa = getCachedUserDmPub(DONO);
  cacheUserDmPub(DONO, { kty: "EC", crv: "P-256", x: "quebrada", y: "quebrada" });
  await denuncia({ postId: "d_autor", authorRoute: AUTOR, communityId: COMM }, "spam");
  cacheUserDmPub(DONO, certa);
  assert.deepEqual(relay.pushed, []);
  assert.doesNotMatch(modal().textContent, /caixa de saída/);
  assert.match(modal().textContent, /Não deu para entregar a denúncia à moderação agora/);
});

test("denúncia comum contra outra pessoa segue indo a quem modera", async () => {
  await denuncia({ postId: "d_autor", authorRoute: AUTOR, communityId: COMM }, "assedio");
  assert.deepEqual(relay.pushed.map((p) => p.to), [DONO]);
  assert.match(modal().textContent, /A denúncia foi enviada à moderação/);
  assert.match(link().getAttribute("href"), /^#\/dm\/vx_Dono_Denuncia/);
});

test("moderador natural: a decisão não é contada a quem modera quando é a pessoa denunciada", async () => {
  for (const [action, n] of [["revisao", 1], ["recusar", 2]]) {
    const caseId = `caso_dono_${n}`;
    naturalCase.receiveCase({ caseId, postId: "d_dono", communityId: COMM, target: DONO, reason: "assedio", side: "reporter" });
    const sent = [];
    const deps = {
      getDmPub: async () => "PUB", seal: async () => ({ id: "e", ts: 1 }),
      dispatch: async (to) => { sent.push(to); return "delivered"; }, saveDm: async () => {},
    };
    const c = naturalCase.listCases().find((x) => x.caseId === caseId);
    const msg = await naturalCase.decideCase("vx_padrinho", c, action, deps);
    assert.deepEqual(sent, []);
    assert.match(msg, /não foi enviada à moderação/);
    const html = naturalCase.renderCasesHtml(naturalCase.listCases().filter((x) => x.caseId === caseId));
    assert.match(html, /não foi enviada à moderação/);
    assert.doesNotMatch(html, /data-case-action/);
  }
});
