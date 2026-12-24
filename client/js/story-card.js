/**
 * @file Imagem 9:16 para Stories e TikTok, em canvas nativo: título, trecho, nome e hashtags como a pessoa escreveu, o
 * endereço (QR e texto) e a marca oficial. O app não acrescenta frase, emoji nem hashtag.
 */

import { encodeVoxUrl } from "./qr-url.js";
import { withoutRepeatedTitle } from "./chat-bridge.js";
import { closeCut, graphemes, stripHtmlTags } from "./explode-intent.js";
import { postTags } from "./hashtags.js";
import { buildCanonicalTopicUrl } from "./posse-dispatch.js";

/** Largura padrão (px) do card vertical 9:16 de compartilhamento. */
export const STORY_CARD_WIDTH = 540;
/** Altura padrão (px) do card vertical 9:16 de compartilhamento. */
export const STORY_CARD_HEIGHT = 960;

/** Marca oficial, a mesma do topo do app. */
const BRAND_MARK_SRC = "./icons/logo-mark.png";
/** Espera máxima pela marca: sem ela a imagem sai do mesmo jeito. */
const BRAND_WAIT_MS = 1500;

/** Margem lateral, em px. */
const MARGIN = 40;
/** Faixas livres em cima e embaixo, onde o Stories põe os próprios botões. */
const SAFE_Y = 84;
/** Lado da marca, em px. */
const MARK_SIZE = 44;
/** Espaço entre blocos de texto, em px. */
const GAP = 24;
/** Lado de cada módulo do QR, em px. */
const QR_PX = 4;
const CONTENT_WIDTH = STORY_CARD_WIDTH - MARGIN * 2;

/** Aparência de cada bloco de texto. */
const STYLES = {
  title: { font: "bold 34px system-ui, sans-serif", line: 42, color: "#ffffff" },
  lead: { font: "30px system-ui, sans-serif", line: 41, color: "#ffffff" },
  body: { font: "23px system-ui, sans-serif", line: 33, color: "#e2e8f0" },
  author: { font: "bold 19px system-ui, sans-serif", line: 26, color: "#cbd5e1" },
  tags: { font: "19px system-ui, sans-serif", line: 28, color: "#fbbf24" },
};

/**
 * Divide uma palavra mais larga que a linha em pedaços que cabem, sem partir grafema.
 * @param {CanvasRenderingContext2D} ctx Contexto com a fonte já escolhida.
 * @param {string} word Palavra.
 * @param {number} maxWidth Largura máxima em pixels.
 * @returns {string[]} Pedaços; a própria palavra quando ela cabe.
 */
function splitWord(ctx, word, maxWidth) {
  if (ctx.measureText(word).width <= maxWidth) return [word];
  const pieces = [];
  let piece = "";
  for (const part of graphemes(word)) {
    if (piece && ctx.measureText(piece + part).width > maxWidth) {
      pieces.push(piece);
      piece = "";
    }
    piece += part;
  }
  return [...pieces, piece];
}

/**
 * Encurta a última linha até caberem as reticências.
 * @param {CanvasRenderingContext2D} ctx Contexto com a fonte já escolhida.
 * @param {string} line Linha cheia, com mais texto depois dela.
 * @param {number} maxWidth Largura máxima em pixels.
 * @returns {string} Linha com reticências.
 */
function ellipsizeLine(ctx, line, maxWidth) {
  const parts = graphemes(line);
  while (parts.length && ctx.measureText(`${parts.join("")}…`).width > maxWidth) parts.pop();
  const kept = parts.join("");
  const closed = kept === line ? `${line}…` : closeCut(kept);
  return closed.replace(/[\s.,;:…]+$/, "…");
}

/**
 * Quebra um texto em linhas que cabem na largura; palavra maior que a linha é dividida. Só há reticências se faltou texto.
 * @param {CanvasRenderingContext2D} ctx Contexto 2D usado para medir largura do texto.
 * @param {string} text Texto original.
 * @param {number} maxWidth Largura máxima em pixels.
 * @param {number} [maxLines=4] Quantidade máxima de linhas.
 * @returns {string[]} Linhas quebradas.
 */
export function wrapTextLines(ctx, text, maxWidth, maxLines = 4) {
  const lines = [];
  let line = "";
  for (const word of String(text || "").split(/\s+/).filter(Boolean)) {
    for (const piece of splitWord(ctx, word, maxWidth)) {
      const joined = line ? `${line} ${piece}` : piece;
      if (ctx.measureText(joined).width <= maxWidth) {
        line = joined;
        continue;
      }
      if (line) lines.push(line);
      line = piece;
      if (lines.length >= maxLines) return [...lines.slice(0, -1), ellipsizeLine(ctx, lines.at(-1), maxWidth)];
    }
  }
  return line ? [...lines, line] : lines;
}

/**
 * Desenha o fundo do cartão.
 * @param {CanvasRenderingContext2D} ctx Contexto de desenho
 * @param {number} w Largura
 * @param {number} h Altura
 */
