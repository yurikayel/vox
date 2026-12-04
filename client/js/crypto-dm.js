/**
 * @file Criptografia E2E de DMs (ECDH P-256 efêmero + AES-GCM-256 via WebCrypto; envelope v2 assinado, ver `dm-envelope-v2.js`).
 *
 * Par de chaves de DM separado da chave JWK RSA de autoria Arweave.
 * @module crypto-dm
 */

import { openSealed, readStoredRecord, sealSecret } from "./identity/keys.js";
import { dmPrivateKey } from "./identity/keys.js";
import * as v2 from "./dm-envelope-v2.js";
import { computeRouteId } from "./signed-verify.js";

const DM_KEYPAIR_STORAGE = "vox-dm-keypair";
const ECDH_ALGO = { name: "ECDH", namedCurve: "P-256" };

/**
 * Converte bytes em base64url.
 * @param {ArrayBuffer|Uint8Array} bytes Bytes
 * @returns {string} Texto em base64url.
 */
function bytesToB64Url(bytes) {
  let bin = "";
  const arr = new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i++) {
    bin += String.fromCharCode(arr[i]);
  }
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/**
 * Converte base64url em bytes.
 * @param {string} b64url Texto em base64url
 * @returns {Uint8Array} Bytes.
 */
function b64UrlToBytes(b64url) {
  const padded = String(b64url).replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

/**
 * Aceita chave JWK como objeto ou como texto JSON.
 * @param {object|string} jwkOrStr Chave
 * @returns {object} Chave em JWK.
 */
function parseJwkInput(jwkOrStr) {
  if (typeof jwkOrStr === "string") {
    return JSON.parse(jwkOrStr);
  }
  return jwkOrStr;
}

/**
 * Gera par ECDH P-256 novo, com chaves em JWK (só em memória).
 * @returns {Promise<{ publicJwk: JsonWebKey, privateJwk: JsonWebKey }>}
 */
export async function generateDmKeypair() {
  const pair = await crypto.subtle.generateKey(ECDH_ALGO, true, ["deriveKey"]);
  return {
    publicJwk: await crypto.subtle.exportKey("jwk", pair.publicKey),
    privateJwk: await crypto.subtle.exportKey("jwk", pair.privateKey),
  };
}

/**
 * Garante par de DM no armazenamento (privada cifrada PM-93); não sobrescreve par existente.
 * @returns {Promise<{ publicJwk: JsonWebKey, privateJwk: string|JsonWebKey }>}
 */
export async function ensureDmKeys() {
  const raw = localStorage.getItem(DM_KEYPAIR_STORAGE);
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed?.publicJwk && parsed?.privateJwk) return parsed;
    } catch {}
    // Par ilegível: gerar outro apagaria a chave que decifra as DMs antigas. Guarda o original antes.
    localStorage.setItem(`${DM_KEYPAIR_STORAGE}-ilegivel`, raw);
  }
  const fresh = await generateDmKeypair();
  const stored = { publicJwk: fresh.publicJwk, privateJwk: await sealSecret(fresh.privateJwk) };
  localStorage.setItem(DM_KEYPAIR_STORAGE, JSON.stringify(stored));
  return stored;
}

/**
 * Tira o par de DM do armazenamento só se for o desta chave pública; o de outra conta (mais nova) fica.
 * @param {JsonWebKey} publicJwk Chave pública do par a remover.
 * @returns {void}
 */
export function dropDmKeypairOf(publicJwk) {
  const stored = readStoredRecord(DM_KEYPAIR_STORAGE, null);
  if (JSON.stringify(stored?.publicJwk) === JSON.stringify(publicJwk)) localStorage.removeItem(DM_KEYPAIR_STORAGE);
}

/**
 * JWK pública ECDH do par de DM deste aparelho.
 * @returns {Promise<JsonWebKey>}
 */
export async function getPublicJwk() {
  const { publicJwk } = await ensureDmKeys();
  return publicJwk;
}

