/**
 * Sem chave do aparelho (IndexedDB indisponível) nenhum segredo pode ser gravado em claro nem parecer gravado.
 */
import test from "node:test";
import assert from "node:assert/strict";
import "./setup.js";
import * as keystore from "../client/js/identity/keystore.js";
import * as localAccount from "../client/js/identity/local-account.js";
import * as cryptoDm from "../client/js/crypto-dm.js";

async function withoutKeystore(fn) {
  const saved = globalThis.indexedDB;
  globalThis.indexedDB = undefined;
  keystore.__resetKeystoreForTests();
  try {
    return await fn();
  } finally {
    globalThis.indexedDB = saved;
    keystore.__resetKeystoreForTests();
  }
}
const reset = () => { localStorage.clear(); localAccount.wipeLocalAccount(); };
const unavailable = keystore.KeystoreUnavailableError;
const JWK = { kty: "EC", crv: "P-256", x: "x", y: "y", d: "SEGREDO" };

test("crypto-dm: sem chave não grava o par de DM", async () => {
  reset();
  await withoutKeystore(async () => {
    await assert.rejects(() => cryptoDm.ensureDmKeys(), unavailable);
    await assert.rejects(() => cryptoDm.setDmKeypair({ publicJwk: JWK, privateJwk: JWK }), unavailable);
  });
  assert.equal(localStorage.getItem("vox-dm-keypair"), null);
});

test("dropDmKeypairOf: remove só o par com a mesma chave pública", () => {
  reset();
  const pair = { publicJwk: { ...JWK, x: "um" }, privateJwk: JWK };
  localStorage.setItem("vox-dm-keypair", JSON.stringify(pair));
  cryptoDm.dropDmKeypairOf({ ...JWK, x: "outro" });
  assert.ok(localStorage.getItem("vox-dm-keypair"), "par de outra conta fica");
  cryptoDm.dropDmKeypairOf(pair.publicJwk);
  assert.equal(localStorage.getItem("vox-dm-keypair"), null);
});
