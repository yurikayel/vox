/**
 * @file Envelope de DM v2: cabeçalho versionado e assinatura do remetente dentro do texto cifrado.
 *
 * Na v1 o `from` vinha em claro e ninguém o provava: quem tivesse a chave de DM da vítima forjava mensagem, reação,
 * recibo e aviso de contato em nome de um contato. Na v2 o remetente assina (ECDSA P-256 / SHA-256, a mesma chave
 * que assina posts) o cabeçalho, o conteúdo e a chave efêmera, e a assinatura, a chave pública e o `from` viajam
 * dentro do texto cifrado: o relay não vê quem escreve. O receptor só confia no `from` depois de verificar.
 * Lógica pura (sem armazenamento); a cifra AES-GCM fica em `crypto-dm.js`.
 *
 * Agilidade de algoritmo: `kem` e `sigAlg` vão no cabeçalho e entram na assinatura e no AAD. Um esquema híbrido
 * pós-quântico entra como novo valor de `kem`/`sigAlg` sem mudar o formato; valor desconhecido é recusado.
 * @module dm-envelope-v2
 * @see client/js/crypto-dm.js
 */

import { bytesToB64Url, b64UrlToBytes, computeRouteId } from "./signed-verify.js";

/** Versão do formato do envelope assinado. @type {number} */
export const DM_V2 = 2;
/** Esquema de encapsulamento: ECDH P-256 efêmero + AES-GCM-256. @type {string} */
export const DM_KEM = "ecdh-p256+aes256gcm";
/** Assinatura do remetente: ECDSA P-256 com SHA-256. @type {string} */
export const DM_SIG_ECDSA = "ecdsa-p256-sha256";
/** Sem assinatura: só para remetente anônimo (v2 com `from` declarado exige assinatura). @type {string} */
export const DM_SIG_NONE = "none";

/**
 * Data de referência do release que traz a v2, em ms desde a época. A janela dos envelopes v1 conta a partir daqui:
 * quem cortar o release atualiza esta constante no PR de corte, senão a janela encolhe se o release atrasar.
 * @type {number}
 */
export const DM_V2_RELEASE_MS = Date.UTC(2026, 11, 3);
/** Duração da janela em que envelopes v1 antigos (sem prova de remetente) ainda são abertos: 30 dias. @type {number} */
export const DM_V1_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
/** Fim da janela dos envelopes v1: `DM_V2_RELEASE_MS` + `DM_V1_WINDOW_MS`. Depois disso são descartados. @type {number} */
export const DM_UNVERIFIED_ACCEPT_UNTIL_MS = DM_V2_RELEASE_MS + DM_V1_WINDOW_MS;

const ECDSA = { name: "ECDSA", namedCurve: "P-256" };
const ECDSA_SIG = { name: "ECDSA", hash: "SHA-256" };
const enc = new TextEncoder();

/**
 * Janela de aceitação de envelopes v1 antigos, sem prova de remetente.
 * @param {number} [now=Date.now()] Instante em ms.
 * @returns {boolean} `true` enquanto ainda se aceita.
 */
export function unverifiedAllowed(now = Date.now()) {
  return now < DM_UNVERIFIED_ACCEPT_UNTIL_MS;
}

/**
 * Dados autenticados do AES-GCM: o cabeçalho inteiro, para ninguém trocá-lo.
 * @param {{v: number, kem: string, sigAlg: string, id: string, ts: number, to: string}} h Cabeçalho.
 * @returns {Uint8Array} AAD.
 */
export function aadV2(h) {
  return enc.encode(["vox-dm-v2", h.v, h.kem, h.sigAlg, h.id, h.ts, h.to].join("|"));
}

/**
 * Bytes que o remetente assina: cabeçalho, `from`, hash do texto e a chave efêmera. O `to` entra: um envelope
 * reaproveitado para outra conta não valida.
 * @param {object} h Cabeçalho (como em {@link aadV2}).
 * @param {{from: string, text: string, ephPub: {x: string, y: string}}} body Conteúdo assinado.
 * @returns {Promise<Uint8Array>} Bytes a assinar.
 */
export async function signingBytes(h, body) {
  const digest = await crypto.subtle.digest("SHA-256", enc.encode(String(body.text)));
  const eph = `${body.ephPub?.x}.${body.ephPub?.y}`;
  return enc.encode(["vox-dm-sig-v2", h.v, h.kem, h.sigAlg, h.id, h.ts, h.to, body.from, bytesToB64Url(digest), eph].join("|"));
}

/**
 * Monta o texto que vai cifrado: conteúdo e, quando há, identidade e assinatura.
 * @param {{text: string, from?: string, pubKey?: object, sig?: string}} parts Partes.
 * @returns {string} JSON.
 */
export function packInner({ text, from = "", pubKey, sig }) {
  return JSON.stringify({ m: String(text), f: from, ...(pubKey ? { k: pubKey } : {}), ...(sig ? { s: sig } : {}) });
}

/**
 * Lê o texto decifrado de um envelope v2.
 * @param {string} plain Texto decifrado.
 * @returns {{text: string, from: string, pubKey: object|null, sig: string}} Partes.
 * @throws {Error} Se não for o JSON esperado.
 */
export function unpackInner(plain) {
  const o = JSON.parse(plain);
  if (!o || typeof o.m !== "string") throw new Error("Envelope DM inválido");
  return { text: o.m, from: typeof o.f === "string" ? o.f : "", pubKey: o.k && typeof o.k === "object" ? o.k : null, sig: typeof o.s === "string" ? o.s : "" };
}

/**
 * Assina o envelope com o assinante da conta.
 * @param {{pubKey: object, sign: (bytes: Uint8Array) => Promise<ArrayBuffer>}} signer Assinante.
 * @param {object} h Cabeçalho.
 * @param {{from: string, text: string, ephPub: object}} body Conteúdo.
 * @returns {Promise<string>} Assinatura em base64url.
 */
export async function signEnvelope(signer, h, body) {
  return bytesToB64Url(await signer.sign(await signingBytes(h, body)));
}

/**
 * Confere a assinatura: a rota `from` tem de derivar da chave anexada e a assinatura tem de bater. Nunca lança.
 * @param {object} h Cabeçalho.
 * @param {{from: string, text: string, ephPub: object, pubKey: object|null, sig: string}} body Conteúdo lido.
 * @returns {Promise<boolean>} `true` só quando tudo confere.
 */
export async function verifyEnvelope(h, body) {
  if (!body.from || !body.pubKey || !body.sig) return false;
  try {
    if ((await computeRouteId(body.pubKey)) !== body.from) return false;
    const key = await crypto.subtle.importKey("jwk", body.pubKey, ECDSA, false, ["verify"]);
    return await crypto.subtle.verify(ECDSA_SIG, key, b64UrlToBytes(body.sig), await signingBytes(h, body));
  } catch {
    return false;
  }
}
