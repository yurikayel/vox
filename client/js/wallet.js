/**
 * @file Carteira Arweave local — JWK cifrado, sessão e saldo.
 */

import * as ans104 from "./ans104.js";
import { loadArweave } from "./arweave-lib.js";
import { isSealed, openSealed, sealAtRest } from "./identity/keys.js";
import { activeDmOwner, clearWalletOwner, setWalletOwner } from "./dm-owner.js";

const STORAGE_KEY = "vox-wallet-jwk";
/** Export `WALLET_KIND_ENCRYPTED` do módulo. @type {string} */
export const WALLET_KIND_ENCRYPTED = "vox-wallet-encrypted";
/** Custo do PBKDF2-SHA256 ao cifrar (OWASP 2023: 600000). */
const KDF_ITERATIONS = 600000;
/** Custo dos envelopes antigos, que não guardavam `iter` com valor confiável. */
const LEGACY_KDF_ITERATIONS = 100000;

/**
 * Iterações a usar ao abrir: as do envelope se estiverem na faixa segura, senão as legadas.
 * @param {unknown} raw `iter` lido do envelope
 * @returns {number}
 */
function envelopeIterations(raw) {
  const n = Number(raw);
  return Number.isInteger(n) && n >= 10000 && n <= 1000000 ? n : LEGACY_KDF_ITERATIONS;
}

let arweaveInstance = null;
let sessionJwk = null;

/**
 * Carrega a biblioteca Arweave uma única vez.
 * @returns {Promise<object>} Biblioteca carregada.
 */
async function getArweave() {
  if (arweaveInstance) return arweaveInstance;
  arweaveInstance = await loadArweave(20000);
  return arweaveInstance;
}

/**
 * Deriva a chave AES da senha e do sal.
 * @param {string} passphrase Senha
 * @param {Uint8Array} salt Sal
 * @param {number} [iterations] Custo do PBKDF2
 * @returns {Promise<CryptoKey>} Chave AES.
 */
async function deriveAesKey(passphrase, salt, iterations = KDF_ITERATIONS) {
  const enc = new TextEncoder();
  const material = await crypto.subtle.importKey(
    "raw",
    enc.encode(passphrase),
    "PBKDF2",
    false,
    ["deriveKey"]
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

/** Indica se WalletEncrypted.
 * @returns {*} Resultado da operação.
 */
export function isWalletEncrypted() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    return parsed?.kind === WALLET_KIND_ENCRYPTED;
  } catch {
    return false;
  }
}

/** Operação `encryptStoredWallet` do módulo.
 * @param {*} [passphrase] Senha para cifrar ou desbloquear.
 * @returns {*} Resultado da operação.
 */
export async function encryptStoredWallet(passphrase) {
  const current = await openStoredWallet();
  if (!current) throw new Error("Nenhuma carteira encontrada para cifrar");
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(passphrase, salt);
  const plainBytes = new TextEncoder().encode(JSON.stringify(current));
  const ctBuf = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plainBytes);

  const envelope = {
    kind: WALLET_KIND_ENCRYPTED,
    kdf: "PBKDF2",
    iter: KDF_ITERATIONS,
    salt: ans104.bytesToB64Url(salt),
    iv: ans104.bytesToB64Url(iv),
    ct: ans104.bytesToB64Url(new Uint8Array(ctBuf)),
    savedAt: Date.now(),
  };

  localStorage.setItem(STORAGE_KEY, JSON.stringify(envelope));
  sessionJwk = current;
  return envelope;
}

/** Operação `unlockWallet` do módulo.
 * @param {*} [passphrase] Senha para cifrar ou desbloquear.
 * @returns {*} Resultado da operação.
 */
