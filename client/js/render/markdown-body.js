/** @file Markdown leve para corpo de posts (fenced code + parágrafos). */
import { escapeHtml } from "./util.js";
import * as hashtags from "../hashtags.js";
import { renderUnifiedDiffHtml } from "./diff-html.js";

const FENCE_RE = /```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g;

/**
 * Separa trechos de texto e blocos cercados por <code>```</code>.
 * @param {string} text Corpo em markdown.
 * @returns {Array<{type: "text"|"code", value: string, lang?: string}>}
 */
export function splitMarkdownFences(text) {
  const src = String(text ?? "");
  const parts = [];
  let last = 0;
  FENCE_RE.lastIndex = 0;
  let m;
  while ((m = FENCE_RE.exec(src)) !== null) {
    if (m.index > last) {
      parts.push({ type: "text", value: src.slice(last, m.index) });
    }
    parts.push({ type: "code", lang: m[1] || "", value: m[2] || "" });
    last = m.index + m[0].length;
  }
  if (last < src.length) parts.push({ type: "text", value: src.slice(last) });
  if (!parts.length) parts.push({ type: "text", value: src });
  return parts;
}

/** Pontuação de fora do ASCII (aspas curvas, vírgula larga, travessão) encerra o endereço: colada ao site, ela o trocaria por outro. */
const URL_RE = /https?:\/\/(?:[^\s<>"'`\p{P}\p{S}]|[!#$%&()*+,\-.\/:;=?@[\\\]^_{|}~])+/giu;
/** Quanto do caminho aparece depois do nome do site. */
const URL_PATH_MAX = 24;

/** Endereço maior que isto fica como texto. */
const URL_MAX = 2000;

/** Par de abertura de cada fecho que pode ser da frase em volta do endereço. */
const URL_CLOSERS = { ")": "(", "]": "[", "}": "{" };

/**
 * Separa do endereço a pontuação que é da frase: ponto ou vírgula no fim, fecho que o endereço não abriu e asterisco que
 * fecha um de antes. O sublinhado fica: nome de perfil pode terminar nele, e tirá-lo levaria a outra pessoa. O texto vem de
 * outras pessoas: conta uma vez e anda de trás para a frente, para o custo crescer em linha reta.
 *
 * @param {string} raw Trecho casado por `URL_RE`.
 * @param {boolean} starOpen Há asterisco sem par antes do endereço.
 * @returns {string} Endereço sem a sobra.
 */
function trimUrlTail(raw, starOpen) {
  const count = {};
  for (const c of raw) count[c] = (count[c] || 0) + 1;
  const isLoose = (c) => ".,;:!?".includes(c)
    || (c === "*" && starOpen)
    || (URL_CLOSERS[c] && count[c] > (count[URL_CLOSERS[c]] || 0));
  let end = raw.length;
  while (isLoose(raw[end - 1])) count[raw[--end]] -= 1;
  return raw.slice(0, end);
}

/**
 * Link de um endereço http(s): mostra o nome do site inteiro (sem usuário embutido, com letras parecidas em punycode) e o
 * começo do caminho; o endereço completo fica no link. Sem proteção (`http`), o começo `http://` também aparece.
 *
 * @param {string} url Endereço como a pessoa escreveu.
 * @returns {string} HTML do link, ou o texto escapado se não for um endereço válido.
 */
function renderUrlLink(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return escapeHtml(url);
  }
  const path = `${u.pathname}${u.search}${u.hash}`.replace(/^\/$/, "");
  const short = path.length > URL_PATH_MAX ? `${path.slice(0, URL_PATH_MAX)}…` : path;
  const href = escapeHtml(u.href);
  const shown = `${u.protocol === "http:" ? "http://" : ""}${u.host}${short}`;
  return `<a class="post-link" href="${href}" title="${href}" target="_blank" rel="noopener noreferrer nofollow">${escapeHtml(shown)}</a>`;
}

/**
 * Texto bruto em HTML seguro, com endereços http(s) encurtados (até `URL_MAX` letras) e hashtags como links. `#` dentro de endereço não vira hashtag.
 * @param {string} text Texto como a pessoa escreveu (sem escape).
 * @returns {string}
 */
export function linkifyPostText(text) {
  const src = String(text ?? "");
  let out = "";
  let last = 0;
  let stars = 0;
  for (const m of src.matchAll(URL_RE)) {
    const gap = src.slice(last, m.index);
    stars += gap.match(/\*+/g)?.length || 0;
    const url = trimUrlTail(m[0], stars % 2 === 1);
    out += hashtags.linkifyHashtags(escapeHtml(gap)) + (url.length > URL_MAX ? escapeHtml(url) : renderUrlLink(url));
    last = m.index + url.length;
  }
  return out + hashtags.linkifyHashtags(escapeHtml(src.slice(last)));
}

/**
 * Converte um trecho de texto comum em HTML seguro.
 *
 * @param {string} raw
 * @returns {string}
 */
function renderTextSegment(raw) {
  const trimmed = String(raw || "");
  if (!trimmed.trim()) return "";
  const paras = trimmed.split(/\n{2,}/);
  return paras
    .map((p) => {
      const line = p.replace(/\n/g, " ").trim();
      if (!line) return "";
      return `<p class="post-md-para">${linkifyPostText(line)}</p>`;
    })
    .filter(Boolean)
    .join("");
}

/**
 * Renderiza um bloco de código, com a linguagem informada.
 *
 * @param {string} code
 * @param {string} lang
 * @returns {string}
 */
function renderCodeBlock(code, lang) {
  const normLang = String(lang || "").trim().toLowerCase();
  if (normLang === "diff") {
    return `<div class="post-md-code post-md-code--diff" role="region" aria-label="diff">${renderUnifiedDiffHtml(code)}</div>`;
  }
  const label = lang ? escapeHtml(lang) : "código";
  const body = escapeHtml(String(code || "").replace(/\n$/, ""));
  const langClass = normLang ? ` post-md-code--lang-${escapeHtml(normLang.replace(/[^a-z0-9_-]/g, ""))}` : "";
  return `<div class="post-md-code${langClass}" role="region" aria-label="${label}">
    ${lang ? `<div class="post-md-code-lang">${label}</div>` : ""}
    <pre class="post-md-code-pre"><code>${body}</code></pre>
  </div>`;
}

/**
 * HTML seguro para corpo de post: parágrafos com hashtags e blocos de código/diff.
 * @param {string} text Markdown do corpo (sem título).
 * @returns {string}
 */
export function renderPostBodyMarkdown(text) {
  const parts = splitMarkdownFences(text);
  return parts
    .map((part) => {
      if (part.type === "code") return renderCodeBlock(part.value, part.lang);
      return renderTextSegment(part.value);
    })
    .join("");
}