function drawCardBackground(ctx, w, h) {
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, "#1c1917");
  grad.addColorStop(0.5, "#0c0a09");
  grad.addColorStop(1, "#18181b");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = "rgba(245, 158, 11, 0.4)";
  ctx.lineWidth = 4;
  ctx.strokeRect(16, 16, w - 32, h - 32);

  ctx.fillStyle = "rgba(245, 158, 11, 0.15)";
  ctx.fillRect(16, 16, w - 32, 8);
}

/**
 * Prepara um bloco de texto: estilo, linhas e altura.
 * @param {CanvasRenderingContext2D} ctx Contexto de desenho.
 * @param {string} name Estilo em `STYLES`.
 * @param {string} text Texto.
 * @param {number} maxLines Máximo de linhas.
 * @returns {{style: object, lines: string[], height: number}} Bloco; sem texto, altura zero.
 */
function textBlock(ctx, name, text, maxLines) {
  const style = STYLES[name];
  ctx.font = style.font;
  const lines = maxLines > 0 ? wrapTextLines(ctx, text, CONTENT_WIDTH, maxLines) : [];
  return { style, lines, height: lines.length ? lines.length * style.line + GAP : 0 };
}

/**
 * Bloco das hashtags em até 2 linhas. A que não cabe sai inteira.
 * @param {CanvasRenderingContext2D} ctx Contexto de desenho.
 * @param {string[]} tags Hashtags da pessoa.
 * @returns {{style: object, lines: string[], height: number}} Bloco.
 */
function tagsBlock(ctx, tags) {
  for (let n = Math.min(tags.length, 12); n > 0; n--) {
    const block = textBlock(ctx, "tags", tags.slice(0, n).join(" "), 3);
    if (block.lines.length <= 2) return block;
  }
  return textBlock(ctx, "tags", "", 0);
}

/**
 * Nome da pessoa. O código da conta (`vx_…`) não é nome: sem nome, a imagem sai sem ele.
 * @param {{author?: string, authorDisplay?: string}} post Publicação.
 * @returns {string} Nome, ou vazio.
 */
function authorName(post) {
  const name = String(post?.authorDisplay || post?.author || "").trim();
  return /^@?vx_/.test(name) ? "" : name;
}

/**
 * Escolhe o que cabe na altura: título, nome e hashtags têm lugar garantido, e o trecho fica com o resto.
 * @param {CanvasRenderingContext2D} ctx Contexto de desenho.
 * @param {object} post Publicação.
 * @param {number} height Altura livre em pixels.
 * @returns {{style: object, lines: string[], height: number}[]} Blocos na ordem de leitura.
 */
function layoutText(ctx, post, height) {
  const once = withoutRepeatedTitle(post || {});
  const title = stripHtmlTags(once.title);
  const body = stripHtmlTags(once.body);
  const tags = postTags(`${title} ${body}`);
  const titleBlock = textBlock(ctx, "title", title, 5);
  const author = textBlock(ctx, "author", authorName(post), 2);
  const room = height - titleBlock.height - author.height - tagsBlock(ctx, tags).height - GAP;
  const bodyStyle = title ? "body" : "lead";
  const bodyBlock = textBlock(ctx, bodyStyle, body, Math.floor(room / STYLES[bodyStyle].line));
  const shown = postTags([...titleBlock.lines, ...bodyBlock.lines].join(" "));
  const missing = tagsBlock(ctx, tags.filter((tag) => !shown.includes(tag)));
  return [titleBlock, bodyBlock, author, missing].filter((block) => block.lines.length);
}

/**
 * Desenha as palavras da pessoa no meio do espaço livre.
 * @param {CanvasRenderingContext2D} ctx Contexto de desenho.
 * @param {object} post Publicação.
 * @param {number} top Início do espaço livre.
 * @param {number} bottom Fim do espaço livre.
 */
function drawPostText(ctx, post, top, bottom) {
  const blocks = layoutText(ctx, post, bottom - top);
  const used = blocks.reduce((sum, block) => sum + block.height, -GAP);
  let y = top + Math.max(0, (bottom - top - used) / 2);
  for (const { style, lines } of blocks) {
    ctx.font = style.font;
    ctx.fillStyle = style.color;
    for (const line of lines) {
      y += style.line;
      ctx.fillText(line, MARGIN, y - style.line * 0.25);
    }
    y += GAP;
  }
}

/**
 * Módulos do QR do endereço.
 * @param {string} url Endereço do post.
 * @returns {boolean[][]} Módulos; vazio quando o endereço não cabe num QR.
 */
function qrModules(url) {
  try {
    return encodeVoxUrl(url).modules;
  } catch {
    return [];
  }
}

/**
 * Desenha o QR com a margem branca de 4 módulos que a câmera precisa.
 * @param {CanvasRenderingContext2D} ctx Contexto de desenho
 * @param {boolean[][]} modules Módulos do QR
 * @param {number} top Posição vertical do quadro branco
 * @param {number} side Lado do quadro branco
 */
function drawQrModules(ctx, modules, top, side) {
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(MARGIN, top, side, side);
  ctx.fillStyle = "#000000";
  modules.forEach((row, r) => row.forEach((dark, c) => {
    if (dark) ctx.fillRect(MARGIN + (c + 4) * QR_PX, top + (r + 4) * QR_PX, QR_PX, QR_PX);
  }));
}