/**
 * Par de DM com chave privada aberta (para backup). Pode lançar `KeyLockedError` (PM-93).
 * @returns {Promise<{ publicJwk: JsonWebKey, privateJwk: JsonWebKey }>}
 */
export async function getDmKeypair() {
  const stored = await ensureDmKeys();
  return { publicJwk: stored.publicJwk, privateJwk: await openSealed(stored.privateJwk) };
}

/**
 * Par de DM como guardado (privada ainda cifrada).
 * @returns {Promise<{ publicJwk: JsonWebKey, privateJwk: string|JsonWebKey }>}
 */
export async function getDmKeypairAtRest() {
  return ensureDmKeys();
}

/**
 * Substitui o par de DM local (a privada é re-cifrada antes de guardar).
 * @param {{ publicJwk?: JsonWebKey, privateJwk?: JsonWebKey }} keypair Par em JWK.
 * @returns {Promise<boolean>} `false` se faltar chave.
 */
export async function setDmKeypair(keypair) {
  if (!keypair?.publicJwk || !keypair?.privateJwk) return false;
  const stored = { publicJwk: keypair.publicJwk, privateJwk: await sealSecret(keypair.privateJwk) };
  localStorage.setItem(DM_KEYPAIR_STORAGE, JSON.stringify(stored));
  return true;
}

/**
 * Deriva a chave AES-GCM a partir do ECDH entre duas chaves.
 * @param {CryptoKey} privateKey Chave privada
 * @param {CryptoKey} publicKey Chave pública da outra ponta
 * @param {string[]} usages Usos da chave
 * @returns {Promise<CryptoKey>} Chave AES.
 */
async function deriveAesKey(privateKey, publicKey, usages) {
  return crypto.subtle.deriveKey(
    { name: "ECDH", public: publicKey },
    privateKey,
    { name: "AES-GCM", length: 256 },
    false,
    usages
  );
}

/**
 * Dados autenticados dos envelopes v1 (só leitura de legado): remetente e destinatário.
 * @param {string} from Remetente
 * @param {string} to Destinatário
 * @returns {Uint8Array} AAD.
 */
function buildAadV1(from, to) {
  return new TextEncoder().encode(`v1|${from || ""}|${to || ""}`);
}

/**
 * Monta os dados autenticados da chave de apagar de uma mensagem.
 * @param {string} msgId Id da mensagem
 * @returns {Uint8Array} AAD.
 */
const deleteAad = (msgId) => new TextEncoder().encode(`vox-dm-delete-v1|${msgId}`);
/**
 * Converte bytes em texto hexadecimal.
 * @param {ArrayBuffer|Uint8Array} bytes Bytes
 * @returns {string} Texto hexadecimal.
 */
const bytesToHex = (bytes) => Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");

/**
 * PM-94: chave de apagar do envelope no relay. Vai cifrada com a mesma chave da mensagem (IV próprio), então só
 * quem abre a mensagem consegue apagá-la. O relay recebe só o SHA-256 (`del.hash`).
 */
async function sealDeleteToken(aesKey, msgId) {
  const token = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: deleteAad(msgId) }, aesKey, token);
  const hash = bytesToHex(await crypto.subtle.digest("SHA-256", token));
  return { iv: bytesToB64Url(iv), ct: bytesToB64Url(ct), hash };
}

/**
 * Valida e limpa a chave pública EC do destinatário.
 * @param {object|string} toPubInput Chave pública
 * @returns {object} Chave pública em JWK.
 */
function sanitizeEcPublicJwk(toPubInput) {
  const toPubJwk = parseJwkInput(toPubInput);
  if (!toPubJwk || toPubJwk.kty !== "EC") {
    throw new Error("Chave pública Dm-Pub inválida");
  }
  return {
    kty: toPubJwk.kty,
    crv: toPubJwk.crv || "P-256",
    x: toPubJwk.x,
    y: toPubJwk.y,
    ext: true,
  };
}

