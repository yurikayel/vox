/**
 * @file Envio do formulário "Novo item" da mochila da ficha (nome, quantidade, peso e armadura opcional).
 * @module dungeon/item-form-actions
 */

import { mutateSheetInventory } from "./dungeon-persistence.js";

/** Aviso do formulário de item enviado sem nome. */
const MISSING_NAME_NOTICE = "Digite o nome do item.";

/** Valor aparado de um campo do formulário; `fallback` quando o campo não existe. */
function fieldValue(form, selector, fallback = "") {
  return String(form?.querySelector?.(selector)?.value ?? fallback).trim();
}

/** Campo opcional Armadura: tipo e CA digitados pelo jogador; vazio vira `null`. */
function armorFromForm(form) {
  const kind = fieldValue(form, "[name=itemArmorKind]");
  const ac = Number(fieldValue(form, "[name=itemArmorAc]"));
  return kind && Number.isFinite(ac) ? { kind, ac } : null;
}

/**
 * Envio do formulário de item da mochila. Sem nome não inclui nada: avisa no mesmo lugar do formulário de ação
 * (`rollError`) e apaga o aviso da operação anterior, para a tela não dizer duas coisas. Com nome, o erro anterior sai.
 * @param {object} state Estado da sessão.
 * @param {HTMLFormElement|object} form Formulário.
 * @param {{ viewOpts: object, settle: (p: Promise<any>, o?: object) => any }} ctx Contexto de redraw.
 * @returns {Promise<any>} Promessa de liquidação (redesenha a tela).
 */
export function submitAddItem(state, form, ctx) {
  const label = fieldValue(form, "[name=itemLabel]");
  if (!label) {
    state.campaignNotice = "";
    state.rollError = MISSING_NAME_NOTICE;
    return ctx.settle(Promise.resolve());
  }
  state.rollError = "";
  const qty = Math.max(1, Math.trunc(Number(fieldValue(form, "[name=itemQty]", "1")) || 1));
  const weightLb = Math.max(0, Number(fieldValue(form, "[name=itemWeight]", "0.5")) || 0);
  const armor = armorFromForm(form);
  return ctx.settle(mutateSheetInventory(state, "add", { label, qty, weightLb, ...(armor ? { armor } : {}) }, ctx.viewOpts.store));
}
