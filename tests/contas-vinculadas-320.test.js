/**
 * @file Linha de rede em "Contas vinculadas" sem texto cortado a 320 px: com o botão "Conectar" na terceira coluna, a
 * coluna do texto ficava com 57 px e "Não conectado" (88 px) era cortado com reticências, sem alternativa. Nas telas
 * estreitas o botão desce para uma linha própria, e o subtítulo quebra em vez de cortar (medido em Chromium: sem corte a
 * 320, 360 e 390 px). O subtítulo usa a cascata de `helpers/css-cascata.js`; a regra do celular tem `:has` e `@media`,
 * que a cascata não lê, e é conferida pelo bloco `@media` lido das folhas (condição incluída).
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { buildChain, cascade } from "./helpers/css-cascata.js";
import { blocks, readSheet } from "./helpers/css-tema.js";

const SHEETS = ["style.css", "agora.css", "sv-agora.css"];
const ROW = "html > body > div.app-layout.agora-ui > div.linked-accounts-screen > ul.link-list > li.link-row.linked-network-card > div.link-row-main";
const LAST = (selector) => selector.trim().split(/\s+/).slice(-1)[0];
const BASE_3_COLS = "32px minmax(0, 1fr) auto";
const PHONE_2_COLS = "32px minmax(0, 1fr)";

/** Declaração que vence para `prop` no subtítulo da rede (ancestrais, especificidade e ordem das folhas contam). */
const subtitle = (prop) => cascade(buildChain(`${ROW} > div.link-text > span.link-sub`), [prop]);

/** Valor de `prop` num corpo de regra, ou `null`. */
function declOf(body, prop) {
  return body.match(new RegExp(`(?:^|;|\\s)${prop}\\s*:\\s*([^;]+)`))?.[1].trim() ?? null;
}

/** Todas as regras que citam `needle`: `{ file, media, selector, body }`, com o prelúdio do `@media` quando há. */
function rulesMentioning(needle) {
  const out = [];
  for (const file of SHEETS) {
    for (const top of blocks(readSheet(file))) {
      const inner = top.selector.startsWith("@media") ? blocks(top.body) : [top];
      const media = top.selector.startsWith("@media") ? top.selector : null;
      for (const r of inner) if (r.selector.includes(needle)) out.push({ file, media, selector: r.selector, body: r.body });
    }
  }
  return out;
}

test("o subtítulo da conta quebra de linha em vez de cortar com reticências", () => {
  assert.equal(subtitle("white-space")?.value, "normal");
  assert.equal(subtitle("overflow-wrap")?.value, "break-word");
  assert.equal(subtitle("text-overflow"), null, "nenhuma regra põe reticências no subtítulo");
});

test("fora das telas estreitas a linha segue com 3 colunas (texto, botão) e nenhuma regra mais forte a muda", () => {
  const grids = rulesMentioning("link-row-main").filter((r) => !r.media && declOf(r.body, "grid-template-columns"));
  const connect = grids.filter((r) => r.selector.includes(":has("));
  assert.equal(connect.length, 1, `regras de grade da linha com botão: ${connect.map((r) => r.selector).join(" | ")}`);
  assert.equal(declOf(connect[0].body, "grid-template-columns"), BASE_3_COLS);
  assert.deepEqual(grids.map((r) => r.selector).sort(), [".link-row-main", ".link-row-main:has(.btn-link-connect)"]);
});

/** O bloco `@media` do celular que desce o botão "Conectar" para a linha de baixo. */
function phoneBlock() {
  const hit = rulesMentioning(".btn-link-connect").filter((r) => r.media && declOf(r.body, "grid-column"));
  assert.equal(hit.length, 1, "uma regra de celular põe o botão na linha de baixo");
  return hit[0];
}

test("a condição do celular é max-width em em (acompanha a fonte do usuário) e cobre 360 px", () => {
  const m = phoneBlock().media.match(/^@media\s*\(\s*max-width:\s*([\d.]+)(em|px)\s*\)$/);
  assert.ok(m, `condição inesperada: ${phoneBlock().media}`);
  assert.equal(m[2], "em", "em px a linha volta a 3 colunas com a fonte raiz grande");
  const em = Number(m[1]);
  // piso 22 em: a 16 px o texto de 88 px só cabe com 352 px; 22,5 em é os 360 px de antes. Com a fonte raiz de 24 px o texto ainda quebrava até 432 px (18 em)
  assert.ok(em >= 22 && em <= 30, `max-width: ${em}em fora de 22–30em`);
});

test("no celular a linha com 'Conectar' tem 2 colunas e o botão ocupa a linha de baixo, visível", () => {
  const { file, media } = phoneBlock();
  const inMedia = rulesMentioning("link-row-main").concat(rulesMentioning(".btn-link-connect")).filter((r) => r.media === media && r.file === file);
  const row = inMedia.find((r) => r.selector.includes(":has(.btn-link-connect)"));
  assert.equal(declOf(row.body, "grid-template-columns"), PHONE_2_COLS);
  const button = inMedia.find((r) => LAST(r.selector) === ".btn-link-connect");
  assert.equal(declOf(button.body, "grid-column"), "1 / -1");
  assert.ok(!inMedia.some((r) => /display\s*:\s*none|visibility\s*:\s*hidden/.test(r.body)), "o botão não some no celular");
  // CSS morto: nenhuma regra fora do @media (mais forte ou depois do bloco) pode recolocar o botão ou as colunas
  const forte = rulesMentioning(".btn-link-connect").filter((r) => !r.media && (declOf(r.body, "grid-column") || declOf(r.body, "grid-template-columns")));
  assert.deepEqual(forte.map((r) => r.selector), [".link-row-main:has(.btn-link-connect)"], "só a regra base de 3 colunas fica fora do @media");
});