export async function unlockWallet(passphrase) {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) throw new Error("Nenhuma carteira armazenada");
  const envelope = JSON.parse(raw);
  if (envelope?.kind !== WALLET_KIND_ENCRYPTED) {
    sessionJwk = await openSealed(envelope);
    return sessionJwk;
  }

  const salt = ans104.b64UrlToBytes(envelope.salt);
  const iv = ans104.b64UrlToBytes(envelope.iv);
  const ct = ans104.b64UrlToBytes(envelope.ct);
  const key = await deriveAesKey(passphrase, salt, envelopeIterations(envelope.iter));

  try {
    const ptBuf = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ct);
    sessionJwk = JSON.parse(new TextDecoder().decode(ptBuf));
    return sessionJwk;
  } catch {
    throw new Error("Senha incorreta para decifrar a carteira");
  }
}

/** Operação `lockWallet` do módulo.
 */
export function lockWallet() {
  sessionJwk = null;
}

/** Reset de estado interno para testes.
 */
export function __resetSessionForTests() {
  sessionJwk = null;
}

/**
 * Lê a carteira guardada no `localStorage`.
 * @returns {object|null} Carteira, ou `null`.
 */
function readStoredWallet() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

/** Carteira já aberta nesta sessão, ou guardada em claro (dado antigo). Cifrada: use `openStoredWallet`. 
 * @returns {*} Resultado da operação.*/
export function getStoredJwk() {
  if (sessionJwk) return sessionJwk;
  const parsed = readStoredWallet();
  if (!parsed || parsed.kind === WALLET_KIND_ENCRYPTED || isSealed(parsed)) return null;
  return parsed;
}

/** PM-93: abre a carteira cifrada pelo aparelho para esta sessão. Nunca gera outra por cima. 
 * @returns {*} Resultado da operação.*/
export async function openStoredWallet() {
  if (sessionJwk) return sessionJwk;
  const parsed = readStoredWallet();
  if (!isSealed(parsed)) return getStoredJwk();
  sessionJwk = await openSealed(parsed);
  return sessionJwk;
}

/** Guarda a carteira cifrada pelo aparelho. Sem a chave do aparelho (aba privada, IndexedDB bloqueado) não grava nada.
 * @param {*} [jwk] JWK da carteira.
 * @throws {KeystoreUnavailableError} sem chave do aparelho: a carteira nunca vai em claro ao `localStorage`.*/
export async function saveJwk(jwk) {
  if (!jwk || typeof jwk !== "object") {
    throw new Error("JWK inválido");
  }
  localStorage.setItem(STORAGE_KEY, JSON.stringify(await sealAtRest(jwk)));
  sessionJwk = jwk; // só depois de gravar: se a gravação lançar, a sessão segue com a chave antiga
  await claimWalletForActiveAccount(jwk);
}

/**
 * Carteira nova (gerada ou importada) é um ato da conta ativa: a dona antiga deixa de valer e a ativa passa a ser a dona,
 * sem pergunta. As conversas escondidas que a carteira cita só passam à conta depois da confirmação na tela da carteira.
 * @param {object} jwk Chave recém-guardada.
 * @returns {Promise<void>}
 */
async function claimWalletForActiveAccount(jwk) {
  clearWalletOwner();
  try {
    setWalletOwner(await ans104.jwkToAddress(jwk), activeDmOwner(), "auto");
  } catch {
    /* sem endereço legível não há dono a registrar */
  }
}

/** Operação `removeWallet` do módulo.
 */
export function removeWallet() {
  sessionJwk = null;
  localStorage.removeItem(STORAGE_KEY);
  clearWalletOwner();
}

/** Verifica Wallet.
 * @returns {*} Resultado da operação.
 */
export function hasWallet() {
  return Boolean(getStoredJwk() || isSealed(readStoredWallet()));
}

/** Obtém Address.
 * @returns {*} Resultado da operação.
 */
export async function getAddress() {
  const jwk = await openStoredWallet();
  if (!jwk) return null;
  return ans104.jwkToAddress(jwk);
}

/** Obtém Balance.
 * @param {*} [address] Parâmetro `address`.
 * @returns {*} Resultado da operação.
 */
export async function getBalance(address) {
  if (!address) return "0.000";
  try {
    const arweave = await getArweave();
    const winston = await arweave.wallets.getBalance(address);
    return arweave.ar.winstonToAr(winston);
  } catch {
    return "0.000";
  }
}

