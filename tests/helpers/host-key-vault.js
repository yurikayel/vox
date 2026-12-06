/**
 * @file Cofre de chaves em memória para os testes da Mesa, com a mesma interface do cofre da conta (`tableHostKeys`).
 * Sem cofre o `VttStore` não guarda a sessão do anfitrião; os testes que recarregam a página do Mestre passam este.
 */

/**
 * Cria um cofre em memória; `keys` expõe o que ficou guardado, por `conta|mesa`.
 * @returns {{keys: Map<string, CryptoKey>, put: Function, get: Function, remove: Function}} Cofre.
 */
export function cofreEmMemoria() {
  const keys = new Map();
  return {
    keys,
    put: async (conta, mesa, key) => Boolean(keys.set(`${conta}|${mesa}`, key)),
    get: async (conta, mesa) => keys.get(`${conta}|${mesa}`) || null,
    remove: async (conta, mesa) => { keys.delete(`${conta}|${mesa}`); },
  };
}
