/**
 * @file Ficha inteira gravada por `SHEET_UPSERT` por cima da que o estado já tem. O celular do dono grava a ficha
 * inteira a partir da cópia que tem na tela (teste contra a morte, Dado de Vida, descansos, Exaustão, favoritos,
 * nome e atributos); se a op do Mestre ainda não chegou lá, a cópia é de antes dela. Para o dano, a cura e a condição
 * que o Mestre gravou não sumirem:
 * - o `delta_ledger` gravado pelo jogador junta as entradas que a ficha atual já tinha (por `op_id`), porque o histórico
 *   de PV só cresce; o do Mestre substitui, como antes (a importação do Obsidian regrava os PV de propósito);
 * - as condições da lista do sistema (`system_choices.conditions`) ficam as da ficha atual, porque só
 *   `SHEET_CONDITION_SET` as muda (`vtt-sheet-condition.js`).
 * Quem chega primeiro não importa: a op do Mestre aplicada depois do `SHEET_UPSERT` também entra.
 * @module dungeon/vtt-sheet-upsert
 */

/** Histórico gravado mais as entradas da ficha atual que ele não tem, sem repetir `op_id`. */
function joinedLedger(currentLedger, incomingLedger) {
  const incoming = Array.isArray(incomingLedger) ? incomingLedger : [];
  const known = new Set(incoming.map((op) => op?.op_id));
  const missing = (Array.isArray(currentLedger) ? currentLedger : []).filter((op) => op?.op_id && !known.has(op.op_id));
  return [...incoming, ...missing];
}

/**
 * Ficha a guardar depois de um `SHEET_UPSERT`: a enviada, sem perder o histórico de PV nem as condições que a ficha
 * atual já tem. Sem ficha atual (ficha nova), fica a enviada.
 * @param {object|null|undefined} current Ficha que o estado tem agora.
 * @param {object} incoming Ficha enviada na op (já com `sheet_meta`).
 * @param {{isGm: boolean}} writer Se quem grava é o Mestre.
 * @returns {object} Ficha a guardar.
 */
export function sheetAfterUpsert(current, incoming, writer) {
  if (!current || typeof current !== "object") return incoming;
  const out = writer.isGm ? { ...incoming } : { ...incoming, delta_ledger: joinedLedger(current.delta_ledger, incoming.delta_ledger) };
  const conditions = current.system_choices?.conditions;
  if (!Array.isArray(conditions)) return out;
  return { ...out, system_choices: { ...out.system_choices, conditions: [...conditions] } };
}
