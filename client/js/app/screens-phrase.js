/**
 * @file Fachada sob demanda (PM-01) para a tela `#/frase` (ADR-032 §3.3).
 * Mantém a pilha rara da frase de recuperação (`screens-phrase-view.js`, `phrase-print.js`
 * e `render/recovery-phrase.js`) fora do grafo estático de boot. A tela está entre as que abrem offline na 1ª vez
 * (`OFFLINE_LAZY_ROOTS`), então o precache a guarda; a carga segue por `import()`, que lembra só o sucesso.
 */
import { lazyModule } from "./lazy-module.js";

/** Implementação da tela `#/frase`: `import()` que lembra só o sucesso; na falha de carga mostra "Tentar de novo". */
export const phraseView = lazyModule(() => import("./screens-phrase-view.js"));

/**
 * Imprime o cartão da frase de recuperação sob demanda.
 *
 * @param {object} [opts] Opções do documento/janela.
 * @returns {Promise<boolean|void>} Se o diálogo de impressão foi disparado (nada quando a tela não carregou).
 */
export function printCard(opts) {
  return phraseView.open((view) => view.printCard(opts));
}

/**
 * Abre a tela da frase de recuperação da conta ativa sob demanda.
 *
 * @returns {Promise<void>}
 */
export function showRecoveryPhrase() {
  return phraseView.open((view) => view.showRecoveryPhrase());
}
