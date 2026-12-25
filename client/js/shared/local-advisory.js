/**
 * @file Aviso local preventivo (v0): heurísticas síncronas, puras e estritamente consultivas
 * executadas apenas na memória do dispositivo antes de assinar ou enviar um rascunho.
 *
 * Invariantes:
 * - 100% offline, sem chamadas de rede, sem ML e sem WebAssembly.
 * - Nunca bloqueia publicação (`advisoryOnly: true`, `blocksPublish: false`).
 * - Nunca altera nem reescreve o texto da pessoa.
 *
 * @module shared/local-advisory
 */

import { validateCpfDigits } from "../pix-key.js";
import { escapeHtml } from "./html.js";

const CPF_RE = /(?:^|\D)(\d{3})([.\s]?)(\d{3})[.\s]?(\d{3})(-?)\s?(\d{2})(?!\d)/g;
const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/;
/** Miolo do número: celular, com o 9 junto ou separado, e fixo. O traço pode ter espaço em volta ou ser o travessão curto. */
const SPLIT = String.raw`\s?[.–-]?\s?\d{4}(?![.–-]?\d)`;
const MOBILE = String.raw`9[\s.-]?\d{4}${SPLIT}`;
const LANDLINE = String.raw`[2-5]\d{3}${SPLIT}`;
/** "2025-2026" depois de "(21)" é período, não fixo. */
const NOT_YEARS = String.raw`(?!(?:19|20)\d{2}\s?[.–-]\s?(?:19|20)\d{2})`;
/** Formas de telefone; o DDD é o primeiro grupo. Sem marca nenhuma, só celular: datas, atas e processos têm a forma de um fixo. */
const PHONE_RES = [
  String.raw`\+55[\s.-]*\(?0?(\d{2})\)?[\s.-]*(?:${MOBILE}|${LANDLINE})`,
  String.raw`\(0?(\d{2})\)?[\s.-]*(?:${MOBILE}|${NOT_YEARS}${LANDLINE})`,
  String.raw`(?:^|\D)(?:55\s?|0)?(\d{2})[\s.-]*${MOBILE}`,
].map((source) => new RegExp(source, "g"));
/** Link de conversa: traz o telefone de quem recebe. */
const CHAT_LINK_RE = /(?:wa\.me\/|whatsapp\.com\/send\/?\?(?:\S*&)?phone=)(?:\+|%2B)?55(\d{2})(?:9\d{8}|[2-5]\d{7})(?!\d)/gi;
/** Endereço, com ou sem `https://`: número dentro dele é código, não telefone nem CPF. */
const ADDRESS_RE = /https?:\/\/\S+|\b(?:[\w-]+\.)+[a-z]{2,}[/?]\S*/gi;
/** DDDs em uso no Brasil. */
const DDDS = new Set((
  "11 12 13 14 15 16 17 18 19 21 22 24 27 28 31 32 33 34 35 37 38 41 42 43 44 45 46 47 48 49 51 53 54 55 61 62 63 64 65 66 67 68 69 " +
  "71 73 74 75 77 79 81 82 83 84 85 86 87 88 89 91 92 93 94 95 96 97 98 99"
).split(" "));

