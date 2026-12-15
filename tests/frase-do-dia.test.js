/**
 * @file Acervo do post memento: domínio público (autor, fonte, ano da morte, sem duplicata, sem apócrifas conhecidas),
 * escolha determinística da citação do dia por data local, o cartão da Praça, e fotos livres e leves fora do precache.
 * O HTML do cartão é conferido em `tests/memento-post.test.js` e o CSS em `tests/memento-post-css.test.js`.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { FRASES, FOTOS_AUTORES, MORTE_MAXIMA_ACEITA } from "../client/js/data/frases-dominio-publico.js";
import { fraseDoDia, formatarAno, monogramaDoAutor, numeroDoDiaLocal, renderFraseDoDia } from "../client/js/render/frase-do-dia.js";

const ler = (caminho) => fs.readFileSync(new URL(`../${caminho}`, import.meta.url), "utf8");
const DIAS_DO_CICLO = Array.from({ length: FRASES.length }, (_, i) => new Date(2026, 0, 1 + i, 12));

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

test("o cartão da Praça é o post memento da citação do dia, com o estado de guardado", () => {
  const dia = new Date(2026, 11, 8, 12);
  const f = fraseDoDia(dia);
  const html = renderFraseDoDia(dia);
  assert.ok(html.startsWith(`<article class="sv-memento" data-memento-id="${f.id}">`));
  assert.match(html, /aria-pressed="false"/);
  const vistos = [];
  assert.match(renderFraseDoDia(dia, (id) => vistos.push(id) > 0), /aria-pressed="true"/);
  assert.deepEqual(vistos, [`memento:${f.id}`]);
  assert.equal(renderFraseDoDia(new Date("x")), "");
});

test("o rótulo \"Frase do dia\" e a nota de tradução não aparecem em nenhum dia do ciclo", () => {
  for (const d of DIAS_DO_CICLO) assert.doesNotMatch(renderFraseDoDia(d), /frase do dia|tradução própria/i);
});

test("nenhum cartão do ciclo leva URL externa, script, emoji nem ponto duplicado", () => {
  for (const d of DIAS_DO_CICLO) {
    const html = renderFraseDoDia(d);
    assert.doesNotMatch(html, /https?:|\/\/|<script|\p{Extended_Pictographic}/u);
    assert.doesNotMatch(html, /[^.]\.\.(?!\.)/, "ponto duplicado na legenda");
  }
});

test("monograma: iniciais do nome e do último sobrenome, § para texto oficial", () => {
  assert.equal(monogramaDoAutor("Machado de Assis"), "MA");
  assert.equal(monogramaDoAutor("Étienne de La Boétie"), "ÉB");
  assert.equal(monogramaDoAutor("Sócrates, em Platão"), "S");
  assert.equal(monogramaDoAutor("Cícero"), "C");
  assert.equal(monogramaDoAutor("Texto oficial"), "§");
});

/** Largura e altura do WebP com perdas (`VP8 `); `null` se o arquivo não é esse formato. */
function dimensoesWebp(buf) {
  if (buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WEBP" || buf.toString("ascii", 12, 16) !== "VP8 ") return null;
  return [buf.readUInt16LE(26) & 0x3fff, buf.readUInt16LE(28) & 0x3fff];
}

test("cada retrato é um WebP 200×250 de até 25 KB, de um autor do acervo, e nenhum arquivo sobra", () => {
  const autores = new Set(FRASES.map((f) => f.autor));
  const arquivos = Object.entries(FOTOS_AUTORES).map(([autor, nome]) => {
    assert.ok(autores.has(autor), `${autor} não está no acervo`);
    assert.match(nome, /^[a-z0-9-]+$/);
    const buf = fs.readFileSync(new URL(`../client/images/autores/${nome}.webp`, import.meta.url));
    assert.ok(buf.length <= 25 * 1024, `${nome}: ${buf.length} bytes`);
    assert.deepEqual(dimensoesWebp(buf), [200, 250], nome);
    return `${nome}.webp`;
  });
  const naPasta = fs.readdirSync(new URL("../client/images/autores/", import.meta.url));
  assert.deepEqual([...naPasta].sort(), [...arquivos].sort());
});

test("só autor falecido há mais de 70 anos tem foto, e nenhum texto oficial", () => {
  for (const f of FRASES) {
    if (!FOTOS_AUTORES[f.autor]) continue;
    assert.ok(!f.oficial && f.morte <= MORTE_MAXIMA_ACEITA, `${f.autor}: foto de autor fora do domínio público`);
  }
});

test("toda foto tem linha de atribuição com licença livre e origem na Commons", () => {
  const doc = ler("docs/legal/atribuicoes-fotos-autores.md");
  for (const nome of Object.values(FOTOS_AUTORES)) {
    const linha = doc.split("\n").find((l) => l.includes(`\`images/autores/${nome}.webp\``));
    assert.ok(linha, `${nome}: sem linha em docs/legal/atribuicoes-fotos-autores.md`);
    assert.match(linha, /\| (Domínio público|CC0 1\.0[^|]*) \|/, `${nome}: licença`);
    assert.match(linha, /<https:\/\/commons\.wikimedia\.org\/wiki\/File:[^>\s]+>/, `${nome}: origem`);
  }
});

test("as fotos ficam fora do precache e do cache da versão", () => {
  assert.doesNotMatch(ler("client/sw.js"), /images\/autores/);
});
