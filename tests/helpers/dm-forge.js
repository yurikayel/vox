/**
 * @file Atacante de teste: monta um envelope DM v2 à mão, sem as recusas do `crypto-dm.seal`, para provar que o
 * receptor rejeita remetente forjado. Também monta envelope v1 antigo (o app não emite mais v1).
 * @module tests/helpers/dm-forge
 */
import * as v2 from "../../client/js/dm-envelope-v2.js";

const b64 = (buf) => Buffer.from(buf).toString("base64url");
const ECDH = { name: "ECDH", namedCurve: "P-256" };

async function aesFor(toPub) {
  const { publicJwk: { kty, crv, x, y } } = { publicJwk: toPub };
  const recipient = await crypto.subtle.importKey("jwk", { kty, crv, x, y, ext: true }, ECDH, false, []);
  const eph = await crypto.subtle.generateKey(ECDH, true, ["deriveKey"]);
  const key = await crypto.subtle.deriveKey({ name: "ECDH", public: recipient }, eph.privateKey, { name: "AES-GCM", length: 256 }, false, ["encrypt"]);
  return { key, ephPub: await crypto.subtle.exportKey("jwk", eph.publicKey) };
}

/**
 * Envelope v2 em que `meta.from` é declarado e a assinatura é de `meta.signer` (que pode não ser dono de `from`).
 * @param {JsonWebKey} toPub Chave de DM da vítima.
 * @param {string} text Conteúdo.
 * @param {{from: string, to: string, signer: {pubKey: object, sign: Function}, sigAlg?: string, id?: string, ts?: number}} meta Campos forjados.
 * @returns {Promise<object>} Envelope v2.
 */
export async function forgeSigned(toPub, text, meta) {
  const { key, ephPub } = await aesFor(toPub);
  const head = { v: 2, kem: v2.DM_KEM, sigAlg: meta.sigAlg || v2.DM_SIG_ECDSA, id: meta.id || `dm_forja_${Math.random().toString(36).slice(2)}`, ts: meta.ts || Date.now(), to: meta.to };
  const sig = await v2.signEnvelope(meta.signer, head, { from: meta.from, text, ephPub });
  const inner = v2.packInner({ text, from: meta.from, pubKey: meta.signer.pubKey, sig });
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: v2.aadV2(head) }, key, new TextEncoder().encode(inner));
  return { ...head, from: "", ephPub, iv: b64(iv), ct: b64(ct) };
}

/**
 * Reencapsula o texto interno de um envelope v2 legítimo para outra pessoa, copiando assinatura e identidade
 * (replay: quem recebeu a mensagem reenvia a outro destinatário em nome do remetente).
 * @param {JsonWebKey} toPub Chave de DM do novo destinatário.
 * @param {{text: string, from: string, pubKey: object, sig: string}} inner Conteúdo lido do envelope original.
 * @param {{to: string, id: string, ts: number}} head Cabeçalho do envelope original.
 * @param {string} newTo Rota do novo destinatário.
 * @returns {Promise<object>} Envelope v2 com a assinatura copiada.
 */
export async function replayTo(toPub, inner, head, newTo) {
  const { key, ephPub } = await aesFor(toPub);
  const h = { v: 2, kem: v2.DM_KEM, sigAlg: v2.DM_SIG_ECDSA, id: head.id, ts: head.ts, to: newTo };
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: v2.aadV2(h) }, key, new TextEncoder().encode(v2.packInner(inner)));
  return { ...h, from: "", ephPub, iv: b64(iv), ct: b64(ct) };
}

/**
 * Envelope v1 antigo (`from` em claro, sem assinatura), como o app emitia antes da v2.
 * @param {JsonWebKey} toPub Chave de DM do destinatário.
 * @param {string} text Conteúdo.
 * @param {{from: string, to: string}} meta Rotas declaradas.
 * @returns {Promise<object>} Envelope v1.
 */
export async function legacyV1(toPub, text, { from, to }) {
  const { key, ephPub } = await aesFor(toPub);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const aad = new TextEncoder().encode(`v1|${from}|${to}`);
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: aad }, key, new TextEncoder().encode(text));
  return { v: 1, id: `dm_v1_${Math.random().toString(36).slice(2)}`, from, to, ts: Date.now(), ephPub, iv: b64(iv), ct: b64(ct) };
}

/**
 * Texto interno (JSON `{m, f, k, s}`) de um envelope v2, aberto com a chave privada do destinatário (só para montar casos).
 * @param {object} env Envelope v2.
 * @param {JsonWebKey} privateJwk Chave privada de DM do destinatário.
 * @returns {Promise<{m: string, f: string, k: object, s: string}>} Conteúdo interno.
 */
export async function readInner(env, privateJwk) {
  const priv = await crypto.subtle.importKey("jwk", privateJwk, ECDH, false, ["deriveKey"]);
  const eph = await crypto.subtle.importKey("jwk", env.ephPub, ECDH, false, []);
  const key = await crypto.subtle.deriveKey({ name: "ECDH", public: eph }, priv, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: Buffer.from(env.iv, "base64url"), additionalData: v2.aadV2(env) }, key, Buffer.from(env.ct, "base64url"));
  return JSON.parse(new TextDecoder().decode(pt));
}
