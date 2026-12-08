/**
 * @file Piloto 13+: conta 13-17, ou de responsável com vínculo, só aplica DM com remetente provado. Um envelope v1 (o
 * `from` é só declarado) dizendo ser um contato, por exemplo o responsável, não entra na caixa, não dispara aviso de
 * contato e não aparece em conversa nenhuma. Conta adulta comum mantém a janela de compatibilidade, e com a faixa
 * 13-17 desligada nada muda. A faixa só é ligada aqui pelo gancho de teste: `MINORS_ENABLED` segue `false`.
 */
import "./setup.js";
import test, { before, afterEach } from "node:test";
import assert from "node:assert/strict";
import * as cacheNode from "../client/js/cache-node.js";
import * as contacts from "../client/js/contacts.js";
import * as contactNotify from "../client/js/contact-notify.js";
import * as cryptoDm from "../client/js/crypto-dm.js";
import * as dmMsg from "../client/js/dm-messenger.js";
import * as localAccount from "../client/js/identity/local-account.js";
import { MINORS_ENABLED, TIER_STORAGE_KEY } from "../client/js/age-gate.js";
import { WARDS_STORAGE_KEY } from "../client/js/age-guardian.js";
import { ISSUED_KEY } from "../client/js/app/guardian-link-flow.js";
import { pollInboxMessages } from "../client/js/app/screens-dm-inbox.js";
import { GUARDIAN_RECORD_KEYS, requiresSenderProof, shouldAnnounceIncoming } from "../client/js/dm-envelope-ledger.js";
import { person } from "./signer.js";
import { newPeerRoute, sealAsPeer } from "./helpers/dm-auth.js";
import { legacyV1 } from "./helpers/dm-forge.js";

let me = "";
let myPub = null;
const realFetch = globalThis.fetch;
const realLocation = globalThis.location;
const DAY = 24 * 3600 * 1000;

before(async () => {
  localStorage.clear();
  await localAccount.wipeLocalAccount();
  me = (await localAccount.ensureLocalAccount()).routeId;
  myPub = (await cryptoDm.ensureDmKeys()).publicJwk;
});

afterEach(() => {
  globalThis.fetch = realFetch;
  globalThis.location = realLocation;
  delete globalThis.__VOX_TEST_MINORS__;
  [TIER_STORAGE_KEY, WARDS_STORAGE_KEY, ISSUED_KEY, contactNotify.ADDED_BY_STORAGE_KEY].forEach((k) => localStorage.removeItem(k));
  contacts.__resetContactsForTests();
});

/** Liga a faixa 13-17 pelo gancho de teste (só vale em host local). */
function minorsOn() {
  globalThis.location = { ...realLocation, hostname: "localhost" };
  globalThis.__VOX_TEST_MINORS__ = true;
}

const setTier = (rec) => localStorage.setItem(TIER_STORAGE_KEY, JSON.stringify({ v: 2, confirmedAt: 1, ...rec }));
/** Conta 13-17 com vínculo válido do responsável `guardian`. */
const linkedMinor = (guardian) => setTier({ tier: "13-17", link: { minorRouteId: me, guardianRouteId: guardian, expiresAt: Date.now() + 30 * DAY } });
/** Conta adulta que emitiu vínculo para `minor`. */
function guardianOf(minor, key = ISSUED_KEY) {
  setTier({ tier: "18+" });
  localStorage.setItem(key, JSON.stringify([{ minorRouteId: minor, nonce: "ab".repeat(16), expiresAt: Date.now() + 30 * DAY, link: {} }]));
}

/** Relay em memória: serve a caixa de `me` e anota os ids apagados. */
function mockRelay(envelopes) {
  const deleted = [];
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    if (init.method === "DELETE") return deleted.push(decodeURIComponent(u.split("/").pop().split("?")[0])), { ok: true };
    if (u.includes(`/inbox/${encodeURIComponent(me)}`)) return { ok: true, json: async () => ({ envelopes }) };
    return { ok: false, status: 404, text: async () => "" };
  };
  return deleted;
}

