/**
 * @file Listas do responsável 18+ guardadas por conta: adolescentes vinculados e vínculos emitidos (política 13+).
 *
 * Cada conta (`routeId`) tem a própria chave no `localStorage`; outra conta do mesmo aparelho não lê nem altera a
 * lista. Sem conta ativa nada é lido nem gravado (falha fechada). A lista antiga, que era uma só por aparelho, migra
 * na primeira leitura: cada vinculado vai para a conta que assinou o vínculo, e o que não tem dono comprovável é
 * descartado em vez de ser dado à conta ativa. O isolamento é lógico: quem controla o aparelho lê o armazenamento.
 * Carregado só pelas telas do vínculo, fora do boot. Nada daqui vai à rede.
 *
 * @module age-guardian-store
 * @see docs/product/politica-13-parental.md (seção 17)
 */

/** Base da chave dos adolescentes vinculados; a chave real é `<base>:<routeId>`. Sem sufixo é a lista antiga, por aparelho. @type {string} */
export const WARDS_STORAGE_KEY = "vox-guardian-wards-v1";
/** Base da chave dos vínculos emitidos no fluxo presencial; a chave real é `<base>:<routeId>`. @type {string} */
export const ISSUED_STORAGE_KEY = "vox-guardian-issued-v1";

/**
 * Lê uma lista do armazenamento; ausente, ilegível ou fora do formato vira lista vazia.
 * @param {Storage|null} storage Armazenamento local.
 * @param {string} key Chave.
 * @returns {object[]}
 */
function readList(storage, key) {
  try {
    const list = JSON.parse(storage?.getItem(key) || "[]");
    return Array.isArray(list) ? list.filter((item) => item && typeof item === "object") : [];
  } catch {
    return [];
  }
}

/**
 * Conta que assinou o vínculo de um item antigo de vinculado, ou `""` se o item não prova a quem pertence.
 * @param {object} ward Item da lista antiga.
 * @returns {string}
 */
function wardOwner(ward) {
  const owner = ward.link?.guardianRouteId;
  const sameMinor = Boolean(ward.minorRouteId) && ward.link?.minorRouteId === ward.minorRouteId;
  return sameMinor && typeof owner === "string" && owner.startsWith("vx_") ? owner : "";
}

/**
 * Leva os vinculados da lista antiga para a lista de quem assinou cada vínculo. O que a conta já tem vence o antigo.
 * @param {Storage} storage Armazenamento local.
 * @returns {void}
 */
function moveLegacyWards(storage) {
  for (const ward of readList(storage, WARDS_STORAGE_KEY)) {
    const owner = wardOwner(ward);
    if (!owner) continue;
    const key = `${WARDS_STORAGE_KEY}:${owner}`;
    const own = readList(storage, key);
    if (!own.some((w) => w.minorRouteId === ward.minorRouteId)) storage.setItem(key, JSON.stringify([...own, ward]));
  }
}

/**
 * Migra as listas antigas, que eram do aparelho. Vinculados vão para quem assinou o vínculo; a lista de emitidos não
 * guardava quem emitiu, então é descartada. As chaves antigas só somem depois de a cópia ser gravada.
 * @param {Storage|null} [storage=globalThis.localStorage] Armazenamento local.
 * @returns {void}
 */
export function migrateLegacyLists(storage = globalThis.localStorage) {
  if (!storage) return;
  if (storage.getItem(WARDS_STORAGE_KEY) !== null) {
    moveLegacyWards(storage);
    storage.removeItem?.(WARDS_STORAGE_KEY);
  }
  if (storage.getItem(ISSUED_STORAGE_KEY) !== null) storage.removeItem?.(ISSUED_STORAGE_KEY);
}

/**
 * Lê a lista de uma conta. Sem conta, devolve lista vazia.
 * @param {string} base `WARDS_STORAGE_KEY` ou `ISSUED_STORAGE_KEY`.
 * @param {string} routeId Conta ativa (`vx_…`).
 * @param {Storage|null} [storage=globalThis.localStorage] Armazenamento local.
 * @returns {object[]}
 */
export function readAccountList(base, routeId, storage = globalThis.localStorage) {
  if (!routeId || typeof routeId !== "string") return [];
  migrateLegacyLists(storage);
  return readList(storage, `${base}:${routeId}`);
}

/**
 * Grava a lista de uma conta. Sem conta, não grava.
 * @param {string} base `WARDS_STORAGE_KEY` ou `ISSUED_STORAGE_KEY`.
 * @param {string} routeId Conta ativa (`vx_…`).
 * @param {object[]} list Lista nova.
 * @param {Storage|null} [storage=globalThis.localStorage] Armazenamento local.
 * @returns {boolean} `false` quando não havia conta ou armazenamento.
 */
export function writeAccountList(base, routeId, list, storage = globalThis.localStorage) {
  if (!storage || !routeId || typeof routeId !== "string") return false;
  migrateLegacyLists(storage);
  storage.setItem(`${base}:${routeId}`, JSON.stringify(list));
  return true;
}
