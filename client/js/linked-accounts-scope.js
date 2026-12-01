/**
 * @file Chaves de `localStorage` por conta, para o que a conta vincula ou liga e não pode passar a outra conta do aparelho:
 * contas vinculadas, segredos (App Password e webhook), webhook geral, webhooks de POSSE e a réplica automática. Com duas
 * contas no mesmo navegador, a réplica automática da conta B publicava nas redes e nos webhooks da conta A, porque essas
 * chaves eram do aparelho. Agora a chave é `<base>:<conta>`.
 *
 * Valores antigos, guardados na chave sem conta: com uma só conta no aparelho passam para ela (e a chave antiga sai); com
 * duas ou mais não há como saber de quem eram, então ficam guardados e ocultos para todas, sem apagar. Sem conta ativa
 * (aparelho novo, testes de módulo) vale a chave simples, como antes.
 * @module linked-accounts-scope
 */

import { getCachedRouteIdSync, listVaultAccountsSync } from "./identity/index.js";

/**
 * Conta ativa agora (`vx_…`), ou "" se ainda não há.
 * @returns {string} Rota da conta ativa.
 */
export const activeAccountId = () => getCachedRouteIdSync();

/**
 * Quantas contas o aparelho tem (a ativa conta, mesmo que ainda não esteja no cofre).
 * @returns {number} Número de contas.
 */
function deviceAccountCount() {
  const ids = new Set(listVaultAccountsSync().map((a) => a.routeId));
  const me = activeAccountId();
  if (me) ids.add(me);
  return ids.size;
}

/**
 * Chave da conta ativa para uma chave base.
 * @param {string} base Chave do aparelho (a de antes).
 * @returns {string} `<base>:<conta>`, ou a própria base sem conta ativa.
 */
export function scopedKey(base) {
  const me = activeAccountId();
  return me ? `${base}:${me}` : base;
}

/**
 * Lê o valor da conta ativa. Se ela ainda não tem o seu, herda o valor antigo (chave sem conta) só quando é a única conta do
 * aparelho: o valor passa para a chave dela e a antiga sai. Com duas ou mais contas o valor antigo não é lido por nenhuma.
 * @param {string} base Chave base.
 * @returns {string|null} Texto guardado, ou `null`.
 */
export function readScopedItem(base) {
  const key = scopedKey(base);
  const own = localStorage.getItem(key);
  if (own !== null || key === base) return own;
  const legacy = localStorage.getItem(base);
  if (legacy === null || deviceAccountCount() > 1) return null;
  localStorage.setItem(key, legacy);
  localStorage.removeItem(base);
  return legacy;
}

/**
 * Grava o valor na conta ativa. Com uma só conta no aparelho, o valor antigo (sem conta) sai, para não voltar depois.
 * @param {string} base Chave base.
 * @param {string} value Texto a guardar.
 * @returns {void}
 */
export function writeScopedItem(base, value) {
  const key = scopedKey(base);
  localStorage.setItem(key, value);
  if (key !== base && deviceAccountCount() <= 1) localStorage.removeItem(base);
}

/**
 * Apaga o valor da conta ativa (e o antigo, sem conta, se ela é a única do aparelho: senão ele voltaria na leitura seguinte).
 * @param {string} base Chave base.
 * @returns {void}
 */
export function removeScopedItem(base) {
  const key = scopedKey(base);
  localStorage.removeItem(key);
  if (key !== base && deviceAccountCount() <= 1) localStorage.removeItem(base);
}
