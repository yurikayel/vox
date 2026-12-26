/**
 * @file O bloqueio é da conta, não do aparelho: com duas contas no mesmo navegador, o que uma bloqueia não apaga nada da
 * outra. Cobre a passagem da lista antiga, a caixa do relay (conteúdo e contagem), a denúncia assinada de quem está
 * bloqueado e o aviso de abertura de cofre, que só vale de quem guarda o cofre.
 */
import "./setup.js";
import test, { before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { installFakeDom, captureToasts } from "./helpers/cov-t6-dom.mjs";
import { installRelay, settle } from "./helpers/cov-t1-dm-env.mjs";
import { newPeerRoute, sealAsPeer } from "./helpers/dm-auth.js";
import * as cryptoDm from "../client/js/crypto-dm.js";
import * as localAccount from "../client/js/identity/local-account.js";
import * as cacheNode from "../client/js/cache-node.js";
import * as dmMsg from "../client/js/dm-messenger.js";
import * as mod from "../client/js/moderation.js";
import * as review from "../client/js/report-review.js";
import * as mesh from "../client/js/vault/mesh-vault.js";
import { dropAccountData } from "../client/js/social.js";
import { canonicalCommunityPostId } from "../client/js/community-updates.js";
import { ingestDecryptedEnvelope } from "../client/js/app/dm-wire.js";
import { receiveReportDm } from "../client/js/app/report-dm.js";
import { receiveMeshDm } from "../client/js/app/mesh-vault-flow.js";
import { pollInboxMessages } from "../client/js/app/screens-dm-inbox.js";

const ANTIGA = "vox-moderation-blocked-v1";
const toasts = captureToasts(installFakeDom());
let a = "";
let b = "";
let seq = 0;

before(async () => {
  localStorage.clear();
  a = (await localAccount.ensureLocalAccount()).routeId;
  b = (await localAccount.createAdditionalAccount({ displayName: "Outra conta" })).routeId;
});

beforeEach(async () => {
  for (const id of [a, b]) {
    await localAccount.switchActiveAccount(id);
    for (const x of mod.getBlockedUsers()) mod.unblockUser(x.routeId);
  }
  await localAccount.switchActiveAccount(a);
  toasts.length = 0;
});

const env = (from, to) => ({ id: `conta_${++seq}`, from, to, ts: Date.now() });
const provado = (from) => ({ level: "verified", from });
const texto = (text) => dmMsg.serializeDmPayload({ text });
const antiga = (...ids) => localStorage.setItem(ANTIGA, JSON.stringify(ids.map((routeId) => ({ routeId, reason: "", blockedAt: 1 }))));

/** Volta o aparelho ao formato anterior: uma lista só, sem dono. */
function voltaAoFormatoAntigo(...ids) {
  for (const id of [a, b, "contas"]) localStorage.removeItem(`${ANTIGA}:${id}`);
  antiga(...ids);
}

test("bloquear na conta A não bloqueia na conta B, e desbloquear em B não mexe em A", async () => {
  mod.blockUser("vx_x");
  await localAccount.switchActiveAccount(b);
  assert.equal(mod.isUserBlocked("vx_x"), false);
  mod.blockUser("vx_x");
  mod.unblockUser("vx_x");
  await localAccount.switchActiveAccount(a);
  assert.equal(mod.isUserBlocked("vx_x"), true);
});

test("a mensagem segue a lista da conta destinatária, mesmo com a outra ativa", async () => {
  const x = `vx_dest_${++seq}`;
  mod.blockUser(x);
  assert.equal(await ingestDecryptedEnvelope(env(x, b), texto("para B"), provado(x)), true, "A está ativa e bloqueou; B não");
  await localAccount.switchActiveAccount(b);
  assert.equal(await ingestDecryptedEnvelope(env(x, a), texto("para A"), provado(x)), false, "B está ativa; quem bloqueou foi A");
});

test("caixa do relay: a mensagem para B é guardada; a de bloqueada não conta como nova", async () => {
  const x = await newPeerRoute();
  mod.blockUser(x);
  await localAccount.switchActiveAccount(b);
  const relay = installRelay(b);
  const pub = (await cryptoDm.ensureDmKeys()).publicJwk;
  relay.inbox.push(await sealAsPeer(pub, texto("oi, B"), { from: x, to: b }));
  assert.equal(await pollInboxMessages(b), 1);
  assert.equal((await cacheNode.getDmMessages(x)).length, 1);
  mod.blockUser(x);
  relay.inbox.push(await sealAsPeer(pub, texto("de novo"), { from: x, to: b }));
  assert.equal(await pollInboxMessages(b), 0, "o que foi descartado não é novidade");
  assert.equal((await cacheNode.getDmMessages(x)).length, 1);
});

test("lista antiga do aparelho: toda conta que já existia fica com ela, e depois cada uma segue a sua", async () => {
  voltaAoFormatoAntigo("vx_antigo_1", "vx_antigo_2");
  assert.equal(mod.isUserBlocked("vx_antigo_1"), true);
  mod.unblockUser("vx_antigo_1");
  await localAccount.switchActiveAccount(b);
  assert.deepEqual(mod.getBlockedUsers().map((x) => x.routeId), ["vx_antigo_1", "vx_antigo_2"]);
  const c = (await localAccount.createAdditionalAccount({ displayName: "Criada depois" })).routeId;
  await localAccount.switchActiveAccount(c);
  assert.deepEqual(mod.getBlockedUsers(), [], "conta criada depois não herda");
  dropAccountData(c);
});

test("lista antiga com armazenamento cheio: ninguém perde bloqueio, e a passagem termina depois", async () => {
  voltaAoFormatoAntigo("vx_cheio");
  const real = localStorage.setItem;
  localStorage.setItem = () => { throw new Error("cheio"); };
  try {
    assert.equal(mod.isUserBlocked("vx_cheio"), true);
    assert.equal(mod.isUserBlocked("vx_cheio", b), true);
  } finally {
    localStorage.setItem = real;
  }
  assert.equal(mod.isUserBlocked("vx_cheio", b), true);
  assert.equal(localStorage.getItem(ANTIGA), null, "a lista sem dono sai depois de copiada");
});

test("lista antiga sem conta no aparelho continua valendo", () => {
  const guardado = ["vox-local-account-v1", "vox-accounts-vault-v1", "vox-unowned-data-owner-v1"].map((k) => [k, localStorage.getItem(k)]);
  for (const [k] of guardado) localStorage.removeItem(k);
  antiga("vx_sem_conta");
  assert.equal(mod.isUserBlocked("vx_sem_conta"), true);
  for (const [k, v] of guardado) if (v !== null) localStorage.setItem(k, v);
  localStorage.removeItem(ANTIGA);
});

test("destinatário por carteira usa a lista da conta ativa", () => {
  mod.blockUser("vx_x");
  assert.equal(mod.isUserBlocked("vx_x", "EnderecoDeCarteira"), true);
});

test("denúncia assinada de conta bloqueada vira caso, sem mensagem na conversa nem nome no aviso", async () => {
  const COMM = "c-bloq-denuncia";
  await cacheNode.saveLocalPost({ id: canonicalCommunityPostId(COMM), type: "community", communityId: COMM, title: "Bairro", author: a, ts: 1 });
  await cacheNode.saveLocalPost({ id: "p_terceiro", type: "topic", communityId: COMM, title: "t", author: "vx_terceiro", ts: 1 });
  await cacheNode.saveLocalPost({ id: "mem_b", type: "membership", communityId: COMM, author: b, joinedAt: 1, ts: 1 });
  const rec = { id: `rep_${++seq}`, postId: "p_terceiro", communityId: COMM, reason: "spam", detail: "texto livre", ts: Date.now() };
  await localAccount.switchActiveAccount(b);
  const signed = await localAccount.signPayload(review.buildSignedReportBody(rec));
  await localAccount.switchActiveAccount(a);
  mod.blockUser(b);
  const raw = review.serializeReportDm(signed, review.buildReportDmMessage(rec));
  assert.equal(await ingestDecryptedEnvelope(env(b, a), raw, provado(b)), false);
  await settle(100);
  assert.equal(review.listCases().filter((c) => c.reportId === rec.id).length, 1, "o caso existe");
  assert.deepEqual(await cacheNode.getDmMessages(b), [], "nada na conversa");
  const aviso = toasts.map((t) => t.text).join("|");
  assert.match(aviso, /Denúncia recebida/);
  assert.doesNotMatch(aviso, /texto livre|Outra conta|pela conversa/);
  assert.ok(!aviso.includes(b.slice(0, 8)));
});

test("quem recebe a denúncia: com `author`, um `owner` escrito no post não muda quem é o denunciado", async () => {
  const visto = [];
  const store = new Map();
  const deps = {
    verify: async () => true, getSelves: async () => ["vx_mod"], getCommunity: async () => ({ owner: "vx_mod", moderators: "" }),
    getPost: async () => ({ id: "p", author: "vx_autor", owner: "vx_mod" }), checkMembership: async () => true,
    dispatchModAction: async (_c, action) => visto.push(action), notify: () => {}, now: () => Date.now(),
    storage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) },
  };
  const rec = { id: "rep_owner", postId: "p", communityId: "c", reason: "spam", detail: "", ts: Date.now() };
  const signed = { ...(await localAccount.signPayload(review.buildSignedReportBody(rec))), author: "vx_quem" };
  const kase = await receiveReportDm({}, signed, deps);
  assert.equal(kase.why, "ok");
  assert.deepEqual(visto, [review.REVIEW_HIDE_ACTION]);
});

