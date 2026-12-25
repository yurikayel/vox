/**
 * @file Leitura do que a pessoa escreveu na Mesa: campos dos formulários (valor aparado, com padrão quando o campo não existe)
 * e o corte do segredo do Mestre no texto de uma nota, de uma ficha ou de um quadro. Sem imports: a tela e a ponte de arquivos
 * usam o mesmo corte, e abrir a Mesa não baixa a ponte.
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

const INLINE_SECRET_RE = /%%([\s\S]*?)%%/g;
/** O que pode vir antes do `[!gm]` sem ser texto: recuo, citação e marca de lista. */
const QUOTE_LEAD_RE = /[\s>*+-]+|\d+[.)]|\[.\]/g;

/** Quebras que não são fim de linha para o Markdown: um callout pode abrir depois de uma, mas nenhuma o encerra. */
const SOFT_BREAK_RE = /[\v\f\u0085\u2028\u2029]/g;

/**
 * Deixa só `\n` como fim de linha. O `\r` sozinho vale como fim de linha apenas no texto que não tem outro; nos demais vira
 * uma quebra que não encerra callout. Um arquivo passa por aqui inteiro, antes de ser repartido: um pedaço sem `\n` leria o
 * `\r` de outro jeito.
 * @param {string} text Texto bruto.
 * @returns {string} Texto sem `\r`.
 */
export function normalizeBreaks(text) {
  const lines = text.replaceAll("\r\n", "\n");
  return lines.replaceAll("\r", lines.includes("\n") ? "\u2028" : "\n");
}

const countMarkers = (text) => text.split("%%").length - 1;

/** Texto da primeira linha de um callout `> [!gm]`, ou `null` se a linha não abre um; recuo, citação e lista antes dele valem. */
function calloutHead(line) {
  const at = line.search(/\[!gm\b/i);
  const lead = line.slice(0, Math.max(at, 0));
  if (!lead.includes(">")) return null;
  const said = lead.replace(QUOTE_LEAD_RE, "") ? lead : "";
  return said + line.slice(at).replace(/^\[!gm(?:[^\]]*\])?/i, "");
}

/** Onde um callout abre na linha: o que vem antes dele e o que ele diz, até o fim dela; `null` se nenhum abre. */
function openingIn(line) {
  let from = 0;
  for (const piece of line.split(SOFT_BREAK_RE)) {
    const head = calloutHead(piece);
    if (head !== null) return { before: line.slice(0, from), said: head + line.slice(from + piece.length), markers: countMarkers(line.slice(from)) };
    from += piece.length + 1;
  }
  return null;
}

/**
 * Tira do texto os callouts `> [!gm]`: do cabeçalho até a última linha de citação logo abaixo.
 * @returns {{ kept: string, secrets: string[], markers: number[] }} O resto, os segredos e quantos `%%` cada callout tinha.
 */
function takeGmCallouts(text) {
  const kept = [];
  const blocks = [];
  let open = false;
  for (const line of text.split("\n")) {
    const goesOn = open && /^\s*>/.test(line);
    const opening = goesOn ? null : openingIn(line);
    open = goesOn || opening !== null;
    if (goesOn) {
      blocks.at(-1).said.push(line.replace(/^\s*>\s?/, ""));
      blocks.at(-1).markers += countMarkers(line);
    } else if (opening) blocks.push({ said: [opening.said], markers: opening.markers });
    if (!open || opening?.before) kept.push(opening ? opening.before : line);
  }
  return { kept: kept.join("\n"), secrets: blocks.map((b) => b.said.join("\n").trim()).filter(Boolean), markers: blocks.map((b) => b.markers) };
}

const cutPairs = (text) => text.replace(INLINE_SECRET_RE, "");
const sameWords = (a, b) => a.replace(/\s+/g, " ").trim() === b.replace(/\s+/g, " ").trim();

/**
 * Não dá para saber que sinal fecha qual: um par atravessa a borda de um callout, sobra um `%%` ao lado de outro segredo, ou
 * tirar primeiro os pares deixa outro texto público do que tirar primeiro os callouts.
 */
function isAmbiguous(raw, { kept, markers }, rest, loneMarkerHides) {
  if (markers.some((n) => n % 2 === 1)) return true;
  const loose = countMarkers(kept);
  if (loose % 2 === 1 && (loneMarkerHides || loose > 1 || markers.length > 0)) return true;
  return markers.length > 0 && loose > 0 && !sameWords(takeGmCallouts(cutPairs(raw)).kept, rest.kept);
}

/**
 * Separa segredos do Mestre (`%%...%%` e callouts `> [!gm]`) do texto público (Zero-Spoiler). É o único detector de
 * segredo: o corte, a importação e o aviso do quadro usam este. Na dúvida, esconde: do primeiro `%%` do texto original ao
 * fim, tudo fica com o Mestre, que pode achar no segredo um trecho que era público.
 * @param {string} markdown Texto Markdown bruto.
 * @param {{ loneMarkerHides?: boolean }} [opts={}] Se um `%%` sozinho no texto também esconde até o fim (cartão de quadro,
 * que pode ter perdido o sinal de fechar no corte de tamanho).
 * @returns {{ publicMarkdown: string, gmSecretMarkdown: string, hadSecrets: boolean }} Partes separadas.
 */
export function splitGmSecrets(markdown, { loneMarkerHides = false } = {}) {
  const raw = normalizeBreaks(String(markdown || ""));
  const outside = takeGmCallouts(raw);
  // Tirar um par pode juntar as pontas de um `> [!gm]`: a segunda passada o pega.
  let rest = takeGmCallouts(cutPairs(outside.kept));
  let secrets = [...[...outside.kept.matchAll(INLINE_SECRET_RE)].map((m) => m[1]), ...outside.secrets, ...rest.secrets];
  if (isAmbiguous(raw, outside, rest, loneMarkerHides)) {
    const at = raw.indexOf("%%");
    rest = takeGmCallouts(raw.slice(0, at));
    secrets = [raw.slice(at).replaceAll("%%", ""), ...rest.secrets];
  }
  secrets = secrets.map((part) => part.replace(SOFT_BREAK_RE, "\n").trim()).filter(Boolean);
  return {
    publicMarkdown: rest.kept.replace(SOFT_BREAK_RE, "\n").replace(/\n{3,}/g, "\n\n").trim(),
    gmSecretMarkdown: secrets.join("\n\n"),
    hadSecrets: secrets.length > 0,
  };
}

/**
 * Tira o segredo do Mestre do texto dos cartões de um quadro. O quadro vai inteiro ao jogador quando a nota é mostrada.
 * @param {object} canvas Quadro com `nodes`.
 * @returns {{ canvasJson: object, gmSecretMarkdown: string }} Quadro só com o texto público e o segredo de todos os cartões.
 */
export function splitCanvasSecrets(canvas) {
  const secrets = [];
  const nodes = (Array.isArray(canvas?.nodes) ? canvas.nodes : []).map((node) => {
    const { publicMarkdown, gmSecretMarkdown } = splitGmSecrets(node?.text, { loneMarkerHides: true });
    if (gmSecretMarkdown) secrets.push(gmSecretMarkdown);
    return { ...node, text: publicMarkdown };
  });
  return { canvasJson: { ...canvas, nodes }, gmSecretMarkdown: secrets.join("\n\n") };
}
