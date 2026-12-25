/**
 * @file Conta bloqueada não entrega mensagem, reação, leitura nem aviso "adicionou você", com remetente provado ou não,
 * e desconhecido não entrega o aviso quando a conta não aceita desconhecidos. A volta da conta (guardiões) continua
 * de pé, e desbloquear volta ao normal.
 */
import "./setup.js";
import test, { before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { installFakeDom, captureToasts } from "./helpers/cov-t6-dom.mjs";
import { installRelay, settle } from "./helpers/cov-t1-dm-env.mjs";
import { newPeerRoute, sealAsPeer } from "./helpers/dm-auth.js";
import * as cryptoDm from "../client/js/crypto-dm.js";
import * as localAccount from "../client/js/identity/local-account.js";
import * as guardians from "../client/js/identity/guardians.js";
import * as cacheNode from "../client/js/cache-node.js";
import * as contacts from "../client/js/contacts.js";
import * as notify from "../client/js/contact-notify.js";
import * as dmMsg from "../client/js/dm-messenger.js";
import { readAccountData } from "../client/js/social.js";
import * as mod from "../client/js/moderation.js";
import { TIER_STORAGE_KEY } from "../client/js/age-gate.js";
import { dispatchDirectMessage } from "../client/js/peers-events.js";
import { ingestDecryptedEnvelope } from "../client/js/app/dm-wire.js";
import { listPendingAddedYouNotices } from "../client/js/app/contact-notify-flow.js";
import { receiveGuardianDm } from "../client/js/app/guardians-flow.js";
import { initDmListeners } from "../client/js/app/screens-dm.js";
import { makeDeps } from "./guardians-harness.js";

const toasts = captureToasts(installFakeDom());
// O documento de mentira escreve `target` no evento, o que o `CustomEvent` do Node não deixa.
globalThis.CustomEvent = class { constructor(type, init = {}) { Object.assign(this, { type, detail: init.detail }); } };
let me = "";
let peer = "";
let myPub = null;
let seq = 0;

before(async () => {
  localStorage.clear();
  me = (await localAccount.ensureLocalAccount()).routeId;
  peer = (await localAccount.createAdditionalAccount({ displayName: "Pessoa" })).routeId;
  await localAccount.switchActiveAccount(me);
  myPub = (await cryptoDm.ensureDmKeys()).publicJwk;
  installRelay(me);
  globalThis.location = { hash: "#/feed", origin: "https://vox.test", pathname: "/app/", search: "" };
  initDmListeners();
});

beforeEach(() => {
  for (const b of mod.getBlockedUsers()) mod.unblockUser(b.routeId);
  localStorage.removeItem(TIER_STORAGE_KEY);
  localStorage.removeItem("vox-added-by-alerts-v1");
  toasts.length = 0;
});

const env = (from) => ({ id: `blq_${++seq}`, from, to: me, ts: Date.now() });
const PROVADO = (from) => ({ level: "verified", from });
const DECLARADO = (from) => ({ level: "claimed", from });
const texto = (text) => dmMsg.serializeDmPayload({ text });

/** Assina um corpo como a outra conta deste navegador e volta para a minha. */
async function signAsPeer(body) {
  await localAccount.switchActiveAccount(peer);
  const signed = await localAccount.signPayload(body);
  await localAccount.switchActiveAccount(me);
  return signed;
}
const aviso = async (ts) => notify.serializeContactAddedDm(await signAsPeer(notify.buildContactAddedPayload({ to: me, displayName: "Texto livre", avatarUrl: "https://ex/a.png", now: ts })));
const pendentes = () => listPendingAddedYouNotices().map((n) => n.routeId);

for (const [nome, auth] of [["provado", PROVADO], ["só declarado", DECLARADO]]) {
  test(`bloqueada, remetente ${nome}: a mensagem não entra; desbloquear volta ao normal`, async () => {
    const who = `vx_blq_msg_${++seq}`;
    contacts.addContact(who, "Era contato");
    mod.blockUser(who);
    assert.equal(await ingestDecryptedEnvelope(env(who), texto("oi"), auth(who)), false);
    assert.deepEqual(await cacheNode.getDmMessages(who), []);
    mod.unblockUser(who);
    assert.equal(await ingestDecryptedEnvelope(env(who), texto("oi de novo"), auth(who)), true);
    assert.equal((await cacheNode.getDmMessages(who)).length, 1);
  });
}

test("bloqueada: reação e leitura não mudam a conversa; desbloqueada, mudam", async () => {
  const who = `vx_blq_reage_${++seq}`;
  await cacheNode.saveDmMessage({ id: "blq_minha", peerAddress: who, from: me, to: who, text: "minha", status: "delivered", ts: 100 });
  const reage = dmMsg.serializeDmReaction({ targetId: "blq_minha", emoji: "👍" });
  const leu = dmMsg.serializeDmReadReceipt({ upToTs: 500 });
  mod.blockUser(who);
  assert.equal(await ingestDecryptedEnvelope(env(who), reage, PROVADO(who)), false);
  assert.equal(await ingestDecryptedEnvelope(env(who), leu, PROVADO(who)), false);
  let [m] = await cacheNode.getDmMessages(who);
  assert.deepEqual([m.status, m.reactions], ["delivered", {}]);
  mod.unblockUser(who);
  await ingestDecryptedEnvelope(env(who), reage, PROVADO(who));
  await ingestDecryptedEnvelope(env(who), leu, PROVADO(who));
  [m] = await cacheNode.getDmMessages(who);
  assert.deepEqual([m.status, m.reactions], ["read", { "👍": [who] }]);
});

test("bloqueada, remetente só declarado: conteúdo que mexe em estado é descartado, não retido na caixa", async () => {
  const who = `vx_blq_held_${++seq}`;
  const raw = JSON.stringify({ qualquer: "coisa" });
  assert.equal(await ingestDecryptedEnvelope(env(who), raw, DECLARADO(who)), "held");
  mod.blockUser(who);
  assert.equal(await ingestDecryptedEnvelope(env(who), raw, DECLARADO(who)), false);
});

test("mensagem ao vivo de conta bloqueada não mostra aviso de mensagem nova", async () => {
  const who = await newPeerRoute();
  const chega = async () => {
    toasts.length = 0;
    dispatchDirectMessage(await sealAsPeer(myPub, "oi", { from: who, to: me }));
    await settle(300);
    return toasts.map((t) => t.text).join("|");
  };
  mod.blockUser(who);
  assert.equal(await chega(), "");
  mod.unblockUser(who);
  assert.match(await chega(), /Nova mensagem de/);
});

test("aviso 'adicionou você' de conta bloqueada não alerta nem aparece, provado, declarado ou sem remetente no envelope", async () => {
  mod.blockUser(peer);
  let ts = 1000;
  for (const auth of [PROVADO(peer), DECLARADO(peer), DECLARADO("")]) {
    await ingestDecryptedEnvelope(env(auth.from), await aviso(++ts), auth);
    await settle();
    assert.deepEqual(notify.listIncomingContactNotices(), []);
    assert.deepEqual(toasts.map((t) => t.text), []);
  }
  const guardado = readAccountData(notify.ADDED_BY_STORAGE_KEY);
  assert.match(guardado, new RegExp(peer));
  assert.doesNotMatch(guardado, /Texto livre|ex\/a\.png/, "nome e foto não são guardados");
  assert.equal(notify.hasAddedYou(peer), true, "o laço mútuo que os guardiões pedem não se perde");
  mod.unblockUser(peer);
  assert.deepEqual(pendentes(), [], "o aviso recusado não ressurge");
  await ingestDecryptedEnvelope(env(peer), await aviso(2000), PROVADO(peer));
  assert.deepEqual(pendentes(), [peer], "aviso novo volta ao normal");
});

test("aviso que já estava na tela Pessoas some com o bloqueio e volta ao desbloquear", async () => {
  await ingestDecryptedEnvelope(env(peer), await aviso(3000), PROVADO(peer));
  assert.deepEqual(pendentes(), [peer]);
  mod.blockUser(peer);
  assert.deepEqual(pendentes(), []);
  await ingestDecryptedEnvelope(env(peer), await aviso(3500), PROVADO(peer));
  mod.unblockUser(peer);
  assert.deepEqual(pendentes(), [peer]);
});

test("conta que não aceita desconhecidos: o aviso só aparece se vier de contato", async () => {
  notify.dismissIncomingContactNotice(peer);
  localStorage.setItem(TIER_STORAGE_KEY, JSON.stringify({ v: 2, tier: "13-17" }));
  await ingestDecryptedEnvelope(env(peer), await aviso(4000), PROVADO(peer));
  await settle();
  assert.deepEqual(notify.listIncomingContactNotices(), []);
  assert.deepEqual(toasts.map((t) => t.text), []);
  assert.equal(notify.hasAddedYou(peer), true);
  contacts.addContact(peer, "Agora é contato");
  await ingestDecryptedEnvelope(env(peer), await aviso(5000), PROVADO(peer));
  assert.deepEqual(notify.listIncomingContactNotices().map((n) => n.routeId), [peer]);
});

test("volta da conta: pedaço de guardião de conta bloqueada é guardado e confirmado, sem mostrar texto dela", async () => {
  const signed = await signAsPeer({ type: guardians.REVOKE_TYPE, v: 0, to: me, splitId: "s1", ts: Date.now() });
  mod.blockUser(peer);
  assert.equal(await ingestDecryptedEnvelope(env(peer), guardians.serializeGuardianDm(signed), PROVADO(peer)), "guardian");
  const { bodies } = guardians.buildShareBodies({ secret: new Uint8Array(32).fill(7), kind: "chave", ownerName: "Texto livre", guardians: [me, "vx_g2", "vx_g3"], m: 2 });
  const share = await signAsPeer(bodies[0].body);
  const recibos = [];
  const alertas = [];
  const deps = makeDeps(me, recibos, { alert: (t) => alertas.push(t) });
  await receiveGuardianDm({ from: peer }, guardians.serializeGuardianDm(share), deps);
  assert.equal(recibos.length, 1, "a dona recebe o recibo");
  assert.deepEqual(alertas, []);
  mod.unblockUser(peer);
  await receiveGuardianDm({ from: peer }, guardians.serializeGuardianDm(share), deps);
  assert.equal(alertas.length, 1);
});