test("aviso de abertura de cofre: vale de quem guarda e de laço mútuo; estranha e bloqueada não alertam", async () => {
  const alertas = [];
  const base = { getMe: () => a, verify: async () => true, alert: (t) => alertas.push(t), now: () => 10, mutual: async (ids) => ids.filter((id) => id === "vx_laco") };
  const avisa = async (author) => {
    alertas.length = 0;
    await receiveMeshDm({ from: author }, mesh.serializeMeshDm({ ...mesh.buildNoticeBody({ to: a, requestId: `r_${++seq}`, firstSeen: 5 }), author, sig: "s", pubKey: {} }), base);
    return alertas.length;
  };
  mod.blockUser("vx_bloqueada");
  mod.blockUser("vx_guarda");
  assert.equal(await avisa("vx_bloqueada"), 0);
  assert.equal(await avisa("vx_guarda_desconhecida"), 1, "aparelho sem registro de guardas não perde o alerta");
  localStorage.setItem(mesh.MINE_STORAGE, JSON.stringify({ routeId: a, address: "a".repeat(64), record: {}, updatedAt: 1, sentTo: ["vx_guarda"], previousHolders: ["vx_antes"] }));
  assert.ok(mesh.loadMine());
  assert.equal(await avisa("vx_estranha"), 0, "com registro, quem não guarda não alerta");
  assert.equal(await avisa("vx_guarda"), 1, "guarda avisa mesmo bloqueada");
  assert.equal(await avisa("vx_antes"), 1);
  assert.equal(await avisa("vx_laco"), 1, "outro aparelho da conta pode ter mandado a cópia");
});
