/**
 * @file Fluxo do vínculo parental (presencial, por QR ou código): pedido do adolescente, aprovação do responsável,
 * aceite, revogação e saída do vínculo. Sem rede: tudo fica nos dois aparelhos. Spec: política 13+ §2.
 */
import * as age from "../age-gate.js";
import { leaveGuardianLink } from "../age-link-notice.js";
import { ISSUED_STORAGE_KEY, readAccountList, writeAccountList } from "../age-guardian-store.js";
import { encodeCode, decodeCode, toFrames, collectFrame, frameUrl } from "../age-link-code.js";
import { encodeVoxUrl, modulesToSvg } from "../qr-url.js";
import { signPayload, verifyPayload } from "../identity/index.js";

/** Base da chave dos vínculos emitidos; cada conta de responsável tem a sua (`<base>:<routeId>`). @type {string} */
export const ISSUED_KEY = ISSUED_STORAGE_KEY;
const MAX_ISSUED = 5;

/**
 * QR de um quadro do código de pareamento, como SVG.
 * @param {string} frame Quadro `i.n.dados`.
 * @returns {string}
 */
export function frameQrSvg(frame) {
  return modulesToSvg(encodeVoxUrl(frameUrl(location.origin, frame)).modules);
}

/**
 * Vínculos emitidos pela conta do responsável (lista pequena; lixo vira lista vazia). Outra conta do aparelho não os vê.
 * @param {string} guardianRouteId Conta ativa do responsável; vazia devolve lista vazia.
 * @param {Storage|null} [storage=globalThis.localStorage] Armazenamento local.
 * @returns {object[]}
 */
export function listIssued(guardianRouteId, storage = globalThis.localStorage) {
  return readAccountList(ISSUED_KEY, guardianRouteId, storage).filter((l) => l.minorRouteId && l.nonce && l.guardianRouteId === guardianRouteId);
}

/**
 * Pedido do adolescente: gera o pedido (5 min) e devolve os quadros para o QR.
 * @param {string} routeId Conta do adolescente.
 * @returns {string[]|null} Quadros, ou `null` fora da faixa 13-17.
 */
export function startMinorRequest(routeId) {
  const request = age.createGuardianRequest(routeId);
  return request ? toFrames(encodeCode(request)) : null;
}

/**
 * Responsável lê o pedido do adolescente (código ou quadros já juntos).
 * @param {string} code Código do pedido.
 * @param {number} [now=Date.now()] Instante atual, em ms.
 * @returns {object|null} Pedido válido na forma e dentro dos 5 minutos, ou `null`.
 */
export function readRequestCode(code, now = Date.now()) {
  const r = decodeCode(code);
  const fresh = Number.isFinite(r?.createdAt) && now - r.createdAt >= 0 && now - r.createdAt <= age.REQUEST_TTL_MS;
  return r?.type === "guardian_age_request" && r.minorRouteId && r.nonce && fresh ? r : null;
}

/**
 * Responsável aprova: assina o vínculo, guarda o registro do que emitiu e devolve os quadros da resposta.
 * @param {object} request Pedido lido.
 * @param {{guardianRouteId: string, storage?: Storage|null}} ctx Conta do responsável e armazenamento.
 * @returns {Promise<string[]|null>} Quadros, ou `null` se o aparelho não é 18+ ou o pedido não vale.
 */
export async function approveRequest(request, { guardianRouteId, storage = globalThis.localStorage }) {
  const issued = listIssued(guardianRouteId, storage).filter((l) => l.minorRouteId !== request.minorRouteId);
  if (!guardianRouteId || issued.length >= MAX_ISSUED) return null;
  const link = await age.issueGuardianLink(request, { sign: signPayload, guardianRouteId, storage });
  if (!link) return null;
  writeAccountList(ISSUED_KEY, guardianRouteId, [...issued, { minorRouteId: link.minorRouteId, nonce: link.nonce, expiresAt: link.expiresAt, guardianRouteId }], storage);
  return toFrames(encodeCode(link));
}

/**
 * Responsável encerra um vínculo que emitiu: gera o aviso assinado para levar ao aparelho do adolescente.
 * @param {string} minorRouteId Conta do adolescente.
 * @param {{guardianRouteId: string, storage?: Storage|null}} ctx Conta do responsável e armazenamento.
 * @returns {Promise<string[]|null>} Quadros do aviso, ou `null` se esta conta não emitiu vínculo para ela.
 */
export async function revokeIssued(minorRouteId, { guardianRouteId, storage = globalThis.localStorage }) {
  const item = listIssued(guardianRouteId, storage).find((l) => l.minorRouteId === minorRouteId);
  if (!item) return null;
  const notice = await age.issueGuardianRevoke({ ...item, guardianRouteId }, signPayload);
  writeAccountList(ISSUED_KEY, guardianRouteId, listIssued(guardianRouteId, storage).filter((l) => l.nonce !== item.nonce), storage);
  return toFrames(encodeCode(notice));
}

/**
 * Adolescente aplica o que o responsável levou: vínculo novo ou aviso de revogação.
 * @param {string} code Código completo lido.
 * @param {string} minorRouteId Conta local do adolescente.
 * @returns {Promise<"vinculado"|"revogado"|"recusado">}
 */
export async function applyReturnCode(code, minorRouteId) {
  const obj = decodeCode(code);
  if (obj?.type === age.LINK_TYPE) return (await age.acceptGuardianLink(obj, { verify: verifyPayload, minorRouteId })) ? "vinculado" : "recusado";
  if (obj?.type === age.REVOKE_TYPE) return (await age.applyGuardianRevoke(obj, { verify: verifyPayload })) ? "revogado" : "recusado";
  return "recusado";
}

/**
 * Sair do vínculo (E3): local, imediato, sem aviso ao responsável.
 * @returns {void}
 */
export function leaveNow() {
  leaveGuardianLink();
}

export { collectFrame };
