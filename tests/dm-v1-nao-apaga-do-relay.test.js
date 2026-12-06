/**
 * @file Envelope que o aparelho não processou não sai do relay. Na troca de versão, quem ainda envia v1 manda parte de
 * guardião, cópia do cofre da malha e aviso de contato: os três têm assinatura própria no conteúdo e são aplicados; o
 * que exige prova de remetente e não a tem fica retido na caixa, com limite e aviso, em vez de sumir em silêncio.
 */
import "./setup.js";
import test, { before, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import * as cacheNode from "../client/js/cache-node.js";
import * as contacts from "../client/js/contacts.js";
import * as contactNotify from "../client/js/contact-notify.js";
import * as cryptoDm from "../client/js/crypto-dm.js";
import * as dmMsg from "../client/js/dm-messenger.js";
import * as guardians from "../client/js/identity/guardians.js";
import * as localAccount from "../client/js/identity/local-account.js";
import * as mesh from "../client/js/vault/mesh-vault.js";
import { DM_HELD_ENVELOPE_STORAGE_KEY, MAX_HELD_ENVELOPES, HELD_ENVELOPE_MS } from "../client/js/dm-envelope-ledger.js";
import { pollInboxMessages } from "../client/js/app/screens-dm-inbox.js";
import { person } from "./signer.js";
import { canonicalString, withSigv } from "../client/js/sig-format.js";
import { newPeerRoute } from "./helpers/dm-auth.js";
import { legacyV1 } from "./helpers/dm-forge.js";

let me = "";
let myPub = null;
const realFetch = globalThis.fetch;

before(async () => {
  localStorage.clear();
  await localAccount.wipeLocalAccount();
  me = (await localAccount.ensureLocalAccount()).routeId;
  myPub = (await cryptoDm.ensureDmKeys()).publicJwk;
});

beforeEach(() => {
  [guardians.HELD_STORAGE, mesh.HELD_STORAGE, mesh.MINE_STORAGE, mesh.NOTICES_STORAGE, DM_HELD_ENVELOPE_STORAGE_KEY].forEach((k) => localStorage.removeItem(k));
});

afterEach(() => {
  globalThis.fetch = realFetch;
  contacts.__resetContactsForTests();
});

/** Relay em memória: serve a caixa de `me`, apaga de verdade no DELETE e anota os ids apagados. */
function mockRelay(envelopes) {
  const box = [...envelopes];
  const deleted = [];
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    if (init.method === "DELETE") {
      const id = decodeURIComponent(u.split("/").pop().split("?")[0]);
      deleted.push(id);
      const at = box.findIndex((e) => e.id === id);
      if (at >= 0) box.splice(at, 1);
      return { ok: true };
    }
    if (u.includes(`/inbox/${encodeURIComponent(me)}`)) return { ok: true, json: async () => ({ envelopes: [...box] }) };
    return { ok: false, status: 404, text: async () => "" };
  };
  return { box, deleted };
}

const v1 = (text, from) => legacyV1(myPub, text, { from, to: me });
/** Roda o poll anotando os avisos mostrados à pessoa. */
async function poll(now = Date.now()) {
  const avisos = [];
  const count = await pollInboxMessages(me, { notify: (t) => avisos.push(t), now: () => now });
  return { count, avisos };
}

async function shareWire(author) {
  const split = guardians.buildShareBodies({ secret: crypto.getRandomValues(new Uint8Array(16)), kind: "semente", guardians: [me, "vx_g2", "vx_g3"], m: 2 });
  return guardians.serializeGuardianDm(await author.sign(split.bodies.find((b) => b.to === me).body));
}

const contactAddedWire = async (author) => contactNotify.serializeContactAddedDm(await author.sign(contactNotify.buildContactAddedPayload({ to: me, displayName: "Dona", now: Date.now() })));

test("X1: parte de guardião em envelope v1 é guardada (a assinatura do conteúdo prova a dona) e só então sai do relay", async () => {
  const dona = await person();
  contacts.addContact(dona.routeId, "Dona");
  const env = await v1(await shareWire(dona), dona.routeId);
  const relay = mockRelay([env]);
  await poll();
  assert.deepEqual(guardians.listHeld().map((h) => h.owner), [dona.routeId], "o pedaço foi guardado");
  assert.deepEqual(relay.deleted, [env.id]);
  assert.deepEqual(await cacheNode.getDmMessages(dona.routeId), [], "não vira texto no fio");
});

test("X1: aviso de contato e cópia do cofre da malha em v1 são aplicados e saem do relay", async () => {
  const dona = await person();
  const aviso = await v1(await contactAddedWire(dona), dona.routeId);
  const relay = mockRelay([aviso]);
  await poll();
  assert.equal(contactNotify.hasAddedYou(dona.routeId), true, "o aviso de contato foi registrado");
  contacts.addContact(dona.routeId, "Dona");
  const guarda = mesh.serializeMeshDm(await dona.sign(mesh.buildGuardBody({ to: me, address: "a".repeat(64), record: { v: 2 }, updatedAt: Date.now() })));
  const copia = await v1(guarda, dona.routeId);
  relay.box.push(copia);
  await poll();
  assert.deepEqual(Object.keys(mesh.loadHeld()), [dona.routeId], "a cópia do cofre foi guardada");
  assert.deepEqual(relay.deleted, [aviso.id, copia.id]);
});

