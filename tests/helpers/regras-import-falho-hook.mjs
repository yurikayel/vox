/**
 * @file Gancho do carregador de módulos que faz falhar o `import()` de `vote-locked-rules.js`, como num aparelho sem
 * rede com o módulo fora do precache. Registrado por `tests/votacao-regras-import-falho.test.js`.
 */

/**
 * Recusa resolver `vote-locked-rules.js`; o resto segue normal.
 * @param {string} specifier Módulo pedido.
 * @param {object} context Contexto do carregador.
 * @param {Function} nextResolve Próximo resolvedor.
 * @returns {Promise<object>}
 */
export async function resolve(specifier, context, nextResolve) {
  if (specifier.endsWith("vote-locked-rules.js")) throw new Error("sem rede: vote-locked-rules.js fora do precache");
  return nextResolve(specifier, context);
}