const URL_RE = /\bhttps?:\/\/[^\s<>"')]+/gi;
const BARE_SHORTENER_RE =
  /(?:^|[\s(])((?:bit\.ly|tinyurl\.com|t\.co|is\.gd|ow\.ly|buff\.ly|cutt\.ly|rb\.gy|shorturl\.at|encurtador\.com\.br)\/[^\s<>"')]+)/gi;

const SHORTENER_HOSTS = new Set([
  "bit.ly",
  "tinyurl.com",
  "t.co",
  "is.gd",
  "ow.ly",
  "buff.ly",
  "cutt.ly",
  "rb.gy",
  "shorturl.at",
  "encurtador.com.br",
]);

const CAPS_MIN_LETTERS = 24;
const CAPS_MIN_RATIO = 0.8;

/**
 * Indica se um hostname aponta para loopback local (isento do alerta de `http://`).
 * @param {string} hostname Hostname extraído de uma URL.
 * @returns {boolean} `true` para `localhost`, `*.localhost`, `127.x.x.x` ou `::1`.
 */
function isLoopbackHost(hostname) {
  const host = String(hostname || "").toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost")) return true;
  if (host === "::1" || host === "[::1]") return true;
  return /^127(?:\.\d{1,3}){3}$/.test(host);
}

/**
 * Procura um CPF: com pontos e traço basta a forma; sem eles, só se os dígitos verificadores conferem.
 * @param {string} text Rascunho do usuário.
 * @returns {boolean}
 */
function hasCpf(text) {
  return [...text.matchAll(CPF_RE)].some(([, a, dot, b, c, dash, d]) => (dot === "." && dash === "-") || validateCpfDigits(a + b + c + d));
}

/**
 * Procura um telefone com DDD em uso: em link de conversa, ou escrito fora de qualquer endereço.
 * @param {string} text Rascunho do usuário.
 * @param {string} prose O mesmo texto, sem os endereços.
 * @returns {boolean}
 */
function hasPhone(text, prose) {
  const hasDdd = (where, re) => [...where.matchAll(re)].some((m) => DDDS.has(m[1]));
  return hasDdd(text, CHAT_LINK_RE) || PHONE_RES.some((re) => hasDdd(prose, re));
}

/**
 * Detecta sinais locais de exposição acidental de dados pessoais (CPF, e-mail ou telefone BR).
 * @param {string} text Rascunho do usuário.
 * @returns {object|null} Aviso ou `null` quando nada foi detectado.
 */
function detectPiiExposure(text) {
  const kinds = [];
  const prose = text.replace(ADDRESS_RE, " ");
  if (hasCpf(prose)) kinds.push("CPF");
  if (EMAIL_RE.test(text)) kinds.push("e-mail");
  if (hasPhone(text, prose)) kinds.push("telefone");
  if (!kinds.length) return null;
  const found = kinds.map((kind) => `um ${kind}`).join(", ").replace(/, ([^,]*)$/, " e $1");
  return { code: "pii-exposure", stops: true, text: `Seu texto parece ter ${found}. Quem ler vai poder ver.`, kinds };
}

/**
 * Inspeciona URLs com esquema (`http://` / `https://`) em busca de encurtadores ou HTTP não-loopback.
 * @param {string} text Rascunho do usuário.
 * @returns {{ hasShortener: boolean, hasInsecureHttp: boolean }} Sinais encontrados.
 */
function scanExplicitUrls(text) {
  let hasShortener = false;
  let hasInsecureHttp = false;
  const matches = text.match(URL_RE) || [];
  for (const raw of matches) {
    try {
      const parsed = new URL(raw);
      const host = parsed.hostname.toLowerCase();
      if (SHORTENER_HOSTS.has(host)) hasShortener = true;
      if (parsed.protocol === "http:" && !isLoopbackHost(host)) hasInsecureHttp = true;
    } catch {
      // URL malformada é ignorada sem lançar erro.
    }
  }
  return { hasShortener, hasInsecureHttp };
}

/**
 * Detecta links encurtadores (com ou sem protocolo), que param o envio, ou URLs `http://` não-loopback, que só viram nota.
 * @param {string} text Rascunho do usuário.
 * @returns {object[]} Avisos encontrados.
 */
function detectOpaqueOrInsecureLinks(text) {
  const { hasShortener, hasInsecureHttp } = scanExplicitUrls(text);
  const found = [];
  if (hasShortener || text.search(BARE_SHORTENER_RE) >= 0) {
    found.push({ code: "shortened-link", stops: true, text: "Seu texto tem um link encurtado. Quem ler não sabe para onde ele leva: se puder, use o link completo." });
  }
  if (hasInsecureHttp) {
    found.push({ code: "insecure-link", stops: false, text: "Um link do seu texto começa com http://, e não com https://. Quem abrir fica menos protegido." });
  }
  return found;
}

/**
 * Detecta texto extenso escrito majoritariamente em CAIXA ALTA agressiva.
 * @param {string} text Rascunho do usuário.
 * @returns {object|null} Aviso consultivo ou `null` quando abaixo do limiar.
 */
function detectAggressiveCaps(text) {
  const letters = text.match(/\p{L}/gu) || [];
  if (letters.length < CAPS_MIN_LETTERS) return null;
  let upperCount = 0;
  for (const ch of letters) {
    if (/\p{Lu}/u.test(ch)) upperCount += 1;
  }
  const ratio = upperCount / letters.length;
  if (ratio < CAPS_MIN_RATIO) return null;
  return {
    code: "aggressive-caps",
    stops: false,
    text: "Seu texto está quase todo em letras maiúsculas. Muita gente lê isso como grito.",
    ratio: Number(ratio.toFixed(2)),
  };
}

/**
 * Analisa localmente um rascunho antes de assinar ou publicar, retornando apenas avisos consultivos.
 * Nunca bloqueia a publicação (`advisoryOnly: true`, `blocksPublish: false`) nem faz chamadas remotas.
 * @param {string} text Texto do rascunho a inspecionar localmente.
 * @returns {{ advisoryOnly: true, blocksPublish: false, hasWarnings: boolean, stops: boolean, warnings: object[] }}
 * Resultado da inspeção; `stops` diz se algum aviso merece um toque a mais antes de publicar.
 */
export function analyzePrePublishAdvisory(text) {
  const normalized = typeof text === "string" ? text : "";
  const warnings = [
    detectPiiExposure(normalized),
    ...detectOpaqueOrInsecureLinks(normalized),
    detectAggressiveCaps(normalized),
  ].filter(Boolean);

  return {
    advisoryOnly: true,
    blocksPublish: false,
    hasWarnings: warnings.length > 0,
    stops: warnings.some((w) => w.stops),
    warnings,
  };
}

/**
 * Desenha o aviso: a primeira frase em destaque, as outras como notas, e os botões para revisar ou publicar assim mesmo.
 * @param {{ warnings?: Array<{ code?: string, text?: string }> }|null} result Resultado de `analyzePrePublishAdvisory`.
 * @returns {string} HTML com os textos escapados (`role="status"`), ou vazio quando não há avisos.
 */
export function renderLocalAdvisoryBanner(result) {
  if (!Array.isArray(result?.warnings) || result.warnings.length === 0) return "";
  const [first, ...notes] = result.warnings.map((w) => ({ code: escapeHtml(w?.code || "advisory"), text: escapeHtml(w?.text || "") }));
  const items = notes.map((n) => `<li data-advisory-code="${n.code}">${n.text}</li>`).join("");
  return [
    `<aside class="vox-local-advisory" role="status" aria-live="polite" data-advisory-only="true">`,
    `<p class="vox-local-advisory-heading" data-advisory-code="${first.code}">${first.text}</p>`,
    items && `<ul class="vox-local-advisory-list">${items}</ul>`,
    `<div class="vox-local-advisory-actions">`,
    `<button type="button" class="vox-advisory-review" data-advisory-action="review">Revisar texto</button>`,
    `<button type="button" class="vox-advisory-ignore" data-advisory-action="publish-anyway">Publicar assim mesmo</button>`,
    `</div>`,
    `</aside>`,
  ].join("");
}
