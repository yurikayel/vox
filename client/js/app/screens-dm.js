/**
 * @file Mensagens diretas (DM v2): fachada que liga os ouvintes globais e reexporta a API das telas.
 *
 * As partes moram em `screens-dm-inbox.js` (caixa de entrada), `screens-dm-list.js` (lista de conversas),
 * `screens-dm-thread.js` (conversa e envio) e `screens-dm-draft.js` (rascunho da conversa).
 *
 * @module app/screens-dm
 */
import * as share from "../share.js";
import * as peers from "../peers.js";
import * as cryptoDm from "../crypto-dm.js";
import { listContacts } from "../contacts.js";
import { isUserBlocked } from "../moderation.js";
import { getAuthorDisplaySync } from "../profile-directory.js";
import { parseRoute } from "./route-parse.js";
import { getActiveUser } from "./context.js";
import { ingestDecryptedEnvelope } from "./dm-wire.js";
import { shouldAnnounceIncoming } from "../dm-envelope-ledger.js";
import { lazyModule } from "./lazy-module.js";

export { pollInboxMessages } from "./screens-dm-inbox.js";
export { showDmList } from "./screens-dm-list.js";

/** Carregador sob demanda da conversa de DM (`screens-dm-thread.js`, `screens-dm-draft.js` e `dm-thread-view.js`, fora do boot estático). */
export const dmThreadView = lazyModule(() => import("./screens-dm-thread.js"));

/**
 * Monta o fio de conversa com um par, carregando `screens-dm-thread.js` sob demanda.
 * Os módulos seguem no `SHELL_ASSETS`, então abrem offline depois da instalação.
 *
 * @param {unknown} peerAddress Endereço do par.
 * @returns {Promise<void>}
 */
export function showDmThread(peerAddress) {
  return dmThreadView.open((mod) => mod.showDmThread(peerAddress));
}

/**
 * Envia mensagem DM cifrada, carregando `screens-dm-thread.js` sob demanda caso ainda não esteja em memória.
 *
 * @param {string} user Rota de quem envia.
 * @param {unknown} peerAddress Endereço do par.
 * @param {unknown} peerDmPub Chave pública do par.
 * @returns {Promise<void>}
 */
export async function handleSendDmSubmit(user, peerAddress, peerDmPub) {
  try {
    const mod = await dmThreadView.load();
    return await mod.handleSendDmSubmit(user, peerAddress, peerDmPub);
  } catch {
    share.showToast("Não deu para carregar o envio de mensagens agora. Confira a conexão e tente de novo.", "error");
  }
}

/**
 * Nome para o aviso de mensagem nova: apelido do contato salvo, nome do perfil e, só sem nenhum, o código curto.
 *
 * @param {string} from Rota de quem escreveu.
 * @returns {string} Texto que identifica a pessoa.
 */
function incomingSenderLabel(from) {
  const saved = listContacts().find((c) => c.routeId === from)?.label;
  return saved || getAuthorDisplaySync(from) || `${from.slice(0, 8)}…`;
}

/**
 * Liga listeners globais de DM.
 *
 * @returns {void}
 */
export function initDmListeners() {
  peers.onDirectMessage(async (envelope) => {
    const user = await getActiveUser();
    if (!user || envelope.to !== user) return;
    try {
      const opened = await cryptoDm.openVerified(envelope, { expectedTo: user });
      const handled = await ingestDecryptedEnvelope(envelope, opened.text, opened);
      if (isUserBlocked(opened.from, envelope.to)) return; // conta bloqueada não avisa nem abre conversa
      if (handled === "contact_added" || !opened.from || !shouldAnnounceIncoming(handled)) return;
      const cur = parseRoute();
      if (cur.name === "dm-thread" && cur.address === opened.from) {
        showDmThread(opened.from);
      } else {
        share.showToast(`Nova mensagem de ${incomingSenderLabel(opened.from)}`);
      }
    } catch {
      // Chegou direto (sem cópia no relay): se não abrir, não conferir ou não gravar, ninguém mais tem esta mensagem.
      share.showToast("Chegou uma mensagem que não deu para abrir ou conferir. Peça para a pessoa mandar de novo.", "error");
    }
  });
}