/**
 * Escolhe a maior letra em que o endereço inteiro cabe no espaço.
 * @param {CanvasRenderingContext2D} ctx Contexto de desenho; sai com a fonte escolhida.
 * @param {string} url Endereço do post.
 * @param {number} width Largura livre.
 * @param {number} height Altura livre.
 * @returns {{lines: string[], line: number}} Linhas do endereço e a altura de cada uma.
 */
function fitAddress(ctx, url, width, height) {
  let fitted = null;
  for (const size of [17, 15, 13, 11, 9]) {
    ctx.font = `${size}px system-ui, sans-serif`;
    fitted = { lines: wrapTextLines(ctx, url, width, Infinity), line: Math.ceil(size * 1.4) };
    if (fitted.lines.length * fitted.line <= height) break;
  }
  return fitted;
}

/**
 * Desenha o endereço no pé da imagem: QR com o texto ao lado ou, se não couber num QR, só o texto.
 * @param {CanvasRenderingContext2D} ctx Contexto de desenho.
 * @param {string} url Endereço do post.
 * @returns {number} Topo do bloco, onde termina o espaço do texto.
 */
function drawAddress(ctx, url) {
  const bottom = STORY_CARD_HEIGHT - SAFE_Y;
  if (!url) return bottom;
  const modules = qrModules(url);
  const side = modules.length ? (modules.length + 8) * QR_PX : 0;
  const x = side ? MARGIN + side + 20 : MARGIN;
  const { lines, line } = fitAddress(ctx, url, STORY_CARD_WIDTH - MARGIN - x, side || 200);
  const height = Math.max(side, lines.length * line);
  if (side) drawQrModules(ctx, modules, bottom - side, side);
  ctx.fillStyle = "#cbd5e1";
  const first = bottom - height / 2 - (lines.length * line) / 2;
  lines.forEach((text, i) => ctx.fillText(text, x, first + (i + 0.75) * line));
  return bottom - height;
}

/**
 * Desenha a imagem 9:16 de uma publicação em um `<canvas>`, só com o que a pessoa escreveu, o endereço e a marca.
 * @param {object} post Publicação com `id`, `title`, `body`, `author`, `communityId` e/ou `canonicalUrl`.
 * @param {{mark?: HTMLImageElement|null}} [options={}] Marca oficial já carregada; sem ela, a imagem sai sem marca.
 * @returns {HTMLCanvasElement|null} Canvas renderizado ou `null` sem DOM.
 */
export function renderStoryCardCanvas(post, { mark = null } = {}) {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = STORY_CARD_WIDTH;
  canvas.height = STORY_CARD_HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  const url = post?.canonicalUrl || buildCanonicalTopicUrl(post?.id, { communityId: post?.communityId });
  drawCardBackground(ctx, STORY_CARD_WIDTH, STORY_CARD_HEIGHT);
  ctx.textAlign = "left";
  if (mark) ctx.drawImage(mark, MARGIN, SAFE_Y, MARK_SIZE, MARK_SIZE);
  const textBottom = drawAddress(ctx, url) - GAP;
  drawPostText(ctx, post, SAFE_Y + MARK_SIZE + GAP, textBottom);

  return canvas;
}

/**
 * Carrega a marca oficial do próprio app.
 * @returns {Promise<HTMLImageElement|null>} Imagem, ou `null` se falhar ou demorar.
 */
function loadBrandMark() {
  if (typeof Image === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    const timer = setTimeout(() => resolve(null), BRAND_WAIT_MS);
    const finish = (result) => {
      clearTimeout(timer);
      resolve(result);
    };
    img.onload = () => finish(img);
    img.onerror = () => finish(null);
    img.src = BRAND_MARK_SRC;
  });
}

/**
 * Dispara o download do canvas renderizado como imagem PNG.
 * @param {HTMLCanvasElement|null} canvas Canvas do card.
 * @param {string} [filename="story-card-vox.png"] Nome do arquivo PNG baixado.
 * @returns {void}
 */
export function downloadStoryCardPng(canvas, filename = "story-card-vox.png") {
  if (!canvas || typeof document === "undefined") return;
  const link = document.createElement("a");
  link.download = filename;
  link.href = canvas.toDataURL("image/png");
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

/**
 * Copia o card PNG para a área de transferência ou faz fallback para download direto.
 * @param {object} post Publicação a transformar em card.
 * @returns {Promise<{ ok: boolean, method?: string, reason?: string }>} Resultado da cópia/download.
 */
export async function copyStoryCardToClipboard(post) {
  const canvas = renderStoryCardCanvas(post, { mark: await loadBrandMark() });
  if (!canvas) return { ok: false, reason: "canvas_unavailable" };

  let imageCopied = false;
  if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
    try {
      const blob = await new Promise((res) => canvas.toBlob(res, "image/png"));
      if (blob) {
        await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
        imageCopied = true;
      }
    } catch {}
  }

  if (!imageCopied) {
    downloadStoryCardPng(canvas, `story-vox-${post?.id || "post"}.png`);
  }

  return { ok: true, imageCopied, canvas };
}
