/**
 * @file "Jogadores em outros celulares" no painel do convite do Mestre: liga ou desliga a mesa em rede, grava a
 * preferência da mesa no aparelho e, se o convite já existe, refaz o link (com ou sem a marca `&r=1`) e religa o par do
 * Mestre no transporte certo. Também atende o "Tentar de novo" da rede que desistiu. Carregado por `import()` no
 * clique, fora do shell.
 * @module dungeon/mesa-convite-rede
 * @see docs/specs/mesa-rede-v0.md (seção "Convite que liga a rede")
 */
import { generateTableInvite } from "./dungeon-scene-actions.js";
import { saveMesaRedeConvite } from "./vtt-rede-escolha.js";

/** Fecha o par do Mestre (solta a trava de anfitrião) para o convite religá-lo no outro transporte. */
function closeHostPeer(state) {
  try { state.syncPeer?.close?.(); } catch { /* conexão já caída */ }
  try { state.fairplayDriver?.close?.(); } catch { /* condutor já parado */ }
  Object.assign(state, { syncPeer: null, fairplayDriver: null, connectedPeersCount: 0, vttConnection: null });
}

/**
 * Inverte "Jogadores em outros celulares" da mesa aberta. Sem convite gerado, só muda a preferência (vale no próximo
 * "Gerar Convite"). Com convite, refaz o link e religa o Mestre; quem entrou pelo link antigo precisa do novo.
 * @param {object} state Estado da sessão.
 * @param {{store?: object, onSyncUpdate?: Function, network?: object, ageGate?: object}} [opts={}] Opções de `generateTableInvite`.
 * @returns {Promise<string>} Link de convite atual (vazio quando ainda não há convite).
 */
export async function toggleMesaRedeConvite(state, opts = {}) {
  state.mesaRede = !state.mesaRede;
  saveMesaRedeConvite(state.campaignId, state.mesaRede);
  if (!state.inviteHref) return "";
  closeHostPeer(state);
  return generateTableInvite(state, opts);
}

/**
 * "Tentar de novo" da rede que desistiu (nó fora do ar, sem internet, elo que não abriu): refaz a ligação inteira,
 * recriando a sinalização. O jogador refaz a entrada pelo mesmo convite; o Mestre religa o par com a mesma chave e o
 * mesmo link, então quem já tem o convite não precisa de outro.
 * @param {object} state Estado da sessão.
 * @param {{store?: object, onSyncUpdate?: Function, network?: object, ageGate?: object}} [opts={}] Opções de `generateTableInvite` (Mestre).
 * @returns {Promise<unknown>} Resultado da nova entrada (jogador) ou o link do convite (Mestre); nada quando não há o que refazer.
 */
export async function retryMesaRede(state, opts = {}) {
  if (state.joinMode === "p2p_player") return state._redeRetry?.();
  if (!state.inviteHref) return undefined;
  closeHostPeer(state);
  return generateTableInvite(state, opts);
}
