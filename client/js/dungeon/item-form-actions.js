/**
 * @file Envio do formulário "Novo item" da mochila da ficha (nome, quantidade, peso e armadura opcional) e o erro de nome
 * que aparece sob o campo, ligado a ele por `aria-describedby`/`aria-invalid`.
 * @module dungeon/item-form-actions
 */

import { mutateSheetInventory } from "./dungeon-persistence.js";
import { KG_PER_LB } from "./vtt-inventory.js";
import { valOf } from "./dungeon-form-values.js";
import { ITEM_ERROR_ID } from "./screen-sheet-inventory.js";

/** Erro do formulário de item enviado sem nome. */
const MISSING_NAME_ERROR = "Digite o nome do item.";

/** Campo opcional Armadura: tipo e CA digitados pelo jogador; vazio vira `null`. */
function armorFromForm(form) {
  const kind = valOf(form, "[name=itemArmorKind]");
  const ac = Number(valOf(form, "[name=itemArmorAc]"));
  return kind && Number.isFinite(ac) ? { kind, ac } : null;
}

/**
 * Envio do formulário de item da mochila. Sem nome não inclui nada: guarda o erro para aparecer sob o campo (o foco fica
 * nele) e apaga o aviso da operação anterior, para a tela não dizer duas coisas. Com nome, o erro sai.
 * @param {object} state Estado da sessão.
 * @param {HTMLFormElement|object} form Formulário.
 * @param {{ viewOpts: object, settle: (p: Promise<any>, o?: object) => any }} ctx Contexto de redraw.
 * @returns {Promise<any>} Promessa de liquidação (redesenha a tela).
 */
export function submitAddItem(state, form, ctx) {
  const label = valOf(form, "[name=itemLabel]");
  if (!label) {
    state.campaignNotice = "";
    state.itemFormError = MISSING_NAME_ERROR;
    return ctx.settle(Promise.resolve());
  }
  state.itemFormError = "";
  const qty = Math.max(1, Math.trunc(Number(valOf(form, "[name=itemQty]", "1")) || 1));
  // O campo pede quilos (a mochila mostra kg); o inventário guarda libras.
  const weightLb = Math.max(0, Number(valOf(form, "[name=itemWeight]", "0.2")) || 0) / KG_PER_LB;
  const armor = armorFromForm(form);
  return ctx.settle(mutateSheetInventory(state, "add", { label, qty, weightLb, ...(armor ? { armor } : {}) }, ctx.viewOpts.store));
}

/**
 * Digitar no campo de nome tira o erro: some da sessão, do parágrafo e dos atributos do campo, sem redesenhar a tela
 * (o texto e o foco ficam onde estão).
 * @param {object} state Estado da sessão.
 * @param {HTMLInputElement|object} input Campo de nome do item.
 * @returns {void}
 */
export function clearItemFormError(state, input) {
  if (!state.itemFormError) return;
  state.itemFormError = "";
  input.removeAttribute?.("aria-invalid");
  input.removeAttribute?.("aria-describedby");
  input.closest?.("form")?.querySelector?.(`#${ITEM_ERROR_ID}`)?.remove?.();
}
