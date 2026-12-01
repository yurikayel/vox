/**
 * @file Quem é a conta dona das DMs que se leem e se guardam agora. As DMs ficam no armazém do aparelho (IndexedDB), e cada
 * uma tem a conta dona (`owner`); quem guarda e lê DM (`cache-node-dm`, `dm-messenger`, `vox-welcome-profile`) pergunta
 * aqui qual é a conta ativa e quais contas o aparelho tem. A fonte vem da conta local (`identity/local-account.js` a registra ao
 * ser carregada), porque esses módulos de base não podem importar a conta (camadas, ciclo). Sem fonte registrada (testes de
 * módulo que não carregam a conta), não há conta: tudo é de um dono só, "", como era antes de as DMs terem dono.
 * @module dm-owner
 */

/** @type {{ activeId: () => string, accountIds: () => string[] }} */
let source = { activeId: () => "", accountIds: () => [] };

/**
 * Registra de onde vêm a conta ativa e as contas do aparelho.
 * @param {{ activeId: () => string, accountIds: () => string[] }} next Leitores síncronos da conta local.
 * @returns {void}
 */
export function registerDmOwnerSource(next) {
  source = next;
}

/**
 * Conta ativa agora (`vx_…`), ou "" se ainda não há.
 * @returns {string} Dono das DMs que se leem e se guardam neste momento.
 */
export function activeDmOwner() {
  return source.activeId() || "";
}

/**
 * Contas deste aparelho: a ativa e as do cofre.
 * @returns {string[]} Rotas (`vx_…`), sem repetir.
 */
export function deviceAccountIds() {
  const ids = new Set(source.accountIds());
  const active = activeDmOwner();
  if (active) ids.add(active);
  return [...ids].filter(Boolean);
}
