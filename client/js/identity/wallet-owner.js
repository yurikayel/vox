/**
 * @file Leitura do dono da carteira, já validado contra a carteira atual: quem precisa saber de qual conta é a carteira
 * (restauração de conta, chave por conta) lê por aqui e não reimplementa a validação. Só lê: não grava, não limpa o registro
 * e não mexe na marca das conversas readotadas. O registro e as regras de gravação ficam em `dm-owner.js` e na tela da carteira.
 * @module identity/wallet-owner
 */

import { getAddress } from "../wallet.js";
import { getWalletOwner } from "../dm-owner.js";

/**
 * Conta dona da carteira atual. Vale só se o registro é do endereço da carteira que está aberta agora e a conta ainda existe
 * neste aparelho; tudo o mais ("não sei", registro inválido, carteira ausente ou cifrada e travada, conta removida, falha de
 * leitura) é "sem dono".
 * @returns {Promise<string>} Rota (`vx_…`) da dona, ou "" se não há dono.
 */
export async function currentWalletOwner() {
  try {
    return getWalletOwner(await getAddress());
  } catch {
    return "";
  }
}
