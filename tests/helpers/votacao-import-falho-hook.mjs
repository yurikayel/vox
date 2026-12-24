/**
 * @file Gancho do carregador de módulos que faz falhar o `import()` de `screens-vote.js`, como num aparelho sem rede e
 * sem o módulo guardado. Registrado por `tests/comunidade-sem-votacao.test.js`.
 */

/**
 * Recusa resolver `screens-vote.js`; o resto segue normal.
 * @param {string} specifier Módulo pedido.
 * @param {object} context Contexto do carregador.
 * @param {Function} nextResolve Próximo resolvedor.
 * @returns {Promise<object>}
 */
export async function resolve(specifier, context, nextResolve) {
  if (specifier.endsWith("screens-vote.js")) throw new Error("sem rede: screens-vote.js não carregou");
  return nextResolve(specifier, context);
}
