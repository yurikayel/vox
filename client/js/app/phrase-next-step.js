/**
 * @file Último passo da primeira vez: na tela "Pronto: esta conta tem saída", o botão "Copiar link de convite" leva a
 * pessoa a chamar alguém do círculo, que é o que falta para a Vox servir para alguma coisa.
 *
 * Usa o convite que já existe (`share.shareConnect` com `invite: true`, o mesmo do Perfil). Nada aqui lê, mostra ou
 * envia a frase de recuperação: o link leva só a chave pública da conta e o token do convite.
 * Os ganchos entram por parâmetro para o teste rodar sem navegador.
 *
 * @module app/phrase-next-step
 */

import { INVITE_BUTTON_ID } from "../render/recovery-phrase.js";

export { INVITE_BUTTON_ID };

/** Aviso quando não dá para montar o convite aqui; o Perfil tem os mesmos botões. */
const INVITE_UNAVAILABLE = "Não deu para montar o convite agora. Tente pelo Perfil, em \"Copiar link de conexão\".";

/**
 * Liga o botão de convite da tela "Pronto". Durante o envio o botão fica desativado, e volta ao fim, com ou sem erro.
 *
 * @param {object} deps Ganchos.
 * @param {Pick<Document, "getElementById">} deps.doc Documento onde está o botão.
 * @param {() => Promise<string>} deps.getUser Chave (rota) da conta ativa; vazio quando não há conta.
 * @param {() => string} deps.getName Nome de exibição da conta, para a mensagem do convite.
 * @param {(opts: {routeId: string, displayName: string, invite: boolean}) => Promise<boolean>} deps.shareConnect Compartilha ou copia o link.
 * @param {(message: string, kind?: string) => void} deps.notify Mostra um aviso curto.
 * @returns {boolean} `true` se o botão existia e foi ligado.
 */
export function bindPhraseNextStep({ doc, getUser, getName, shareConnect, notify }) {
  const button = doc?.getElementById?.(INVITE_BUTTON_ID);
  if (!button) return false;
  button.addEventListener("click", async () => {
    button.disabled = true;
    try {
      const routeId = await getUser();
      if (!routeId) return notify(INVITE_UNAVAILABLE, "error");
      await shareConnect({ routeId, displayName: getName() || "", invite: true });
    } catch {
      notify(INVITE_UNAVAILABLE, "error");
    } finally {
      button.disabled = false;
    }
  });
  return true;
}
