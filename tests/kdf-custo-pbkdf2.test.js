/**
 * PM-111: custo do PBKDF2 ao cifrar (>= 600000, OWASP 2023) sem quebrar arquivos e carteiras antigos,
 * que seguem abrindo com o `iter` que guardaram (ou 100000 quando o envelope nao tem `iter` valido).
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { KIND_PLAIN, wrapBackup, unwrapBackup } from "../client/js/identity/account-backup-wrap.js";
import * as wallet from "../client/js/wallet.js";

const b64u = (u8) => Buffer.from(u8).toString("base64url");

/** Cifra como as versoes antigas: PBKDF2-SHA256 com `iterations` e AES-GCM. */
async function legacyEncrypt(text, pass, iterations) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const mat = await crypto.subtle.importKey("raw", new TextEncoder().encode(pass), "PBKDF2", false, ["deriveKey"]);
  const key = await crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations, hash: "SHA-256" }, mat, { name: "AES-GCM", length: 256 }, false, ["encrypt"]);
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(text));
  return { salt: b64u(salt), iv: b64u(iv), ct: b64u(new Uint8Array(ct)) };
}

const PLAIN = { kind: KIND_PLAIN, routeId: "vx_kdf", privateJwk: { d: "segredo" } };

test("backup: novo arquivo declara 600000 iteracoes e abre", async () => {
  const wrapped = await wrapBackup(PLAIN, "senha");
  assert.ok(wrapped.iter >= 600000);
  assert.deepEqual(await unwrapBackup(wrapped, "senha"), PLAIN);
});

test("backup: arquivo antigo com 210000 iteracoes continua abrindo", async () => {
  const parts = await legacyEncrypt(JSON.stringify(PLAIN), "senha", 210000);
  const env = { kind: "vox-account-backup-wrapped", iter: 210000, ...parts };
  assert.deepEqual(await unwrapBackup(env, "senha"), PLAIN);
});

test("carteira: nova cifra declara 600000 iteracoes e abre", async () => {
  localStorage.clear();
  wallet.__resetSessionForTests();
  const { jwk } = await wallet.generateNewWallet();
  const env = await wallet.encryptStoredWallet("senha");
  assert.ok(env.iter >= 600000);
  wallet.lockWallet();
  assert.equal((await wallet.unlockWallet("senha")).n, jwk.n);
});

for (const [nome, iter] of [["iter 100000", 100000], ["sem iter", undefined], ["iter fora da faixa", 5]]) {
  test(`carteira: envelope antigo (${nome}) abre com 100000`, async () => {
    localStorage.clear();
    wallet.__resetSessionForTests();
    const jwk = { kty: "RSA", n: "abc", e: "AQAB", d: "x" };
    const parts = await legacyEncrypt(JSON.stringify(jwk), "senha", 100000);
    const env = { kind: wallet.WALLET_KIND_ENCRYPTED, kdf: "PBKDF2", ...parts, savedAt: 1 };
    if (iter !== undefined) env.iter = iter;
    localStorage.setItem("vox-wallet-jwk", JSON.stringify(env));
    assert.equal((await wallet.unlockWallet("senha")).n, "abc");
  });
}