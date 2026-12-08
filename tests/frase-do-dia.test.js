/**
 * @file Frase do dia: acervo de domínio público (autor, fonte, ano da morte, sem duplicata, sem apócrifas conhecidas),
 * escolha determinística por data local e cartão acessível, escapado e sem rede.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { FRASES, MORTE_MAXIMA_ACEITA } from "../client/js/data/frases-dominio-publico.js";
import { fraseDoDia, formatarAno, numeroDoDiaLocal, renderFraseDoDia } from "../client/js/render/frase-do-dia.js";

const TEMAS = ["politica", "literatura", "direitos", "ciencia", "resistencia"];
const norm = (s) => s.toLowerCase().replace(/\s+/g, " ").trim();

test("acervo tem de 60 a 100 itens", () => {
  assert.ok(FRASES.length >= 60 && FRASES.length <= 100, `itens: ${FRASES.length}`);
});

test("todo item tem texto, autor, fonte, ano e tema válidos", () => {
  for (const f of FRASES) {
    for (const campo of ["id", "texto", "autor", "obra"]) assert.ok(typeof f[campo] === "string" && f[campo].trim(), `${f.id}: ${campo}`);
    assert.ok(Number.isInteger(f.ano), `${f.id}: ano`);
    assert.ok(TEMAS.includes(f.tema), `${f.id}: tema`);
    assert.match(f.id, /^[a-z0-9-]+$/, `${f.id}: id ascii`);
  }
});

test("autor morto há mais de 70 anos ou texto oficial sem proteção", () => {
  for (const f of FRASES) {
    if (f.oficial) {
      assert.equal(f.morte, null, `${f.id}: texto oficial não leva morte`);
      continue;
    }
    assert.ok(Number.isInteger(f.morte), `${f.id}: ano de morte do autor`);
    assert.ok(f.morte <= MORTE_MAXIMA_ACEITA, `${f.id}: morte ${f.morte} fora do domínio público`);
  }
});

test("sem duplicata de id nem de texto, e todos os temas presentes com folga", () => {
  assert.equal(new Set(FRASES.map((f) => f.id)).size, FRASES.length);
  assert.equal(new Set(FRASES.map((f) => norm(f.texto))).size, FRASES.length);
  for (const t of TEMAS) assert.ok(FRASES.filter((f) => f.tema === t).length >= 6, `tema ${t}`);
});

test("apócrifas conhecidas ficam de fora", () => {
  const proibidas = [/defenderei até a morte/i, /triunfo do mal basta/i, /e pur si muove/i, /somos o que repetidamente fazemos/i];
  for (const f of FRASES) for (const re of proibidas) assert.doesNotMatch(f.texto, re, f.id);
});

test("a escolha é determinística pela data local e dá a volta no acervo", () => {
  const a = fraseDoDia(new Date(2026, 11, 8, 0, 5));
  const b = fraseDoDia(new Date(2026, 11, 8, 23, 55));
  assert.equal(a.id, b.id, "mesma data local, mesma frase");
  const amanha = fraseDoDia(new Date(2026, 11, 9, 12));
  assert.notEqual(amanha.id, a.id);
  const volta = fraseDoDia(new Date(2026, 11, 8 + FRASES.length, 12));
  assert.equal(volta.id, a.id);
  assert.equal(numeroDoDiaLocal(new Date(2026, 11, 9)) - numeroDoDiaLocal(new Date(2026, 11, 8)), 1);
});

test("data inválida ou acervo vazio não quebra", () => {
  assert.equal(fraseDoDia(new Date("x")), null);
  assert.equal(fraseDoDia(new Date(2026, 0, 1), []), null);
});

test("formatarAno cobre era comum, a.C. e aproximado", () => {
  assert.equal(formatarAno(1881), "1881");
  assert.equal(formatarAno(-330, true), "c. 330 a.C.");
  assert.equal(formatarAno(-51), "51 a.C.");
});

test("o cartão é uma região nomeada, com citação, fonte e sem rede nem emoji", () => {
  const html = renderFraseDoDia(new Date(2026, 11, 8, 12));
  assert.match(html, /<aside class="sv-frase" aria-labelledby="sv-frase-titulo">/);
  assert.match(html, /<h2 id="sv-frase-titulo"[^>]*>Frase do dia<\/h2>/);
  assert.match(html, /<blockquote[^>]*><p>.+<\/p><\/blockquote>/s);
  assert.match(html, /<figcaption[^>]*>.*<cite>.+<\/cite>/s);
  assert.doesNotMatch(html, /https?:|<img|<script|\p{Extended_Pictographic}/u);
});
