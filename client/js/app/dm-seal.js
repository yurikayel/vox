/**
 * @file Cifra e assina DM de pessoa para pessoa: junta `crypto-dm.seal` com o assinante da conta ativa, para que todo
 * envio com remetente saia como envelope v2 assinado. Caixas temporárias e backup para si (sem `from`) saem anônimos.
 * @module app/dm-seal
 * @see client/js/crypto-dm.js
 */

import * as cryptoDm from "../crypto-dm.js";
import { getDmSigner } from "../identity/index.js";

/**
 * Cifra `text` para a chave de DM do destinatário, assinando como `meta.from` quando ele existe.
 * @param {JsonWebKey|string} pub Chave pública de DM do destinatário.
 * @param {string} text Conteúdo.
 * @param {{from?: string, to?: string}} [meta={}] Rotas de origem e destino.
 * @returns {Promise<object>} Envelope v2 (ver {@link cryptoDm.seal}).
 */
export async function sealDm(pub, text, meta = {}) {
  return cryptoDm.seal(pub, text, { ...meta, signer: meta.from ? await getDmSigner() : null });
}