test("X1: v1 com parte de guardião sem assinatura válida não tem efeito e não é apagado em silêncio: fica retido, com um aviso só", async () => {
  const dona = await person();
  contacts.addContact(dona.routeId, "Dona");
  const forjada = JSON.stringify({ type: "guardian_share", author: dona.routeId, to: me });
  const env = await v1(forjada, dona.routeId);
  const relay = mockRelay([env]);
  const primeira = await poll();
  assert.equal(primeira.count, 0, "retido não conta como mensagem nova");
  assert.equal(guardians.listHeld().length, 0);
  assert.deepEqual(relay.deleted, [], "continua na caixa do relay");
  assert.equal(primeira.avisos.length, 1);
  assert.match(primeira.avisos[0], /versão antiga/);
  const segunda = await poll();
  assert.deepEqual(relay.deleted, []);
  assert.deepEqual(segunda.avisos, [], "o mesmo envelope não avisa de novo");
  const vencida = await poll(Date.now() + HELD_ENVELOPE_MS + 1);
  assert.deepEqual(relay.deleted, [env.id], "passado o prazo de retenção, sai da caixa");
  assert.deepEqual(vencida.avisos, []);
});

test("X1: retenção tem teto: além do limite, o excedente é apagado e a caixa não entope", async () => {
  const dona = await newPeerRoute();
  const lote = [];
  for (let i = 0; i < MAX_HELD_ENVELOPES + 2; i++) lote.push(await v1(JSON.stringify({ type: "mesh_guard", n: i }), dona));
  const relay = mockRelay(lote);
  const { avisos } = await poll();
  assert.equal(relay.box.length, MAX_HELD_ENVELOPES);
  assert.deepEqual(relay.deleted, lote.slice(MAX_HELD_ENVELOPES).map((e) => e.id));
  assert.equal(avisos.length, 1, "um aviso por consulta, não um por envelope");
});

test("X1 duplicata: o mesmo envelope v1 de guardião servido duas vezes é aplicado uma vez só e sai do relay nas duas", async () => {
  const dona = await person();
  contacts.addContact(dona.routeId, "Dona");
  const env = await v1(await shareWire(dona), dona.routeId);
  const relay = mockRelay([env, { ...env }]);
  await poll();
  assert.equal(guardians.listHeld().length, 1);
  assert.deepEqual(relay.deleted, [env.id, env.id]);
  const antes = localStorage.getItem(guardians.HELD_STORAGE);
  relay.box.push({ ...env });
  await poll();
  assert.equal(localStorage.getItem(guardians.HELD_STORAGE), antes, "o reenvio não mexe no que já estava guardado");
  assert.equal(relay.box.length, 0);
});

test("X1: reação e leitura em v1 seguem sem efeito; texto v1 entra como não verificada; envelope que não abre fica na caixa", async () => {
  const peer = await newPeerRoute();
  const texto = await v1("oi (v1)", peer);
  const reacao = await v1(dmMsg.serializeDmReaction({ targetId: "qualquer", emoji: "🔥" }), peer);
  const leitura = await v1(dmMsg.serializeDmReadReceipt({ upToTs: Date.now() }), peer);
  const cortado = { ...texto, id: "dm_v1_cortado", ct: texto.ct.slice(0, 8) };
  const relay = mockRelay([texto, reacao, leitura, cortado]);
  const { avisos } = await poll();
  const fio = await cacheNode.getDmMessages(peer);
  assert.deepEqual(fio.map((m) => [m.text, m.unverified]), [["oi (v1)", true]]);
  assert.deepEqual(relay.deleted, [texto.id, reacao.id, leitura.id], "reação e leitura sem prova são descartadas; o que não abriu fica");
  assert.deepEqual(avisos, []);
});

/** Pessoa que assina o conteúdo (como `signPayload`) e o envelope v2 com a mesma chave. */
async function personV2() {
  const keys = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const pubKey = await crypto.subtle.exportKey("jwk", keys.publicKey);
  const routeId = await localAccount.computeRouteId(pubKey);
  const signBytes = (bytes) => crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, keys.privateKey, bytes);
  const sign = async (payload) => {
    const body = withSigv({ ...payload, author: routeId });
    return { ...body, pubKey, sig: Buffer.from(await signBytes(new TextEncoder().encode(canonicalString(body)))).toString("base64url") };
  };
  return { routeId, sign, signer: { pubKey, sign: signBytes } };
}

test("X1 v2: parte de guardião e mensagem em v2 seguem processadas e apagadas; nada fica retido", async () => {
  const dona = await personV2();
  contacts.addContact(dona.routeId, "Dona");
  const meta = { from: dona.routeId, to: me, signer: dona.signer };
  const msg = await cryptoDm.seal(myPub, "oi (v2)", meta);
  const parte = await cryptoDm.seal(myPub, await shareWire(dona), meta);
  const relay = mockRelay([msg, parte]);
  const { count, avisos } = await poll();
  assert.equal(count, 2);
  assert.deepEqual((await cacheNode.getDmMessages(dona.routeId)).map((m) => [m.text, m.unverified]), [["oi (v2)", undefined]]);
  assert.deepEqual(guardians.listHeld().map((h) => h.owner), [dona.routeId]);
  assert.deepEqual(relay.deleted, [msg.id, parte.id]);
  assert.deepEqual(avisos, []);
  assert.equal(localStorage.getItem(DM_HELD_ENVELOPE_STORAGE_KEY), null);
});
