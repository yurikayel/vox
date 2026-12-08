/**
 * @file Injeta `dungeon-layout.css` e as folhas `sv-*.css` das telas v4 sob demanda (fora do precache civil).
 * @module dungeon/dungeon-layout-style
 */

import { watchTokenTrayStyles } from "./token-tray-style.js";

const LINK_ID = "dungeon-layout-stylesheet";

/**
 * Folhas por tela da UI v4: `{ id, href }`, cada uma com o próprio id de `<link>`. A fatia que cria uma folha acrescenta
 * só a sua linha aqui, junto com o arquivo em `client/css/`.
 * @type {ReadonlyArray<{ id: string, href: string }>}
 */
export const SV_SHEETS = Object.freeze([
  { id: "sv-camp-stylesheet", href: "css/sv-camp.css" },
  { id: "sv-estados-stylesheet", href: "css/sv-estados.css" },
  { id: "sv-rolagens-stylesheet", href: "css/sv-rolagens.css" },
  { id: "sv-ficha-stylesheet", href: "css/sv-ficha.css" },
  { id: "sv-primeira-mesa-stylesheet", href: "css/sv-primeira-mesa.css" },
  { id: "sv-mesa-visual-stylesheet", href: "css/sv-mesa-visual.css" },
  { id: "sv-mesa-mapa-stylesheet", href: "css/sv-mesa-mapa.css" },
  { id: "sv-mesa-token-stylesheet", href: "css/sv-mesa-token.css" },
  { id: "sv-mesa-alvos-stylesheet", href: "css/sv-mesa-alvos.css" },
  { id: "sv-mesa-dados-stylesheet", href: "css/sv-mesa-dados.css" },
  { id: "sv-mesa-denunciar-stylesheet", href: "css/sv-mesa-denunciar.css" },
  { id: "sv-mesa-cartas-stylesheet", href: "css/sv-mesa-cartas.css" },
]);

function linkSheet(doc, id, href) {
  if (doc.getElementById(id)) return;
  const link = doc.createElement("link");
  link.id = id;
  link.rel = "stylesheet";
  link.href = href;
  doc.head.appendChild(link);
}

/**
 * Linka cada folha da lista no documento, uma vez (idempotente).
 *
 * @param {Document} [doc=document] Documento alvo.
 * @param {ReadonlyArray<{ id: string, href: string }>} [sheets=SV_SHEETS] Folhas a linkar.
 * @returns {void}
 */
export function ensureSvSheets(doc = document, sheets = SV_SHEETS) {
  if (!doc?.head) return;
  for (const sheet of sheets) linkSheet(doc, sheet.id, sheet.href);
}

/**
 * Garante que a folha de layout da Mesa e as folhas `sv-*.css` estão linkadas no documento.
 *
 * @param {Document} [doc=document] Documento alvo.
 * @param {ReadonlyArray<{ id: string, href: string }>} [sheets=SV_SHEETS] Folhas `sv-*.css` a linkar junto do layout.
 * @returns {void}
 */
export function ensureDungeonLayoutStyles(doc = document, sheets = SV_SHEETS) {
  watchTokenTrayStyles(doc);
  if (!doc?.head) return;
  /* Relativo à URL do cliente (`client/` servido na raiz); ver `client/DEV.md` se houver `<base href>`. */
  linkSheet(doc, LINK_ID, "css/dungeon-layout.css");
  ensureSvSheets(doc, sheets);
}
