/**
 * @file Código de pareamento do vínculo parental: pedido, vínculo e aviso viram texto curto, dividido em quadros de QR.
 * O quadro vai dentro de uma URL do Vox (`#/vinculo?q=i.n.dados`) para caber no gerador de QR existente (até 321 bytes).
 */

/** Tamanho de dados por quadro, em caracteres. @type {number} */
export const FRAME_SIZE = 180;
/** Teto do código inteiro, em caracteres (corta lixo antes de decodificar). @type {number} */
export const MAX_CODE_CHARS = 4000;

/**
 * Objeto -> texto base64url.
 * @param {object} obj Pedido, vínculo ou aviso.
 * @returns {string}
 */
export function encodeCode(obj) {
  const bytes = new TextEncoder().encode(JSON.stringify(obj));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/**
 * Texto base64url -> objeto, ou `null` se inválido ou grande demais.
 * @param {string} code Código recebido.
 * @returns {object|null}
 */
export function decodeCode(code) {
  const text = String(code || "").trim();
  if (!text || text.length > MAX_CODE_CHARS || /[^A-Za-z0-9_-]/.test(text)) return null;
  try {
    const bin = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
    return JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))));
  } catch {
    return null;
  }
}

/**
 * Divide o código em quadros `i.n.dados`.
 * @param {string} code Código inteiro.
 * @returns {string[]}
 */
export function toFrames(code) {
  const n = Math.max(1, Math.ceil(code.length / FRAME_SIZE));
  return Array.from({ length: n }, (_, i) => `${i + 1}.${n}.${code.slice(i * FRAME_SIZE, (i + 1) * FRAME_SIZE)}`);
}

/**
 * Lê um quadro, de URL (`...?q=i.n.dados`) ou do texto puro.
 * @param {string} text Conteúdo lido do QR ou digitado.
 * @returns {{i: number, n: number, data: string}|null}
 */
export function parseFrame(text) {
  const raw = String(text || "").trim();
  const m = /(?:[?&]q=)?(\d{1,2})\.(\d{1,2})\.([A-Za-z0-9_-]+)$/.exec(raw);
  const [i, n] = [Number(m?.[1]), Number(m?.[2])];
  return m && i >= 1 && i <= n && n <= 12 ? { i, n, data: m[3] } : null;
}

/**
 * Junta quadros até completar. Aceita fora de ordem e repetidos.
 * @param {Map<number, string>} parts Quadros já lidos (muda in loco).
 * @param {string} text Quadro novo.
 * @returns {{done: boolean, code?: string, have: number, total: number}|null} `null` se o quadro é inválido.
 */
export function collectFrame(parts, text) {
  const f = parseFrame(text);
  if (!f) return null;
  parts.set(f.i, f.data);
  parts.set(0, String(f.n));
  const have = parts.size - 1;
  if (have < f.n) return { done: false, have, total: f.n };
  return { done: true, have, total: f.n, code: Array.from({ length: f.n }, (_, k) => parts.get(k + 1)).join("") };
}

/**
 * URL do Vox que carrega um quadro (vai para o QR).
 * @param {string} origin Origem do app.
 * @param {string} frame Quadro `i.n.dados`.
 * @returns {string}
 */
export function frameUrl(origin, frame) {
  return `${origin}/#/vinculo?q=${frame}`;
}
