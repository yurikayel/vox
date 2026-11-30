/**
 * @file Leitura de campos dos formulários da Mesa e da Ficha (valor aparado, com padrão quando o campo não existe).
 * @module dungeon/dungeon-form-values
 */

/**
 * Valor aparado de um campo do formulário.
 * @param {HTMLFormElement|object|null|undefined} form Formulário (ou objeto com `querySelector`).
 * @param {string} sel Seletor do campo.
 * @param {string} [fallback=""] Valor quando o campo não existe.
 * @returns {string}
 */
export function valOf(form, sel, fallback = "") {
  return String(form?.querySelector?.(sel)?.value ?? fallback).trim();
}