/**
 * Cifra texto para o destinatário num envelope DM v2 (token de apagar PM-94 incluído).
 *
 * Com `from`, o remetente tem de assinar: `signer` precisa existir e a rota `from` tem de derivar da chave dele,
 * senão lança (não existe mais envio com remetente só declarado). Sem `from` o envelope é anônimo (caixas
 * temporárias e backup para si). O `from` nunca vai em claro: fica dentro do texto cifrado.
 * @param {JsonWebKey|string} toPubInput JWK pública ECDH do destinatário.
 * @param {string} plaintext Conteúdo em texto claro.
 * @param {object} [options={}]
 * @param {string} [options.from=""] Rota de quem envia.
 * @param {string} [options.to=""] Rota de quem recebe (assinada e autenticada).
 * @param {{pubKey: object, sign: Function}|null} [options.signer=null] Assinante da conta (ver `identity/dm-signer.js`).
 * @returns {Promise<object>} Envelope com `v`, `kem`, `sigAlg`, `id`, `to`, `ts`, `ephPub`, `iv`, `ct`, `del`.
 * @throws {Error} Se a chave pública for inválida, ou se há `from` sem assinante que o prove.
 */
export async function seal(toPubInput, plaintext, { from = "", to = "", signer = null } = {}) {
  const recipientPubKey = await crypto.subtle.importKey("jwk", sanitizeEcPublicJwk(toPubInput), ECDH_ALGO, false, []);
  const ephPair = await crypto.subtle.generateKey(ECDH_ALGO, true, ["deriveKey"]);
  const ephPub = await crypto.subtle.exportKey("jwk", ephPair.publicKey);
  const aesKey = await deriveAesKey(ephPair.privateKey, recipientPubKey, ["encrypt"]);

  const signs = Boolean(signer && from && (await computeRouteId(signer.pubKey)) === from);
  if (from && !signs) throw new Error("Remetente sem assinante que o prove");
  const head = { v: v2.DM_V2, kem: v2.DM_KEM, sigAlg: signs ? v2.DM_SIG_ECDSA : v2.DM_SIG_NONE, id: "dm_" + bytesToB64Url(crypto.getRandomValues(new Uint8Array(9))), ts: Date.now(), to };
  const sig = signs ? await v2.signEnvelope(signer, head, { from, text: plaintext, ephPub }) : "";
  const inner = v2.packInner({ text: plaintext, from, pubKey: signs ? signer.pubKey : undefined, sig });
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: v2.aadV2(head) }, aesKey, new TextEncoder().encode(inner));
  return { ...head, from: "", ephPub, iv: bytesToB64Url(iv), ct: bytesToB64Url(ct), del: await sealDeleteToken(aesKey, head.id) };
}

/**
 * Deriva a chave AES do destinatário a partir do envelope.
 * @param {object} envelope Envelope da mensagem
 * @param {object} [privateJwkOverride] Chave privada alternativa
 * @returns {Promise<CryptoKey>} Chave AES.
 */
async function recipientAesKey(envelope, privateJwkOverride) {
  const privKey = await dmPrivateKey(privateJwkOverride || (await ensureDmKeys()).privateJwk);
  const ephPubKey = await crypto.subtle.importKey("jwk", envelope.ephPub, ECDH_ALGO, false, []);
  return deriveAesKey(privKey, ephPubKey, ["decrypt"]);
}

/**
 * Decifra o envelope (v1 ou v2) e devolve o texto e, na v2, as partes declaradas dentro dele. Não prova ninguém.
 * @param {object} envelope Envelope recebido.
 * @param {JsonWebKey|null} privateJwkOverride Chave privada alternativa.
 * @returns {Promise<{text: string, from: string, pubKey: object|null, sig: string}>}
 * @throws {Error} Envelope inválido, versão ou algoritmo desconhecido, ou falha de decifragem.
 */
