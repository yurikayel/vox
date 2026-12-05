/**
 * @file Apoio do vínculo parental na tela do adolescente: aviso de validade e saída do vínculo.
 * A saída é só local: apaga o vínculo neste aparelho e não emite aviso, mensagem nem evento ao responsável (E3).
 */
import { accessState, readTier, minorsFlag, unlinkGuardian } from "./age-gate.js";

const DAY_MS = 24 * 3600 * 1000;
/** Dias antes do fim em que o aviso aparece. @type {number} */
export const WARN_DAYS = 14;
/** Dias antes do fim em que o aviso fica urgente. @type {number} */
export const URGENT_DAYS = 3;

/**
 * Aviso de validade do vínculo: nada acima de 14 dias; "aviso" a ≤14; "urgente" a ≤3.
 * @param {{storage?: Storage|null, now?: number, minorsEnabled?: boolean}} [opts] Armazenamento, instante e chave de ligação.
 * @returns {{daysLeft: number, level: "aviso"|"urgente"}|null} `null` sem vínculo válido ou longe do fim.
 */
export function linkExpiryNotice({ storage = globalThis.localStorage, now = Date.now(), minorsEnabled = minorsFlag() } = {}) {
  if (accessState({ storage, now, minorsEnabled }) !== "vinculado") return null;
  const daysLeft = Math.ceil((Number(readTier(storage, minorsEnabled).link.expiresAt) - now) / DAY_MS);
  if (daysLeft > WARN_DAYS) return null;
  return { daysLeft, level: daysLeft <= URGENT_DAYS ? "urgente" : "aviso" };
}

/**
 * O adolescente sai do vínculo agora, sem confirmação do responsável e sem avisá-lo. Só mexe neste aparelho.
 * @param {{storage?: Storage|null, minorsEnabled?: boolean}} [opts] Armazenamento e chave de ligação.
 * @returns {void}
 */
export function leaveGuardianLink({ storage = globalThis.localStorage, minorsEnabled = minorsFlag() } = {}) {
  unlinkGuardian(storage, minorsEnabled);
}
