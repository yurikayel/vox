/**
 * @file Ajuda dos testes de DM: entrega um envelope ao `ingestDecryptedEnvelope` como se o remetente `env.from`
 * já tivesse sido provado por `crypto-dm.openVerified`. A prova em si é testada em `dm-v2-assinada.test.js`.
 * @module tests/helpers/dm-auth
 */
import { ingestDecryptedEnvelope } from "../../client/js/app/dm-wire.js";

/**
 * Ingere como remetente provado (`level: "verified"`, `from` do envelope).
 * @param {{from: string}} env Envelope de teste.
 * @param {string} raw Texto decifrado.
 * @returns {Promise<boolean|string>} Resultado de `ingestDecryptedEnvelope`.
 */
export function ingestVerified(env, raw) {
  return ingestDecryptedEnvelope(env, raw, { level: "verified", from: env.from });
}

/**
 * Pessoa de teste com chave ECDSA própria e o assinante que o `crypto-dm.seal` espera.
 * @returns {Promise<{routeId: string, signer: {pubKey: JsonWebKey, sign: Function}}>} Rota (derivada da chave) e assinante.
 */
export async function newSigner() {
  const { computeRouteId } = await import("../../client/js/signed-verify.js");
  const keys = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const pubKey = await crypto.subtle.exportKey("jwk", keys.publicKey);
  const sign = (bytes) => crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, keys.privateKey, bytes);
  return { routeId: await computeRouteId(pubKey), signer: { pubKey, sign } };
}

/**
 * Assinante da conta local ativa (o mesmo que o app usa no envio).
 * @returns {Promise<{pubKey: JsonWebKey, sign: Function}>} Assinante.
 */
export async function accountSigner() {
  return (await import("../../client/js/identity/dm-signer.js")).getDmSigner();
}

const peerSigners = new Map();

/**
 * Rota de uma pessoa de teste que sabe assinar: guarda o assinante para {@link sealAsPeer}.
 * @returns {Promise<string>} Rota derivada da chave.
 */
export async function newPeerRoute() {
  const { routeId, signer } = await newSigner();
  peerSigners.set(routeId, signer);
  return routeId;
}

/**
 * Cifra como `meta.from`, assinando com o assinante registrado em {@link newPeerRoute}.
 * @param {JsonWebKey} pub Chave de DM do destinatário.
 * @param {string} text Conteúdo.
 * @param {{from: string, to: string}} meta Rotas.
 * @returns {Promise<object>} Envelope v2 assinado.
 */
export async function sealAsPeer(pub, text, meta) {
  const { seal } = await import("../../client/js/crypto-dm.js");
  return seal(pub, text, { ...meta, signer: peerSigners.get(meta.from) || null });
}
