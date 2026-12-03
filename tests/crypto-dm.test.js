import test from "node:test";
import assert from "node:assert/strict";
import "./setup.js";
import { newSigner } from "./helpers/dm-auth.js";
import { legacyV1 } from "./helpers/dm-forge.js";
import * as cryptoDm from "../client/js/crypto-dm.js";

test("crypto-dm - gera e persiste par ECDH P-256 local", async () => {
  localStorage.clear();
  const keys1 = await cryptoDm.ensureDmKeys();
  assert.equal(keys1.publicJwk.kty, "EC");
  assert.equal(keys1.publicJwk.crv, "P-256");
  const stored = JSON.parse(localStorage.getItem("vox-dm-keypair"));
  assert.equal(stored.privateJwk.d, undefined, "PM-93: a chave privada não fica em claro no armazenamento");
  const opened = await cryptoDm.getDmKeypair();
  assert.ok(opened.privateJwk.d);

  const pub2 = await cryptoDm.getPublicJwk();
  assert.equal(pub2.x, keys1.publicJwk.x);
});

test("crypto-dm - roundtrip seal e open entre Alice e Bob (v2 assinado)", async () => {
  localStorage.clear();
  const aliceKeys = await cryptoDm.ensureDmKeys();
  localStorage.clear();
  const bobKeys = await cryptoDm.ensureDmKeys();
  const alice = await newSigner();

  const secretText = "Olá Bob! Conversa efêmera fora do permaweb 🔒";
  const envelope = await cryptoDm.seal(bobKeys.publicJwk, secretText, { from: alice.routeId, to: "bob_addr", signer: alice.signer });

  assert.equal(envelope.v, 2);
  assert.equal(envelope.kem, "ecdh-p256+aes256gcm");
  assert.equal(envelope.sigAlg, "ecdsa-p256-sha256");
  assert.equal(envelope.from, "", "o remetente não vai em claro no relay");
  assert.ok(!JSON.stringify(envelope).includes(alice.routeId));
  assert.ok(!envelope.ct.includes("Olá Bob"));
  const opened = await cryptoDm.openVerified(envelope, { privateJwk: bobKeys.privateJwk, expectedTo: "bob_addr" });
  assert.deepEqual(opened, { text: secretText, from: alice.routeId, level: "verified" });
  await assert.rejects(() => cryptoDm.openVerified(envelope, { privateJwk: aliceKeys.privateJwk, expectedTo: "bob_addr" }));
});

test("crypto-dm - rejeita adulteração de ciphertext ou cabeçalho (AAD)", async () => {
  localStorage.clear();
  const bobKeys = await cryptoDm.ensureDmKeys();
  const alice = await newSigner();
  const env = await cryptoDm.seal(bobKeys.publicJwk, "Mensagem íntegra", { from: alice.routeId, to: "bob", signer: alice.signer });
  const badCt = env.ct.slice(0, -2) + (env.ct.endsWith("AA") ? "BB" : "AA");
  for (const tampered of [{ ...env, ct: badCt }, { ...env, to: "outro" }, { ...env, id: "dm_outro" }, { ...env, ts: env.ts + 1 }, { ...env, sigAlg: "none" }, { ...env, kem: "x" }, { ...env, v: 3 }]) {
    await assert.rejects(() => cryptoDm.openVerified(tampered, { privateJwk: bobKeys.privateJwk, expectedTo: tampered.to }));
  }
});

test("crypto-dm - seal com remetente exige assinante que o prove; sem remetente sai anônimo", async () => {
  localStorage.clear();
  const bob = await cryptoDm.ensureDmKeys();
  const alice = await newSigner();
  const mallory = await newSigner();
  await assert.rejects(() => cryptoDm.seal(bob.publicJwk, "x", { from: alice.routeId, to: "b" }));
  await assert.rejects(() => cryptoDm.seal(bob.publicJwk, "x", { from: alice.routeId, to: "b", signer: mallory.signer }));
  const anon = await cryptoDm.seal(bob.publicJwk, "anônimo", { to: "b" });
  assert.equal(anon.sigAlg, "none");
  assert.deepEqual(await cryptoDm.openVerified(anon, { privateJwk: bob.privateJwk, expectedTo: "b" }), { text: "anônimo", from: "", level: "anonymous" });
});

const sha256Hex = async (hex) => {
  const bytes = Uint8Array.from(hex.match(/../g), (h) => parseInt(h, 16));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
};

test("PM-94 - só quem abre a mensagem tira a chave de apagar do relay", async () => {
  localStorage.clear();
  const bob = await cryptoDm.ensureDmKeys();
  const env = await cryptoDm.seal(bob.publicJwk, "apaga depois de ler", { to: "b" });
  assert.match(env.del.hash, /^[0-9a-f]{64}$/);
  const token = await cryptoDm.openDeleteToken(env);
  assert.equal(await sha256Hex(token), env.del.hash, "o relay confere a chave pelo hash");
  assert.equal(JSON.stringify(env).includes(token), false, "a chave não vai em claro no envelope");

  await assert.rejects(() => cryptoDm.openDeleteToken({ ...env, id: "dm_outro" }, bob.privateJwk), "presa ao id da mensagem");
  localStorage.clear();
  await cryptoDm.ensureDmKeys();
  await assert.rejects(() => cryptoDm.openDeleteToken(env), "outra pessoa não abre");
  assert.equal(await cryptoDm.openDeleteToken({ ...env, del: undefined }), null, "envelope antigo não tem chave");
});

test("crypto-dm - cabeçalho desconhecido ou campo faltando é recusado como envelope inválido, antes de qualquer decifragem", async () => {
  const bobK = await cryptoDm.ensureDmKeys();
  const alice = await newSigner();
  const env = await cryptoDm.seal(bobK.publicJwk, "oi", { from: alice.routeId, to: "bob", signer: alice.signer });
  const casos = [{ v: 3 }, { v: undefined }, { kem: "x" }, { kem: undefined }, { sigAlg: "x" }, { sigAlg: undefined }, { ephPub: undefined }, { iv: undefined }, { ct: undefined }];
  for (const c of casos) await assert.rejects(() => cryptoDm.openVerified({ ...env, ...c }, { privateJwk: bobK.privateJwk, expectedTo: "bob" }), /Envelope DM inválido/, JSON.stringify(c));
  for (const c of [null, undefined, {}]) await assert.rejects(() => cryptoDm.openVerified(c, { privateJwk: bobK.privateJwk, expectedTo: "bob" }), /destinatário/);
  const v1 = await legacyV1(bobK.publicJwk, "x", { from: alice.routeId, to: "bob" });
  for (const c of [{ ephPub: undefined }, { iv: undefined }, { ct: undefined }]) await assert.rejects(() => cryptoDm.open({ ...v1, ...c }, bobK.privateJwk), /Envelope DM inválido/);
});