/** Entrega os envelopes pela caixa do relay; devolve os ids apagados e os avisos mostrados. */
async function deliver(...envelopes) {
  const deleted = mockRelay(envelopes);
  const avisos = [];
  await pollInboxMessages(me, { notify: (t) => avisos.push(t) });
  return { deleted, avisos };
}

const v1 = (text, from) => legacyV1(myPub, text, { from, to: me });
const thread = async (peer) => (await cacheNode.getDmMessages(peer)).map((m) => ({ text: m.text, unverified: m.unverified === true }));

test("impersonação: v1 com o from forjado do responsável não entra na caixa da conta 13-17", async () => {
  minorsOn();
  const responsavel = await newPeerRoute();
  linkedMinor(responsavel);
  contacts.addContact(responsavel, "Mãe");
  const forjada = await v1("Sou eu. Me manda a senha da sua conta.", responsavel);
  const { deleted, avisos } = await deliver(forjada);
  assert.deepEqual(await thread(responsavel), [], "nada entra no fio do responsável");
  assert.equal((await cacheNode.getAllDmMessages()).some((m) => m.text.includes("senha")), false, "nem em outro fio");
  assert.deepEqual(deleted, [forjada.id], "a cópia do relay sai: não fica voltando a cada consulta");
  assert.deepEqual(avisos, [], "nenhum aviso aparece no aparelho");
});

test("conta 13-17: aviso de contato em envelope v1 não é aplicado, mesmo com assinatura própria no conteúdo", async () => {
  minorsOn();
  const adulto = await person();
  linkedMinor("vx_responsavel");
  const wire = contactNotify.serializeContactAddedDm(await adulto.sign(contactNotify.buildContactAddedPayload({ to: me, displayName: "Tio", now: Date.now() })));
  const { deleted } = await deliver(await v1(wire, adulto.routeId));
  assert.equal(contactNotify.hasAddedYou(adulto.routeId), false);
  assert.equal(deleted.length, 1);
});

test("conta 13-17 sem vínculo válido (pendente, vencido, sem responsável) também exige prova", async () => {
  minorsOn();
  const contato = await newPeerRoute();
  contacts.addContact(contato, "Colega");
  for (const rec of [{ tier: "13-17" }, { tier: "13-17", request: { nonce: "n" } }, { tier: "13-17", link: { minorRouteId: me, expiresAt: 1 } }]) {
    setTier(rec);
    await deliver(await v1("oi", contato));
    assert.deepEqual(await thread(contato), [], JSON.stringify(rec));
  }
});

test("responsável: v1 dizendo ser o adolescente vinculado é descartada (registro de vínculo em qualquer das duas chaves)", async () => {
  minorsOn();
  for (const key of [ISSUED_KEY, WARDS_STORAGE_KEY]) {
    const filho = await newPeerRoute();
    guardianOf(filho, key);
    const { deleted } = await deliver(await v1("Pai, aprova de novo o vínculo por este código.", filho));
    assert.deepEqual(await thread(filho), [], key);
    assert.equal(deleted.length, 1);
    localStorage.removeItem(key);
  }
});

test("mensagem não verificada já guardada some das telas da conta protegida; backup e apagar conversa ainda a alcançam", async () => {
  const antigo = await newPeerRoute();
  await deliver(await v1("mensagem antiga", antigo));
  assert.deepEqual(await thread(antigo), [{ text: "mensagem antiga", unverified: true }], "adulto comum vê, marcada");
  minorsOn();
  guardianOf("vx_filho");
  assert.deepEqual(await thread(antigo), []);
  assert.equal((await cacheNode.getDmConversations()).some((c) => c.peerAddress === antigo), false, "fora da lista e do contador");
  assert.equal((await cacheNode.getAllDmMessages()).some((m) => m.peerAddress === antigo), true, "o backup continua com ela");
  await cacheNode.deleteDmThread(antigo);
  assert.equal((await cacheNode.getAllDmMessages()).some((m) => m.peerAddress === antigo), false, "apagar conversa leva a oculta");
});

