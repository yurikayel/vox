/**
 * @file Assinante de DM da conta ativa: entrega ao `crypto-dm.seal` a chave pública e uma função que assina bytes com a
 * mesma chave ECDSA P-256 que assina posts. Fica em `identity/` porque abre a chave privada da conta; `crypto-dm.js`
 * não importa a conta (ciclo), então recebe o assinante por parâmetro.
 * @module identity/dm-signer
 */

import { ensureLocalAccount } from "./local-account.js";
import { signingKey } from "./key-lock.js";

/**
 * Assinante da conta ativa para o envelope DM v2.
 * @returns {Promise<{pubKey: JsonWebKey, sign: (bytes: Uint8Array) => Promise<ArrayBuffer>}>} Chave pública e assinatura.
 */
export async function getDmSigner() {
  const acc = await ensureLocalAccount();
  return {
    pubKey: acc.publicJwk,
    sign: async (bytes) => crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, await signingKey(acc.privateJwk), bytes),
  };
}
