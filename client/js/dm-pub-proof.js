/**
 * @file Prova de posse do anúncio da chave de DM: a conta assina "esta chave, esta rota, este par".
 * Quem recebe só registra a chave quando a assinatura confere, o autor é o endereço anunciado e a
 * chave bate com a assinada. Os campos assinados são planos (sem objeto aninhado), para valerem
 * nas duas versões de assinatura (v1 e v2).
 * @module dm-pub-proof
 */
import { verifyPayload } from "./signed-verify.js";

/** Tipo do corpo assinado do anúncio. */
export const DM_PUB_PROOF_TYPE = "vox-dm-pub-v1";

/** Formato da rota de conta (`vx_` + 20 caracteres). */
const ROUTE_ID_RE = /^vx_[A-Za-z0-9_-]{20}$/;

/** Último `ts` aceito por endereço, para não voltar a uma prova mais antiga. @type {Map<string, number>} */
const lastTsByAddress = new Map();

/**
 * Pede à conta que assine o anúncio da chave de DM neste par.
 * @param {(payload: object) => Promise<object>} signPayload `localAccount.signPayload`.
 * @param {{kty: string, crv: string, x: string, y: string}} dmPub Chave pública de DM.
 * @param {string} peerId Id do par na malha.
 * @returns {Promise<object>} Prova assinada, para ir em `dmPub.proof`.
 */
export function buildDmPubProof(signPayload, dmPub, peerId) {
  return signPayload({
    type: DM_PUB_PROOF_TYPE,
    dmKty: dmPub.kty,
    dmCrv: dmPub.crv,
    dmX: dmPub.x,
    dmY: dmPub.y,
    peerId,
    ts: Date.now(),
    authorDisplay: "", // sem isto a assinatura levaria o nome (e a foto) ao servidor de encontro antes da idade
    authorAvatar: "",
  });
}

/**
 * A prova assinada descreve exatamente esta chave, rota e par?
 * @param {object} proof Prova recebida.
 * @param {string} address Rota anunciada.
 * @param {string} peerId Par que anunciou.
 * @param {object} dmPub Chave anunciada.
 * @returns {boolean}
 */
function proofMatches(proof, address, peerId, dmPub) {
  return (
    proof.type === DM_PUB_PROOF_TYPE &&
    proof.author === address &&
    proof.peerId === peerId &&
    proof.dmKty === dmPub.kty &&
    proof.dmCrv === dmPub.crv &&
    proof.dmX === dmPub.x &&
    proof.dmY === dmPub.y &&
    Number.isFinite(proof.ts)
  );
}

/**
 * Confere o anúncio. Sem prova, prova de outra rota/par/chave ou mais velha que a última: recusa.
 * Nunca lança.
 * @param {string} address Rota anunciada (`vx_…`).
 * @param {string} peerId Par que anunciou.
 * @param {object|null} dmPub Chave anunciada, com `proof`.
 * @returns {Promise<boolean>} `true` só quando o anúncio é da dona da rota.
 */
export async function acceptDmPubAnnouncement(address, peerId, dmPub) {
  const proof = dmPub?.proof;
  if (!proof || typeof proof !== "object" || !proofMatches(proof, address, peerId, dmPub)) return false;
  if (proof.ts < (lastTsByAddress.get(address) ?? 0)) return false;
  if (!(await verifyPayload(proof))) return false;
  lastTsByAddress.set(address, proof.ts);
  return true;
}

/** Par usado na prova que vai no código da conversa copiado à mão (não há par da malha nesse caminho). */
export const MANUAL_PEER_ID = "codigo-da-conversa";
const PROVEN_KEY = "vox-proven-dm-pubs";

/**
 * A chave traz uma prova assinada pela dona da rota que descreve exatamente esta chave? Vale para a chave guardada e
 * para o código colado; o par é o que a própria prova declara. Nunca lança.
 * @param {string} address Rota (`vx_…`).
 * @param {object|null} dmPub Chave com `proof`.
 * @returns {Promise<boolean>}
 */
export async function verifyDmPubProof(address, dmPub) {
  const proof = dmPub?.proof;
  if (!address || !proof || typeof proof !== "object") return false;
  if (!proofMatches(proof, address, String(proof.peerId || ""), dmPub)) return false;
  try {
    return await verifyPayload(proof);
  } catch {
    return false;
  }
}

/** @returns {Record<string, object>} chaves provadas guardadas, por rota. */
function readProven() {
  try {
    const map = JSON.parse(localStorage.getItem(PROVEN_KEY) || "{}");
    return map && typeof map === "object" && !Array.isArray(map) ? map : {};
  } catch {
    return {};
  }
}

/**
 * Guarda a chave de conversa provada, com a prova, para valer quando a pessoa estiver fora da malha.
 * @param {string} address Rota (`vx_…`).
 * @param {object} dmPub Chave com `proof` já conferida.
 * @returns {void}
 */
export function rememberProvenDmPub(address, dmPub) {
  if (!ROUTE_ID_RE.test(String(address || "")) || !dmPub?.proof) return;
  try {
    const map = new Map(Object.entries(readProven()));
    map.set(address, { kty: dmPub.kty, crv: dmPub.crv, x: dmPub.x, y: dmPub.y, proof: dmPub.proof });
    localStorage.setItem(PROVEN_KEY, JSON.stringify(Object.fromEntries(map)));
  } catch {
    /* armazenamento cheio ou bloqueado: a chave segue valendo enquanto o par estiver na malha */
  }
}

/**
 * Chave de conversa provada guardada para a rota, com a prova conferida de novo na leitura.
 * @param {string} address Rota (`vx_…`).
 * @returns {Promise<{kty: string, crv: string, x: string, y: string}|null>} Só os campos públicos, ou `null`.
 */
export async function getProvenDmPub(address) {
  const stored = Object.hasOwn(readProven(), address) ? readProven()[address] : null;
  if (!stored || !(await verifyDmPubProof(address, stored))) return null;
  return { kty: stored.kty, crv: stored.crv, x: stored.x, y: stored.y };
}

/**
 * Esquece os `ts` guardados (só para testes).
 * @returns {void}
 */
export function resetDmPubProofState() {
  lastTsByAddress.clear();
}