async function decryptEnvelope(envelope, privateJwkOverride) {
  const known = envelope && (envelope.v === 1 || (envelope.v === v2.DM_V2 && envelope.kem === v2.DM_KEM && (envelope.sigAlg === v2.DM_SIG_ECDSA || envelope.sigAlg === v2.DM_SIG_NONE)));
  if (!known || !envelope.ephPub || !envelope.iv || !envelope.ct) throw new Error("Envelope DM inválido");
  const aad = envelope.v === 1 ? buildAadV1(envelope.from, envelope.to) : v2.aadV2(envelope);
  const aesKey = await recipientAesKey(envelope, privateJwkOverride);
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64UrlToBytes(envelope.iv), additionalData: aad }, aesKey, b64UrlToBytes(envelope.ct));
  const text = new TextDecoder().decode(pt);
  return envelope.v === 1 ? { text, from: envelope.from || "", pubKey: null, sig: "" } : v2.unpackInner(text);
}

/**
 * Abre envelope DM e devolve só o texto plano, SEM provar o remetente. Para caixas temporárias e backup para si,
 * onde o `from` não é usado. DM de pessoa para pessoa abre com {@link openVerified}.
 * @param {object} envelope Envelope produzido por {@link seal} (ou v1 antigo).
 * @param {JsonWebKey|null} [privateJwkOverride=null] Chave privada alternativa (fora do armazenamento).
 * @returns {Promise<string>}
 * @throws {Error} Envelope inválido ou falha de descriptografia.
 */
export async function open(envelope, privateJwkOverride = null) {
  return (await decryptEnvelope(envelope, privateJwkOverride)).text;
}

/**
 * Abre envelope DM provando (ou não) o remetente. O único `from` em que se pode confiar é o devolvido aqui, com
 * `level: "verified"`: `"unverified"` é só o que um envelope v1 antigo diz de si e não pode disparar efeito
 * colateral; `"anonymous"` não tem remetente. Envelope v2 que declara `from` sem assinatura é recusado.
 * @param {object} envelope Envelope recebido.
 * @param {object} [options={}]
 * @param {JsonWebKey|null} [options.privateJwk=null] Chave privada alternativa.
 * @param {string} options.expectedTo Rota deste aparelho (obrigatória); envelope de outra rota é recusado.
 * @param {number} [options.now=Date.now()] Instante (janela de aceitação do sem prova).
 * @returns {Promise<{text: string, from: string, level: "verified"|"unverified"|"anonymous"}>}
 * @throws {Error} Envelope inválido, sem `expectedTo`, para outro destinatário, assinatura que não confere ou fora da janela.
 */
export async function openVerified(envelope, { privateJwk = null, expectedTo, now = Date.now() } = {}) {
  if (!expectedTo || envelope?.to !== expectedTo) throw new Error("Envelope DM de outro destinatário");
  const d = await decryptEnvelope(envelope, privateJwk);
  if (envelope.v === 2 && envelope.sigAlg === v2.DM_SIG_ECDSA) {
    if (!(await v2.verifyEnvelope(envelope, { ...d, ephPub: envelope.ephPub }))) throw new Error("Assinatura do remetente não confere");
    return { text: d.text, from: d.from, level: "verified" };
  }
  if (envelope.v === 2) {
    if (d.from) throw new Error("Envelope v2 com remetente sem assinatura");
    return { text: d.text, from: "", level: "anonymous" };
  }
  if (!d.from) return { text: d.text, from: "", level: "anonymous" };
  if (!v2.unverifiedAllowed(now)) throw new Error("Envelope sem prova de remetente fora da janela de aceitação");
  return { text: d.text, from: d.from, level: "unverified" };
}

/**
 * Extrai token de apagar (hex) do envelope PM-94, ou `null` se ausente.
 * @param {object} envelope Envelope DM.
 * @param {JsonWebKey|null} [privateJwkOverride=null] Chave privada alternativa.
 * @returns {Promise<string|null>}
 */
export async function openDeleteToken(envelope, privateJwkOverride = null) {
  if (!envelope?.del?.iv || !envelope.del.ct || !envelope.ephPub) return null;
  const aesKey = await recipientAesKey(envelope, privateJwkOverride);
  const token = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: b64UrlToBytes(envelope.del.iv), additionalData: deleteAad(envelope.id) },
    aesKey,
    b64UrlToBytes(envelope.del.ct)
  );
  return bytesToHex(token);
}
