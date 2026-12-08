/**
 * @file Liga a vitrine de boas-vindas à Praça: decide se o cartão aparece e o que cada porta faz.
 *
 * O cartão só aparece na aba "Para você", para quem ainda não entrou e não o dispensou. As portas reaproveitam o fluxo
 * de entrada que já existe (`openEntryAt`: abre o modal de entrada já em "Criar conta" ou em "Já tenho conta"; o pacto
 * de idade vem depois, como sempre). "Continuar sem conta" só dispensa o cartão: não cria conta, chave nem nada além da marca de dispensa.
 * Nada aqui bloqueia a leitura nem os links diretos: o cartão só é desenhado na Praça.
 * Carregado por `import()` a partir de `screens-home.js`, para não crescer o grafo de boot.
 *
 * @module app/home-vitrine
 * @see render/vitrine-entrada.js
 */

import { VITRINE_ACOES, VITRINE_ID, dispensarVitrine, isVitrineDispensada, renderVitrineEntradaHtml } from "../render/vitrine-entrada.js";

/** Rota que restaura conta quando o modal de entrada não abre (aparelho em outro passo do pacto). */
const SYNC_HASH = "#/sync";

/**
 * Lê as funções reais da entrada. Import tardio: `onboarding.js` já está carregado no boot e importa a Praça.
 *
 * @returns {Promise<{hasEntered: () => boolean, openEntryAt: (step: string) => boolean}>} Ganchos da entrada.
 */
async function realEntryHooks() {
  const onboarding = await import("./onboarding.js");
  return { hasEntered: onboarding.hasFullEntry, openEntryAt: onboarding.openEntryAt };
}

/**
 * Prepara a vitrine da Praça: devolve o HTML e o ligador, ou `null` quando o cartão não deve aparecer.
 * Qualquer falha ao carregar ou ler o estado vira "sem cartão", nunca erro na tela.
 *
 * @param {object} [options={}] Opções.
 * @param {string} [options.activeFeed="for-you"] Aba ativa da Praça; só "for-you" mostra o cartão.
 * @param {Storage|null} [options.storage=globalThis.localStorage] Onde fica a dispensa.
 * @param {{hasEntered: () => boolean, openEntryAt: (step: string) => boolean}|null} [options.hooks=null] Ganchos injetáveis; `null` usa os reais.
 * @returns {Promise<{html: string, bind: (doc?: Document) => void}|null>} Cartão pronto, ou `null`.
 */
export async function prepareHomeVitrine({ activeFeed = "for-you", storage = globalThis.localStorage, hooks = null } = {}) {
  if (activeFeed !== "for-you" || isVitrineDispensada(storage)) return null;
  try {
    const entry = hooks || (await realEntryHooks());
    if (entry.hasEntered()) return null;
    return { html: renderVitrineEntradaHtml(), bind: (doc = globalThis.document) => bindVitrine(doc, { storage, openEntryAt: entry.openEntryAt }) };
  } catch {
    return null;
  }
}

/**
 * Tira o cartão da tela e devolve o foco à barra de feeds, para o teclado não se perder.
 *
 * @param {Document} doc Documento da página.
 * @returns {void}
 */
function removeVitrine(doc) {
  doc.getElementById(VITRINE_ID)?.remove();
  doc.querySelector(".sv-feedbar a, .sv-feedbar button")?.focus?.({ preventScroll: true });
}

/**
 * Liga os três botões do cartão.
 *
 * @param {Document} doc Documento da página.
 * @param {{storage: Storage|null, openEntryAt: (step: string) => boolean}} deps Armazenamento e abertura da entrada num passo.
 * @returns {void}
 */
export function bindVitrine(doc, { storage, openEntryAt }) {
  const card = doc?.getElementById?.(VITRINE_ID);
  if (!card) return;
  card.addEventListener("click", (e) => {
    const action = e.target?.closest?.("[data-vitrine]")?.dataset?.vitrine;
    if (action === VITRINE_ACOES.CRIAR) openEntryAt("entry");
    else if (action === VITRINE_ACOES.TENHO && !openEntryAt("have")) globalThis.location.hash = SYNC_HASH; // sem o painel de volta, restaura em #/sync
    else if (action === VITRINE_ACOES.CONTINUAR) {
      dispensarVitrine(storage);
      removeVitrine(doc);
    }
  });
}
