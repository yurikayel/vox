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

/** Só as palavras do texto: sinal de citação, lista, realce, pontuação, caixa e quebra de linha não mudam o que ele conta. */
const wordsOf = (text) => String(text || "").normalize("NFC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}\p{So}]+/gu, " ").trim();
/** Pergunta se um texto tem certas palavras em sequência; prepara o texto uma vez, para muitas perguntas. */
function searchIn(text) {
  const words = ` ${wordsOf(text)} `;
  return (part) => words.includes(` ${part} `);
}
const holds = (text, part) => searchIn(text)(wordsOf(part));

/** Abaixo disto, uma frase no meio de uma linha pode ser coincidência ("Sim."); a linha inteira vale sempre. */
const MIN_TELLING_CHARS = 12;
/** Citação, título, lista e tarefa no começo da linha: não fazem parte da frase, e ficam quando só a frase sai. */
const LINE_LEAD_RE = /^(?:\s*(?:>|(?:[-*+]|#{1,6}|\d+[.)]|\[.\])(?=\s)))*\s*/;
const leadOf = (line) => LINE_LEAD_RE.exec(line)[0];
/** Frases e o espaço entre elas, alternados. */
const phrasesOf = (text) => text.split(/((?<=[.!?…])\s+)/);

/** Junta de novo as linhas de uma mesma frase: a que segue sem marca de lista, título ou citação continua a anterior. */
function proseOf(text) {
  const blocks = [];
  let goesOn = false;
  for (const line of text.split("\n")) {
    if (goesOn && line.trim() && !leadOf(line).trim()) blocks.push(`${blocks.pop()}\n${line}`);
    else blocks.push(line);
    goesOn = Boolean(line.trim()) && !leadOf(line).includes("#");
  }
  return blocks;
}

/** Leva para o segredo o texto que estava à vista, a não ser que o segredo já o tenha, mesmo no meio de um parágrafo. */
const hideText = (secret, text) => (holds(secret, text) ? secret : mergeSecrets(secret, text));

/**
 * Quem reconhece no texto do arquivo o que já é segredo guardado, sem adivinhar: a linha igual, a frase igual, e a frase
 * terminada em ponto que é um pedaço dele. O que já estava à vista (`open`) não é segredo.
 */
function secretFinder(secret, open) {
  const inSecret = searchIn(secret);
  const wasOpen = searchIn(open);
  const lines = new Set([...secret.split("\n"), ...proseOf(secret)].map((line) => wordsOf(line.slice(leadOf(line).length))));
  const phrases = new Set(proseOf(secret).flatMap((block) => phrasesOf(block.slice(leadOf(block).length))).map(wordsOf));
  return (text, isLine) => {
    const words = wordsOf(text);
    const told = words.length >= MIN_TELLING_CHARS && (phrases.has(words) || (/[.!?…]\W*$/.test(text) && inSecret(words)));
    return Boolean(words) && (told || (isLine && lines.has(words))) && !wasOpen(words);
  };
}

/**
 * Tira do texto do arquivo o que já é segredo guardado: a linha ou a frase, nunca o parágrafo ou a lista em volta.
 * @param {string} text Texto público do arquivo.
 * @param {string} secret Segredo guardado.
 * @param {string} open Texto guardado à vista.
 * @returns {{ text: string, back: string[] }} O que segue público, e os trechos que continuam segredo.
 */
function withoutSaved(text, secret, open) {
  const isSecret = secretFinder(String(secret || ""), open);
  const back = [];
  const strip = (part) => {
    const lead = leadOf(part);
    const said = part.slice(lead.length);
    if (isSecret(said, true)) return back.push(said) && null;
    const pieces = phrasesOf(said);
    const kept = pieces.map((piece, i) => (i % 2 === 0 && isSecret(piece, false) ? back.push(piece) && null : piece));
    if (!kept.includes(null)) return part;
    const rest = kept.filter((piece, i) => piece !== null && !(i % 2 && kept[i - 1] === null)).join("").trimEnd();
    return rest ? lead + rest : null;
  };
  const stripAll = (parts) => parts.map(strip).filter((part) => part !== null).join("\n");
  const left = stripAll(stripAll(proseOf(text)).split("\n")); // primeiro a frase quebrada em várias linhas, depois cada linha
  return back.length ? { text: left.replace(/\n{3,}/g, "\n\n").trim(), back } : { text, back };
}

/**
 * Texto e segredo de um arquivo por cima dos guardados. O bloco de segredo do arquivo é o segredo inteiro e vale; sem ele, o
 * guardado fica e o novo se junta. O que já era segredo continua segredo, mesmo que o arquivo o traga no texto. Arquivo sem
 * texto e sem segredo mantém o texto guardado. Se ele traz segredo (no bloco ou no meio do texto) e nenhum texto, o guardado
 * pode ter sido movido para lá: vai para o segredo, para não seguir à vista.
 * @param {{ publicMarkdown: string, gmSecretMarkdown: string, hadSecrets: boolean, after?: string }} split Partes do arquivo (`after`: o texto à vista escrito depois do bloco).
 * @param {boolean} hasBlock O arquivo traz o bloco de segredo da exportação.
 * @param {{ text: string, secret: string }} saved O que está guardado.
 * @returns {{ text: string, secret: string, kept: string[], hid: boolean, back: string[], after: boolean }} O que gravar, o que ficou por não estar no arquivo (`texto`, `segredo`; `tudo` quando o texto dele todo já era segredo), se o texto guardado foi para o segredo, os trechos do arquivo que já eram segredo, e se há texto à vista depois do bloco.
 */
export function textOverSaved({ publicMarkdown, gmSecretMarkdown, hadSecrets, after = "" }, hasBlock, saved) {
  const { text, back } = withoutSaved(publicMarkdown, saved.secret, saved.text);
  const secret = back.reduce(hideText, hasBlock ? gmSecretMarkdown : mergeSecrets(saved.secret, gmSecretMarkdown));
  const kept = !hasBlock && saved.secret && !holds(gmSecretMarkdown, saved.secret) ? ["segredo"] : [];
  const said = { secret, kept, hid: false, back, after: Boolean(withoutSaved(after, saved.secret, saved.text).text) };
  if (text) return { ...said, text };
  if (hasBlock || hadSecrets) return { ...said, text: "", secret: hideText(secret, saved.text), hid: Boolean(saved.text) };
  return { ...said, text: saved.text, kept: saved.text ? [back.length ? "tudo" : "texto", ...kept] : kept };
}

/** Os primeiros trechos entre aspas, curtos, e quantos faltam: o aviso cita o que escondeu. */
function quoted(parts) {
  const cut = parts.slice(0, 2).map((part) => part.replace(/\s+/g, " ").trim()).map((part) => `"${part.length > 60 ? `${part.slice(0, 60)}…` : part}"`);
  return cut.join(", ") + (parts.length > 2 ? ` e mais ${parts.length - 2}` : "");
}

/** Frases sobre o texto e o segredo guardados que ficaram. Se um trecho do segredo veio no texto, não diz que o arquivo não o traz. */
function keptPhrases(kept, back, howTo) {
  if (kept.includes("texto") && kept.includes("segredo")) return [`O texto e o segredo guardados ficaram, porque o arquivo não os traz. ${howTo}`];
  return [
    kept.includes("tudo") && "Todo o texto do arquivo já era segredo, então o texto guardado ficou.",
    kept.includes("texto") && `O texto guardado ficou, porque o arquivo não o traz. ${howTo}`,
    kept.includes("segredo") && `O segredo guardado ficou${back.length ? "" : ", porque o arquivo não o traz"}. ${howTo}`,
  ];
}

/**
 * Frases do aviso sobre o texto e o segredo de um arquivo importado: o que já era segredo, o que ficou à vista depois do
 * bloco, e o que ficou guardado por não estar no arquivo.
 * @param {{ back?: string[], after?: boolean, kept?: string[] }} said O que a leitura achou (`kept`: `texto`, `tudo`, `segredo`, `titulo`, `etiquetas`).
 * @param {{ seenBy: string, howTo: string }} words Para quem o texto ficou à vista (vazio se só o Mestre vê), e como apagar ou trocar o guardado.
 * @returns {string} Frases, cada uma com espaço antes, ou vazio.
 */
export function fileNotice({ back = [], after, kept = [] }, { seenBy, howTo }) {
  return [
    back.length > 0 && `Já era segredo e continua só com você: ${quoted(back)}.`,
    after && `O texto depois do bloco de segredo ficou ${seenBy ? `à vista ${seenBy}` : "fora do segredo"}.`,
    ...keptPhrases(kept, back, howTo),
    kept.includes("titulo") && "O título do arquivo já era segredo, então ficou o antigo.",
    kept.includes("etiquetas") && 'As etiquetas guardadas ficaram, porque o arquivo não as traz. Para tirar, escreva "tags: []" no arquivo.',
  ].filter(Boolean).map((phrase) => ` ${phrase}`).join("");
}

/** Quem vê cada nota depois de importar, e para quem o texto dela fica à vista. */
const REACH = {
  shared: { who: "A mesa toda vê", seenBy: "da mesa", closed: "" },
  player_private: { who: "Só você e quem recebeu a nota veem", seenBy: "de quem recebeu a nota", closed: ": o arquivo não a abre para a mesa" },
  gm_only: { who: "Só você vê", seenBy: "", closed: ": a nota estava fechada aqui, e o arquivo não a abre" },
};

/**
 * Frases do aviso de uma nota importada: quem a vê no fim, e o que `fileNotice` diz.
 * @param {{ visibility: string }} note Nota gravada.
 * @param {{ closed: boolean, shut?: boolean, back?: string[], after?: boolean, kept?: string[] }} said O que a leitura achou (`shut`: o arquivo fechou uma nota que estava aberta).
 * @returns {string} Frases, cada uma com espaço antes.
 */
export function noteFileNotice(note, said) {
  const { who, seenBy, closed } = REACH[note.visibility] || REACH.gm_only;
  const why = said.shut ? ": o arquivo fechou a nota" : said.closed && closed;
  return ` ${who}${why || ""}.${fileNotice(said, { seenBy, howTo: "Para apagar, use Editar." })}`;
}

/**
 * Quadro guardado de uma nota, sem o segredo que um cartão antigo ainda tenha.
 * @param {{ canvasJson?: object|null }} saved Nota guardada.
 * @returns {{ canvasJson: object|null, gmSecretMarkdown: string }} Quadro só com o texto público, e o segredo dos cartões.
 */
export function savedBoard(saved) {
  return saved.canvasJson ? splitCanvasSecrets(saved.canvasJson) : { canvasJson: null, gmSecretMarkdown: "" };
}

/** Quem vê a nota importada por cima: o arquivo pode fechá-la, nunca abrir a que estava fechada no app, nem tirar de quem joga a particular. */
function visibilityOver(says, saved) {
  if (says === saved.visibility && says !== undefined) return says;
  return says === "shared" && saved.visibility === "player_private" ? "player_private" : "gm_only";
}

/**
 * Nota de um `.md` por cima da guardada: só os campos que mudam. O quadro, o alfinete, a pasta, os anexos e o dono, que o
 * arquivo não leva, ficam.
 * @param {{ split: object, title: string, tags: unknown, says: unknown, hasBlock: boolean }} file Partes do arquivo (`says`: a visibilidade escrita nele).
 * @param {object} saved Nota guardada.
 * @returns {{ fields: object, moved: boolean, closed: boolean, shut: boolean, kept: string[], back: string[], after: boolean }} Campos a trocar, se houve texto que virou segredo, se a nota ficou fechada apesar do arquivo, se ele a fechou, e o que `textOverSaved` diz (`kept` conta também o título e as etiquetas).
 */
export function noteOverSaved({ split, title, tags, says, hasBlock }, saved) {
  const board = savedBoard(saved);
  const known = mergeSecrets(saved.gmSecretMarkdown, board.gmSecretMarkdown);
  const { text, secret, kept, hid, back, after } = textOverSaved(split, hasBlock, { text: saved.publicMarkdown, secret: known });
  const links = (saved.links || []).filter((link) => /^https?:/i.test(link));
  const ownTags = Array.isArray(tags);
  if (!ownTags && saved.tags?.length) kept.push("etiquetas");
  const visibility = visibilityOver(says, saved);
  const secretTitle = withoutSaved(title, known, saved.title).back.length > 0;
  if (secretTitle) kept.push("titulo");
  const fields = {
    title: secretTitle ? saved.title : title || saved.title,
    visibility,
    publicMarkdown: text,
    gmSecretMarkdown: mergeSecrets(secret, board.gmSecretMarkdown),
    canvasJson: board.canvasJson,
    tags: ownTags ? tags : saved.tags,
    links,
  };
  const closed = says === "shared" && visibility !== "shared";
  const shut = saved.visibility !== "gm_only" && visibility === "gm_only";
  return { fields, moved: split.hadSecrets || hid || Boolean(board.gmSecretMarkdown), closed, shut, kept, back, after };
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

/**
 * Fim do bloco de segredo do arquivo: a linha em branco, a não ser que depois dela venha outra citação, que continua o segredo.
 * @param {string[]} lines Linhas depois do título do bloco.
 * @returns {number} Quantas linhas são do bloco.
 */
function secretEnd(lines) {
  let end = 0;
  while (end < lines.length) {
    if (!lines[end].trim()) {
      const next = lines.findIndex((line, i) => i > end && line.trim());
      if (next < 0 || !lines[next].trim().startsWith(">")) return end;
      end = next;
    }
    end += 1;
  }
  return end;
}

/** Nome de cada atributo no arquivo. A ficha só leva os que tem: a do GURPS não ganha os da 5e. */
const ABILITY_NAMES = { str: "for", dex: "des", con: "con", int: "int", wis: "sab", cha: "car" };

/**
 * Linhas dos atributos no arquivo da ficha.
 * @param {Record<string, number>} abilities Atributos guardados.
 * @returns {string[]} Uma linha por atributo que a ficha tem.
 */
export const abilitiesToYaml = (abilities) => Object.entries(ABILITY_NAMES).filter(([key]) => abilities[key] !== undefined).map(([key, name]) => `  ${name}: ${abilities[key]}`);

/**
 * Atributos lidos do arquivo, com o nome em português ou em inglês.
 * @param {unknown} raw Bloco `atributos` do arquivo.
 * @returns {Record<string, number>} Só os que têm valor.
 */
export function mapYamlAbilities(raw) {
  const ab = raw && typeof raw === "object" ? raw : {};
  const read = { str: ab.for ?? ab.str, dex: ab.des ?? ab.dex, con: ab.con, int: ab.int, wis: ab.sab ?? ab.wis, cha: ab.car ?? ab.cha };
  return Object.fromEntries(Object.entries(read).map(([key, val]) => [key, Number(val)]).filter(([, val]) => val));
}

/** Título do bloco de segredo do arquivo, também depois de passar por outro editor: recolhido (`-`, `+`) ou com outra caixa. */
const SECRET_HEAD_RE = /^\s*>\s*\[!gm\][+-]?\s*segredo do mestre\s*$/i;
/** Primeira linha do bloco em que a exportação guarda o segredo; o cabeçalho do arquivo avisa que ele existe (`segredo: bloco`). */
export const SECRET_BLOCK_HEAD = "> [!gm] Segredo do Mestre";
const isSecretHead = (line) => SECRET_HEAD_RE.test(line);

/**
 * O corpo do arquivo traz o título do bloco de segredo.
 * @param {string} body Corpo do arquivo.
 * @returns {boolean} `true` se há ao menos um bloco.
 */
export const hasSecretHead = (body) => body.split("\n").some(isSecretHead);

/** Separa as linhas dos blocos de segredo das que vêm depois deles. */
function takeSecretBlocks(lines) {
  const blocks = [];
  const after = [];
  for (let at = 0; at < lines.length; at += 1) {
    if (!isSecretHead(lines[at])) after.push(lines[at]);
    else {
      const end = at + 1 + secretEnd(lines.slice(at + 1));
      blocks.push(lines.slice(at, end));
      at = end - 1;
    }
  }
  return { blocks, after };
}

const isOdd = (text) => countMarkers(text) % 2 === 1;
const withoutQuotes = (lines) => lines.map((line) => (isSecretHead(line) ? "" : line.replace(/^\s*> ?/, ""))).join("\n").trim();
const addSecret = (split, secret) => ({ ...split, gmSecretMarkdown: [secret, split.gmSecretMarkdown].filter(Boolean).join("\n\n"), hadSecrets: true });

/**
 * Texto e segredo de um arquivo com o bloco no fim, ou com mais de um. O bloco vai até a linha em branco, para uma linha
 * mexida em outro editor (com recuo ou sem o `>`) continuar segredo, e segue nas citações depois dela. O que a pessoa
 * escreveu fora dele ainda passa pelo corte. Um `%%` sem par esconde dali em diante. Com a linha
 * `segredo: bloco` e um só bloco com o título intacto (`sealed`), só o que começa uma linha e tem texto depois, fora do bloco: "50%%" é texto que a exportação deixou à vista. Nos
 * demais, qualquer um, ou um dentro do bloco, e o corte começa no primeiro do arquivo. `hadSecrets` não conta o
 * bloco, que já era segredo, só o de fora e a citação solta; `after` é o que ficou à vista depois do primeiro bloco.
 */
function splitSecretBlock(body, saysBlock) {
  const lines = body.split("\n");
  const first = lines.findIndex(isSecretHead);
  if (first < 0) return splitGmSecrets(body);
  const { blocks, after } = takeSecretBlocks(lines.slice(first));
  const sealed = saysBlock && lines.filter(isSecretHead).length === 1 && lines[first].trim() === SECRET_BLOCK_HEAD;
  const around = [...lines.slice(0, first), ...after].join("\n");
  const lone = isOdd(around) && (!sealed || /(?:^|[\s>\]])%%\s*\S/m.test(around));
  if (!sealed && (lone || blocks.some((block) => block.join("\n").includes("%%")))) {
    const at = body.indexOf("%%");
    return addSecret(splitSecretBlock(body.slice(0, at), sealed), withoutQuotes(body.slice(at).replaceAll("%%", "").split("\n")));
  }
  const outside = splitGmSecrets(around, { loneMarkerHides: lone });
  const seen = new Set(outside.publicMarkdown.split("\n"));
  const loose = blocks.length > 1 || blocks[0].some((line) => !line.trim());
  return { ...addSecret(outside, blocks.map(withoutQuotes).join("\n\n")), hadSecrets: outside.hadSecrets || loose, after: after.filter((line) => line.trim() && seen.has(line)).join("\n") };
}

/**
 * Texto e segredo do corpo de um `.md`. O arquivo exportado antes do bloco trazia o segredo num só `%%...%%`: com mais de
 * dois sinais, algum estava solto no texto ou no segredo, e do primeiro ao fim tudo fica com o Mestre.
 * @param {Record<string, unknown>} data Metadados do arquivo.
 * @param {string} body Corpo do arquivo.
 * @returns {{ publicMarkdown: string, gmSecretMarkdown: string, hadSecrets: boolean, after?: string }} Partes separadas.
 */
export function splitFileSecrets(data, body) {
  if (data.segredo === "bloco") return splitSecretBlock(body, true);
  if (hasSecretHead(body)) return { ...splitSecretBlock(body, false), hadSecrets: true }; // a linha `segredo: bloco` se perdeu no editor
  const oldExport = ["nota", "ficha"].includes(data.tipo) && data.id && !("visibilidade" in data);
  if (!oldExport || body.split("%%").length <= 3) return splitGmSecrets(body);
  const at = body.indexOf("%%");
  return addSecret(splitGmSecrets(body.slice(0, at)), body.slice(at).replaceAll("%%", "").trim());
}