test("regressão v2: DM assinada de contato entra na conta 13-17 e na do responsável, sem marca", async () => {
  minorsOn();
  const responsavel = await newPeerRoute();
  linkedMinor(responsavel);
  contacts.addContact(responsavel, "Mãe");
  const raw = dmMsg.serializeDmPayload({ text: "chego às 18h" });
  await deliver(await sealAsPeer(myPub, raw, { from: responsavel, to: me }));
  assert.deepEqual(await thread(responsavel), [{ text: "chego às 18h", unverified: false }]);
  const filho = await newPeerRoute();
  guardianOf(filho);
  await deliver(await sealAsPeer(myPub, dmMsg.serializeDmPayload({ text: "cheguei" }), { from: filho, to: me }));
  assert.deepEqual(await thread(filho), [{ text: "cheguei", unverified: false }]);
});

test("adulto comum com a faixa 13-17 ligada mantém a janela: v1 entra marcada como não verificada", async () => {
  minorsOn();
  setTier({ tier: "18+" });
  const peer = await newPeerRoute();
  await deliver(await v1("oi de app antigo", peer));
  assert.deepEqual(await thread(peer), [{ text: "oi de app antigo", unverified: true }]);
});

test("faixa 13-17 desligada: nada muda, mesmo com registro 13-17 ou de responsável no aparelho", async () => {
  assert.equal(MINORS_ENABLED, false, "este PR não liga a faixa");
  const peer = await newPeerRoute();
  contacts.addContact(peer, "Contato");
  linkedMinor("vx_responsavel");
  localStorage.setItem(ISSUED_KEY, JSON.stringify([{ minorRouteId: "vx_filho", nonce: "n" }]));
  assert.equal(requiresSenderProof(), false);
  await deliver(await v1("como sempre", peer));
  assert.deepEqual(await thread(peer), [{ text: "como sempre", unverified: true }]);
});

test("requiresSenderProof: tabela de estados, com falha fechada", () => {
  const store = (items) => ({ getItem: (k) => items[k] ?? null });
  const tier = (rec) => JSON.stringify({ v: 2, ...rec });
  const on = (items) => requiresSenderProof({ storage: store(items), minorsEnabled: true });
  assert.equal(on({ [TIER_STORAGE_KEY]: tier({ tier: "18+" }) }), false, "adulto comum");
  assert.equal(on({ [TIER_STORAGE_KEY]: tier({ tier: "13-17" }) }), true, "13-17");
  assert.equal(on({}), true, "sem faixa");
  assert.equal(on({ [TIER_STORAGE_KEY]: "{lixo" }), true, "registro ilegível");
  assert.equal(on({ [TIER_STORAGE_KEY]: tier({ tier: "18+" }), [ISSUED_KEY]: JSON.stringify([{ minorRouteId: "vx_a" }]) }), true, "responsável");
  assert.equal(on({ [TIER_STORAGE_KEY]: tier({ tier: "18+" }), [WARDS_STORAGE_KEY]: "{lixo" }), true, "registro de vínculo ilegível");
  assert.equal(on({ [TIER_STORAGE_KEY]: tier({ tier: "18+" }), [ISSUED_KEY]: "[]" }), false, "lista vazia");
  assert.equal(requiresSenderProof({ storage: store({ [TIER_STORAGE_KEY]: tier({ tier: "13-17" }) }), minorsEnabled: false }), false, "desligada");
});

test("as chaves de vínculo lidas são as das telas do responsável; aviso de chegada só do que foi guardado", () => {
  assert.deepEqual([...GUARDIAN_RECORD_KEYS].sort(), [ISSUED_KEY, WARDS_STORAGE_KEY].sort());
  const minor = { storage: { getItem: () => null }, minorsEnabled: true };
  assert.equal(shouldAnnounceIncoming(false, minor), false, "descartada em conta protegida: sem aviso com o nome declarado");
  assert.equal(shouldAnnounceIncoming(true, minor), true);
  assert.equal(shouldAnnounceIncoming(false, { ...minor, minorsEnabled: false }), true, "desligada: como hoje");
});