/**
 * Diz se há uma carteira guardada no aparelho, aberta ou não. A cifrada por senha e travada não conta para
 * {@link hasWallet} (a chave não está acessível), mas está lá: gerar outra por cima a destruiria.
 * @returns {boolean} `true` se uma carteira seria perdida ao gerar outra.
 */
export function hasStoredWallet() {
  return hasWallet() || isWalletEncrypted();
}

/** Código do erro de {@link generateNewWallet} e de {@link importJwk} quando já há uma carteira e a troca não foi confirmada. */
export const WALLET_REPLACE_REFUSED = "wallet-replace-refused";

/**
 * Confere a forma mínima de uma carteira Arweave: chave privada RSA com módulo, expoente público e expoente privado.
 * @param {*} jwk Valor lido do arquivo ou colado.
 * @returns {boolean} `true` se tem `kty` RSA e `n`, `e`, `d` em texto.
 */
export function isRsaPrivateJwk(jwk) {
  if (!jwk || typeof jwk !== "object" || Array.isArray(jwk)) return false;
  return jwk.kty === "RSA" && ["n", "e", "d"].every((k) => typeof jwk[k] === "string" && jwk[k].length > 0);
}

/**
 * Importa uma chave (JWK) como a carteira do aparelho. Com uma carteira já aqui, só importa se a troca for confirmada: a chave
 * atual some daqui e o saldo e as publicações dela só voltam com o backup. Sem a confirmação, a chave não muda.
 *
 * @param {object} jwk Chave da carteira.
 * @param {object} [opts] Opções.
 * @param {() => (boolean|Promise<boolean>)} [opts.confirmReplace] Pergunta se pode trocar a carteira que já existe; só é chamada
 *   quando há uma. Sem ela, ou se devolver falso, a importação é recusada com erro de `code` {@link WALLET_REPLACE_REFUSED}.
 * @returns {Promise<void>}
 */
export async function importJwk(jwk, { confirmReplace } = {}) {
  if (!isRsaPrivateJwk(jwk)) throw new Error("JWK inválido");
  try {
    if (!(await ans104.jwkToAddress(jwk))) throw new Error("sem endereço");
  } catch {
    throw new Error("JWK inválido"); // a forma está certa mas o módulo não é base64url: não deriva endereço, não troca a chave boa
  }
  if (hasStoredWallet() && !(await confirmReplace?.())) {
    throw Object.assign(new Error("Já existe uma carteira neste aparelho: importar outra exige confirmação."), { code: WALLET_REPLACE_REFUSED });
  }
  await saveJwk(jwk);
}

/**
 * Gera uma carteira nova e a guarda. Com uma carteira já no aparelho, só gera se a troca for confirmada: a chave antiga
 * some daqui e o saldo e as publicações dela só voltam com o backup. Sem a confirmação, a chave não muda.
 *
 * @param {object} [opts] Opções.
 * @param {() => (boolean|Promise<boolean>)} [opts.confirmReplace] Pergunta se pode trocar a carteira que já existe; só é chamada
 *   quando há uma. Sem ela, ou se devolver falso, a geração é recusada com erro de `code` {@link WALLET_REPLACE_REFUSED}.
 * @returns {Promise<{jwk: object, address: string}>} A chave nova e o endereço dela.
 */
export async function generateNewWallet({ confirmReplace } = {}) {
  if (hasStoredWallet() && !(await confirmReplace?.())) {
    throw Object.assign(new Error("Já existe uma carteira neste aparelho: gerar outra exige confirmação."), { code: WALLET_REPLACE_REFUSED });
  }
  const pair = await crypto.subtle.generateKey(
    { name: "RSA-PSS", modulusLength: 4096, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["sign", "verify"]
  );
  const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  const address = await ans104.jwkToAddress(jwk);
  await saveJwk(jwk);
  return { jwk, address };
}

/** Operação `ensureWallet` do módulo.
 * @returns {*} Resultado da operação.
 */
export async function ensureWallet() {
  const existing = await openStoredWallet();
  if (existing) return existing;
  const { jwk } = await generateNewWallet();
  return jwk;
}
