/**
 * @file Conferência criptográfica das assinaturas de um pacote de deliberação (A-03), sem importar `client/`.
 * Reimplementa a regra de `client/js/signed-verify.js`: a rota do autor vem da chave pública anexada e a
 * assinatura ECDSA P-256/SHA-256 confere sobre a forma canônica (`client/js/sig-format.js`, v1 e v2).
 * Além da autoria, confere a função do post: voto é `governance-vote`, adesão é `membership`, proposta é
 * `governance-proposal`, todos da comunidade da proposta. Um teste de paridade compara este código com o do app.
 */
import crypto from "node:crypto";

const subtle = crypto.webcrypto.subtle;
const SIG_CHARS = /^[A-Za-z0-9_+/-]+={0,2}$/;

/** Ordena as chaves de objetos em qualquer profundidade (forma v2), com protótipo nulo como no app. */
function sortDeep(value) {
  if (Array.isArray(value)) return value.map(sortDeep);
  if (!value || typeof value !== "object") return value;
  const out = Object.create(null);
  for (const key of Object.keys(value).sort()) out[key] = sortDeep(value[key]);
  return out;
}

/**
 * Texto que foi assinado: o objeto sem `sig` e `pubKey`, na versão que ele declara.
 * @param {object} obj Post assinado.
 * @returns {string} JSON canônico v1 (lista de chaves de topo) ou v2 (`sigv: 2`, todas as chaves ordenadas).
 */
export function canonicalString(obj) {
  const { sig: _sig, pubKey: _pubKey, ...rest } = obj;
  if (rest.sigv === 2) return JSON.stringify(sortDeep(rest));
  return JSON.stringify(rest, Object.keys(rest).sort());
}

/**
 * Rota `vx_…` derivada da chave pública: SHA-256 de `P-256:<x>:<y>`, base64url, 20 caracteres.
 * @param {{x?: string, y?: string}} pubKey Chave pública em JWK.
 * @returns {string} Rota, ou `""` sem `x` e `y`.
 */
export function routeIdOf(pubKey) {
  if (!pubKey?.x || !pubKey?.y) return "";
  const hash = crypto.createHash("sha256").update(`P-256:${pubKey.x}:${pubKey.y}`, "utf8").digest("base64url");
  return `vx_${hash.slice(0, 20)}`;
}

/**
 * Decodifica a assinatura como o app (base64url ou base64, com ou sem `=`), recusando caracteres fora do alfabeto.
 * @param {*} sig Assinatura declarada.
 * @returns {Buffer|null} Bytes (64 para ECDSA P-256) ou `null` se não é uma assinatura bem formada.
 */
function decodeSignature(sig) {
  if (typeof sig !== "string" || !SIG_CHARS.test(sig)) return null;
  const bytes = Buffer.from(sig.replace(/-/g, "+").replace(/_/g, "/"), "base64");
  return bytes.length === 64 ? bytes : null;
}

/**
 * Confere um post assinado. Nunca lança.
 * @param {object} item Voto, adesão ou proposta com `sig`, `pubKey` e `author`.
 * @returns {Promise<boolean>} `true` só quando a rota e a assinatura conferem.
 */
export async function verifySignedItem(item) {
  if (!item?.sig || !item?.pubKey || !item?.author) return false;
  if (item.sigv !== undefined && item.sigv !== 2) return false;
  try {
    const sig = decodeSignature(item.sig);
    if (!sig || item.author !== routeIdOf(item.pubKey)) return false;
    const key = await subtle.importKey("jwk", item.pubKey, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    return await subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, sig, new TextEncoder().encode(canonicalString(item)));
  } catch {
    return false;
  }
}

/** Chave do que foi conferido: texto assinado, assinatura e chave pública (vale também para cópia relida do arquivo). */
function itemKey(item) {
  return `${item?.sig}|${item?.author}|${JSON.stringify(sortDeep(item?.pubKey ?? null))}|${canonicalString(item ?? {})}`;
}

/** Função do post na apuração: `vote`, `membership` ou `proposal` → tipo exigido. */
const KIND_TYPE = Object.freeze({ vote: "governance-vote", membership: "membership", proposal: "governance-proposal" });

/** O post tem a função declarada e é da comunidade da proposta? */
function hasRole(item, kind, communityId) {
  return item?.type === KIND_TYPE[kind] && item?.communityId === communityId;
}

/**
 * Confere as assinaturas do pacote (proposta, votos e adesões) e devolve o predicado síncrono `verify(item, kind)`
 * que o apurador chama. `kind` é `vote`, `membership` ou `proposal`; o post só vale na função em que foi assinado.
 * @param {{proposal?: object, votes?: object[], memberships?: object[]}} bundle Pacote.
 * @returns {Promise<(item: object, kind?: string) => boolean>} `true` só para post do pacote com assinatura e função certas.
 */
export async function buildSignatureVerifier(bundle) {
  const communityId = bundle?.proposal?.communityId;
  const items = [bundle?.proposal, ...(bundle?.votes ?? []), ...(bundle?.memberships ?? [])];
  const good = new Set();
  await Promise.all(items.map(async (item) => {
    try { if (await verifySignedItem(item)) good.add(itemKey(item)); } catch { /* item ilegível: não confere */ }
  }));
  return (item, kind) => {
    try { return KIND_TYPE[kind] ? hasRole(item, kind, communityId) && good.has(itemKey(item)) : good.has(itemKey(item)); } catch { return false; }
  };
}
