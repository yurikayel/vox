/**
 * @file ADR-032 §3.3 — HTML da tela da frase de recuperação (`#/frase`): aviso, palavras e conferência
 * de 3 palavras. Funções puras; quem liga os botões é `app/screens-phrase.js`.
 */

import { escapeHtml } from "../shared/html.js";
import { formatPhraseSentInEmailNotice } from "../email-kit.js";

/** Id do botão de convite da tela "Pronto"; `app/phrase-next-step.js` o liga. */
export const INVITE_BUTTON_ID = "btn-phrase-invite";

const WARNING =
  "Quem tiver estas palavras entra como você. Escreva no papel, guarde longe do celular e não fotografe.";

/**
 * Primeira etapa: o que é a frase e, se a conta estiver travada, o campo da Senha Soberana.
 * @param {{ needsPassphrase: boolean }} opts
 * @returns {string}
 */
export function renderPhraseIntroHtml({ needsPassphrase }) {
  const pass = needsPassphrase
    ? `<input type="password" id="phrase-pass" class="agora-inscription genesis-input" placeholder="Senha Soberana" autocomplete="current-password" aria-label="Senha Soberana" required />`
    : "";
  const emailNotice = formatPhraseSentInEmailNotice();
  const noticeHtml = emailNotice
    ? `<p class="phrase-warning phrase-in-email-notice" role="note">⚠️ ${escapeHtml(emailNotice)}</p>`
    : "";
  return `
    <section class="phrase-screen" id="phrase-screen">
      <h2>Frase de recuperação</h2>
      <p>São palavras que trazem esta conta de volta em qualquer aparelho, sem servidor, sem e-mail e sem empresa.</p>
      <p class="phrase-warning" role="note">${WARNING}</p>
      ${noticeHtml}
      <form id="form-phrase-show" class="genesis-inline-form genesis-inline-form--stack">
        ${pass}
        <button type="submit" class="agora-btn agora-btn--primary" id="btn-phrase-show">Mostrar minha frase</button>
      </form>
      <p id="phrase-error" class="oauth-enrich-error" role="alert" hidden></p>
      <p class="phrase-alt"><a href="#/guardioes">Prefiro guardiões</a> · <a href="#/backup">Prefiro senha e cofre</a></p>
    </section>`;
}

/**
 * Lista numerada das palavras da frase de recuperação.
 *
 * @param {string[]} words
 * @returns {string}
 */
function wordListHtml(words) {
  return `<ol class="phrase-words">${words.map((w) => `<li>${escapeHtml(w)}</li>`).join("")}</ol>`;
}

/**
 * Segunda etapa: as palavras (a única cópia no DOM) e os botões de imprimir o cartão e de conferir. O cartão de
 * impressão não existe aqui: `app/phrase-print.js` o cria no clique em "Imprimir cartão" e o remove ao terminar.
 * @param {{ words: string[], kind: "semente"|"chave" }} phrase
 * @returns {string}
 */
export function renderPhraseWordsHtml({ words, kind }) {
  const legacy =
    kind === "chave"
      ? `<p class="phrase-note">Esta conta é de antes da frase curta, por isso são ${words.length} palavras. Elas trazem a conta e os posts; as mensagens diretas antigas só voltam pelo backup com a Senha Soberana.</p>`
      : "";
  return `
    <h2>Sua frase (${words.length} palavras)</h2>
    <p class="phrase-warning" role="note">${WARNING}</p>
    ${wordListHtml(words)}
    ${legacy}
    <div class="phrase-actions">
      <button type="button" class="agora-btn" id="btn-phrase-print">Imprimir cartão</button>
      <button type="button" class="agora-btn agora-btn--primary" id="btn-phrase-written">Já guardei</button>
    </div>`;
}

/**
 * Terceira etapa: digitar de volta as palavras sorteadas.
 * @param {number[]} positions posições base 0
 * @returns {string}
 */
export function renderPhraseConfirmHtml(positions) {
  const fields = positions
    .map(
      (pos) => `<label class="phrase-confirm-field">Palavra nº ${pos + 1}
        <input type="text" class="genesis-input" data-phrase-pos="${pos}" autocomplete="off" autocapitalize="none" spellcheck="false" required />
      </label>`
    )
    .join("");
  return `
    <h2>Confira</h2>
    <p>Sem olhar a tela anterior, digite as palavras pedidas, pelo papel.</p>
    <form id="form-phrase-confirm" class="genesis-inline-form genesis-inline-form--stack">
      ${fields}
      <button type="submit" class="agora-btn agora-btn--primary">Confirmar</button>
      <button type="button" class="genesis-link" id="btn-phrase-back">Ver as palavras de novo</button>
    </form>
    <p id="phrase-error" class="oauth-enrich-error" role="alert" hidden></p>`;
}

/**
 * Fim: a frase passou a valer como saída. Em vez de só devolver ao feed, diz o próximo passo: chamar alguém do círculo
 * (o botão é ligado em `app/phrase-next-step.js`) ou ver as comunidades. A frase não aparece aqui.
 * @returns {string}
 */
export function renderPhraseDoneHtml() {
  return `
    <h2>Pronto: esta conta tem saída</h2>
    <p>Se você limpar o navegador ou perder o celular, escolha "Já tenho conta" e digite a frase.</p>
    <section class="phrase-next" aria-labelledby="phrase-next-title">
      <h3 id="phrase-next-title">Próximo passo: chame alguém do seu círculo</h3>
      <p>A Vox funciona com gente que você conhece. Mande o link para quem vai entrar com você.</p>
      <div class="phrase-actions">
        <button type="button" class="agora-btn agora-btn--primary" id="${INVITE_BUTTON_ID}">Copiar link de convite</button>
        <a class="agora-btn" href="#/communities">Ver comunidades</a>
      </div>
    </section>
    <p><a class="agora-btn agora-btn--ghost" href="#/">Voltar para a Ágora</a></p>`;
}
