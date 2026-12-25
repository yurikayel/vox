/**
 * @file Deixa o aparelho de teste com a entrada completa (pacto aceito e 18+ confirmado): sem isso o cartão público, o anúncio
 * ao servidor de encontro e o envio ao servidor de memória não levam o nome (a entrada ainda não terminou).
 */
import { confirmAdult } from "../../client/js/age-gate.js";

/**
 * Marca pacto aceito e idade adulta no armazenamento local do teste.
 * @returns {void}
 */
export function entradaCompleta() {
  globalThis.localStorage.setItem("vox-pact-accepted", "true");
  confirmAdult();
}
