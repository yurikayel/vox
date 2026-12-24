/**
 * @file Deixa o aparelho de teste como o de quem já passou pela entrada (nome, pacto e 18+).
 * @module tests/helpers/conta-entrou
 */
import { confirmAdult } from "../../client/js/age-gate.js";
import * as cacheNode from "../../client/js/cache-node.js";
import * as localAccount from "../../client/js/identity/index.js";

/**
 * Marca a entrada completa no `localStorage`; sem isso, a pessoa conta como visitante.
 *
 * @returns {void}
 */
export function contaEntrou() {
  localStorage.setItem("vox-cantina-v1", "true");
  localStorage.setItem("vox-pact-accepted", "true");
  confirmAdult();
}

/**
 * Aparelho sem posts, com conta local que já passou pela entrada.
 *
 * @returns {Promise<string>} Rota da conta.
 */
export async function contaNova() {
  await cacheNode.clearLocalPosts();
  await localAccount.ensureLocalAccount();
  contaEntrou();
  return localAccount.getRouteId();
}
