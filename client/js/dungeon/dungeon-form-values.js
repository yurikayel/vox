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

/**
 * Junta ao segredo guardado um segredo novo (o que veio entre `%%...%%`), sem repetir um trecho que ele já tem.
 * @param {string} saved Segredo guardado.
 * @param {string} fresh Segredo novo.
 * @returns {string} Os dois, separados por linha em branco.
 */
export function mergeSecrets(saved, fresh) {
  const kept = String(saved || "").trim();
  const parts = String(fresh || "").split("\n\n").filter((part) => part && !kept.split("\n\n").includes(part));
  return [kept, ...parts].filter(Boolean).join("\n\n");
}

/**
 * Texto e segredo de um arquivo por cima dos guardados. O bloco de segredo do arquivo é o segredo inteiro e vale; sem ele, o
 * guardado fica e o novo se junta. Arquivo sem texto mantém o guardado, a não ser que o texto dele tenha virado segredo:
 * aí o guardado também vai para o segredo, para não seguir à vista.
 * @param {{ publicMarkdown: string, gmSecretMarkdown: string, hadSecrets: boolean }} split Partes do arquivo.
 * @param {boolean} hasBlock O arquivo traz o bloco de segredo da exportação.
 * @param {{ text: string, secret: string }} saved O que está guardado.
 * @returns {{ text: string, secret: string }} O que gravar.
 */
export function textOverSaved({ publicMarkdown, gmSecretMarkdown, hadSecrets }, hasBlock, saved) {
  const secret = hasBlock ? gmSecretMarkdown : mergeSecrets(saved.secret, gmSecretMarkdown);
  if (publicMarkdown) return { text: publicMarkdown, secret };
  return hadSecrets ? { text: "", secret: mergeSecrets(secret, saved.text) } : { text: saved.text, secret };
}

/**
 * Quadro guardado de uma nota, sem o segredo que um cartão antigo ainda tenha.
 * @param {{ canvasJson?: object|null }} saved Nota guardada.
 * @returns {{ canvasJson: object|null, gmSecretMarkdown: string }} Quadro só com o texto público, e o segredo dos cartões.
 */
export function savedBoard(saved) {
  return saved.canvasJson ? splitCanvasSecrets(saved.canvasJson) : { canvasJson: null, gmSecretMarkdown: "" };
}

/** Quem vê a nota importada por cima. A que estava fechada não abre com algo que o arquivo não mostra (`unseen`). */
function visibilityOver(says, saved, unseen) {
  if (saved.visibility === "player_private" && says === "player_private") return "player_private";
  const wasClosed = ["gm_only", "player_private"].includes(saved.visibility);
  return says === "shared" && !(wasClosed && unseen) ? "shared" : "gm_only";
}

/**
 * Nota de um `.md` por cima da guardada: só os campos que mudam. O quadro, o alfinete, a pasta, os anexos e o dono, que o
 * arquivo não leva, ficam.
 * @param {{ split: object, title: string, tags: unknown, says: unknown, hasBlock: boolean }} file Partes do arquivo (`says`: a visibilidade escrita nele).
 * @param {object} saved Nota guardada.
 * @returns {{ fields: object, moved: boolean, closed: boolean }} Campos a trocar, se houve texto que virou segredo, e se a nota ficou fechada apesar do arquivo.
 */
export function noteOverSaved({ split, title, tags, says, hasBlock }, saved) {
  const { text, secret } = textOverSaved(split, hasBlock, { text: saved.publicMarkdown, secret: saved.gmSecretMarkdown });
  const board = savedBoard(saved);
  const links = (saved.links || []).filter((link) => /^https?:/i.test(link));
  const visibility = visibilityOver(says, saved, Boolean(board.canvasJson || links.length || (text && !split.publicMarkdown)));
  const fields = {
    title: title || saved.title,
    visibility,
    publicMarkdown: text,
    gmSecretMarkdown: mergeSecrets(secret, board.gmSecretMarkdown),
    canvasJson: board.canvasJson,
    tags: Array.isArray(tags) ? tags : saved.tags,
    links,
  };
  return { fields, moved: split.hadSecrets || Boolean(board.gmSecretMarkdown), closed: says === "shared" && visibility !== "shared" };
}

/**
 * Ações de um arquivo por cima das da ficha; a de mesmo nome mantém o id e a etiqueta, para o favorito dela seguir valendo.
 * @param {object[]} saved Ações guardadas.
 * @param {object[]} fromFile Ações lidas do arquivo.
 * @returns {object[]} Ações a gravar, na ordem do arquivo.
 */
export function actionsOverSaved(saved, fromFile) {
  const left = [...saved];
  return fromFile.map((act) => {
    const at = left.findIndex((old) => String(old.label).replace(/"/g, "'").trim() === act.label);
    if (at < 0) return act;
    const [old] = left.splice(at, 1);
    return { ...old, roll: act.roll, damage: act.damage };
  });
}
