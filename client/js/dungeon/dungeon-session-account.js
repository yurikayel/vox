/**
 * @file Conta ativa da sessão da Mesa. Quem injeta o resolvedor é a camada de app (`dungeon/` não importa `identity/`).
 * @module dungeon/dungeon-session-account
 */
let resolver = () => "";

/**
 * Define quem é a conta ativa para a sessão da Mesa. Ao trocar de conta sem recarregar a página, a sessão da conta
 * anterior (lista de campanhas, campanha aberta) é descartada.
 * @param {() => string} fn Devolve o `routeId` da conta ativa, ou `""` se não houver.
 * @returns {void}
 */
export function setDungeonSessionAccountResolver(fn) {
  resolver = typeof fn === "function" ? fn : () => "";
}

/** @returns {string} `routeId` da conta ativa segundo o resolvedor (`""` sem conta). */
export function currentSessionAccount() {
  return resolver() || "";
}
