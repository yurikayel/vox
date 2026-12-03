/**
 * @file Envelope DM v2: adulteração do cabeçalho de um envelope anônimo (coberto só pelo AAD), assinatura presa à
 * chave efêmera e ao `kem`, e a janela de 30 dias dos envelopes v1.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import * as cryptoDm from "../client/js/crypto-dm.js";
import * as v2 from "../client/js/dm-envelope-v2.js";
import { newSigner } from "./helpers/dm-auth.js";

const keys = async () => { const k = await cryptoDm.generateDmKeypair(); return { publicJwk: k.publicJwk, privateJwk: k.privateJwk }; };

test("envelope anônimo: trocar to, ts ou id quebra o AES-GCM (o AAD cobre o cabeçalho)", async () => {
  const bob = await keys();
  const env = await cryptoDm.seal(bob.publicJwk, "oi", { to: "vx_b" });
  const ok = await cryptoDm.openVerified(env, { privateJwk: bob.privateJwk, expectedTo: "vx_b" });
  assert.deepEqual(ok, { text: "oi", from: "", level: "anonymous" });
  for (const campo of [{ ts: env.ts + 1 }, { id: "dm_outro" }]) {
    await assert.rejects(() => cryptoDm.openVerified({ ...env, ...campo }, { privateJwk: bob.privateJwk, expectedTo: "vx_b" }), undefined, JSON.stringify(campo));
  }
  await assert.rejects(() => cryptoDm.openVerified({ ...env, to: "vx_c" }, { privateJwk: bob.privateJwk, expectedTo: "vx_c" }), undefined, "to");
});

test("a assinatura prende a chave efêmera e o kem", async () => {
  const { routeId, signer } = await newSigner();
  const h = { v: 2, kem: v2.DM_KEM, sigAlg: v2.DM_SIG_ECDSA, id: "dm_1", ts: 5, to: "vx_b" };
  const eph = (await cryptoDm.generateDmKeypair()).publicJwk;
  const outra = (await cryptoDm.generateDmKeypair()).publicJwk;
  const parte = { from: routeId, text: "t", ephPub: { x: eph.x, y: eph.y } };
  const body = { ...parte, pubKey: signer.pubKey, sig: await v2.signEnvelope(signer, h, parte) };
  assert.equal(await v2.verifyEnvelope(h, body), true);
  assert.equal(await v2.verifyEnvelope(h, { ...body, ephPub: { x: outra.x, y: outra.y } }), false, "ephPub trocada");
  assert.equal(await v2.verifyEnvelope({ ...h, kem: "outro" }, body), false, "kem trocado");
  assert.equal(await v2.verifyEnvelope(h, { ...body, pubKey: null }), false);
  assert.equal(await v2.verifyEnvelope(h, { ...body, sig: "" }), false);
});

test("janela dos v1: 30 dias contados da data de referência do release; falha perto do limite", () => {
  assert.equal(v2.DM_V1_WINDOW_MS, 30 * 24 * 3600 * 1000);
  assert.equal(v2.DM_UNVERIFIED_ACCEPT_UNTIL_MS, v2.DM_V2_RELEASE_MS + v2.DM_V1_WINDOW_MS);
  const fim = v2.DM_UNVERIFIED_ACCEPT_UNTIL_MS;
  assert.equal(v2.unverifiedAllowed(v2.DM_V2_RELEASE_MS), true);
  assert.equal(v2.unverifiedAllowed(fim - 1), true, "1 ms antes do limite ainda aceita");
  assert.equal(v2.unverifiedAllowed(fim), false, "no limite já recusa");
  assert.equal(v2.unverifiedAllowed(fim + 1), false);
});
