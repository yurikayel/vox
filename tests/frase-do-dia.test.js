/**
 * @file Frase do dia: acervo de domínio público (autor, fonte, ano da morte, sem duplicata, sem apócrifas conhecidas),
 * escolha determinística por data local e cartão-homenagem: sem rótulo visível, com nome para leitor de tela, retrato
 * com `alt`, monograma quando não há foto, fotos livres e leves fora do precache, e CSS sem fonte nem cor fora do contrato.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { FRASES, FOTOS_AUTORES, MORTE_MAXIMA_ACEITA } from "../client/js/data/frases-dominio-publico.js";
import { fraseDoDia, formatarAno, monogramaDoAutor, numeroDoDiaLocal, renderFraseDoDia } from "../client/js/render/frase-do-dia.js";

const ler = (caminho) => fs.readFileSync(new URL(`../${caminho}`, import.meta.url), "utf8");
const DIAS_DO_CICLO = Array.from({ length: FRASES.length }, (_, i) => new Date(2026, 0, 1 + i, 12));
const cartaoComFoto = () => DIAS_DO_CICLO.map((d) => renderFraseDoDia(d)).find((h) => h.includes("<img"));
const cartaoSemFoto = () => DIAS_DO_CICLO.map((d) => renderFraseDoDia(d)).find((h) => !h.includes("<img"));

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

test("o cartão é uma região nomeada só para leitor de tela, com citação e fonte", () => {
  const html = renderFraseDoDia(new Date(2026, 11, 8, 12));
  assert.match(html, /<aside class="sv-frase" aria-labelledby="sv-frase-titulo">/);
  assert.match(html, /<h2 id="sv-frase-titulo" class="sr-only">Frase do dia(, de [^<]+|: texto oficial)<\/h2>/);
  assert.match(html, /<blockquote[^>]*><p>.+<\/p><\/blockquote>/s);
  assert.match(html, /<figcaption[^>]*>.*<cite>.+<\/cite>/s);
});

test("o rótulo \"Frase do dia\" não aparece na tela, em nenhum dia do ciclo", () => {
  for (const d of DIAS_DO_CICLO) {
    const visivel = renderFraseDoDia(d).replace(/<(\w+)[^>]*class="sr-only"[^>]*>.*?<\/\1>/gs, "").replace(/<[^>]+>/g, " ");
    assert.doesNotMatch(visivel, /frase do dia/i);
  }
});

test("o retrato tem alt com o nome do autor, tamanho fixo, carga preguiçosa e fallback de erro", () => {
  const html = cartaoComFoto();
  const [, alt] = html.match(/<img[^>]*alt="Retrato de ([^"]+)"/);
  assert.match(html, /<span class="sv-frase-autor">/);
  assert.ok(html.includes(`<span class="sv-frase-autor">${alt}</span>`), "o alt leva o mesmo nome da legenda");
  for (const atributo of ['width="100"', 'height="125"', 'loading="lazy"', 'decoding="async"', "data-fallback-next"]) assert.ok(html.includes(atributo), atributo);
  assert.match(html, /src="images\/autores\/[a-z-]+\.webp"/);
  assert.match(html, /<img[^>]*>\s*<span class="sv-frase-monograma" aria-hidden="true">/, "o monograma vem logo depois da foto, para o fallback");
});

test("sem foto livre o cartão mostra só o monograma, sem imagem", () => {
  const html = cartaoSemFoto();
  assert.ok(html, "algum autor do acervo não tem foto");
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /<div class="sv-frase-retrato"><span class="sv-frase-monograma" aria-hidden="true">[^<]+<\/span><\/div>/);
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

/** Trecho do CSS do cartão (do comentário de abertura ao fim do arquivo). */
const cssDoCartao = () => {
  const css = ler("client/css/sv-agora.css");
  return css.slice(css.indexOf("/* Frase do dia (Praça)"));
};
const tokens = () => ler("client/css/sv-tokens.css");

/** Luminância relativa de `#rrggbb` (WCAG 2.x). */
const luminancia = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
  .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  .reduce((acc, c, i) => acc + c * [0.2126, 0.7152, 0.0722][i], 0);
const contraste = (a, b) => (Math.max(luminancia(a), luminancia(b)) + 0.05) / (Math.min(luminancia(a), luminancia(b)) + 0.05);

test("o texto do cartão tem contraste de pelo menos 4,5:1 sobre o fundo sólido, nos dois temas", () => {
  const cor = (nome) => tokens().match(new RegExp(`--sv-frase-${nome}:\\s*(#[0-9a-f]{6})`, "i"))[1];
  for (const texto of ["texto", "suave"]) assert.ok(contraste(cor(texto), cor("fundo")) >= 4.5, `--sv-frase-${texto}`);
  assert.doesNotMatch(cssDoCartao().replace(/\/\*.*?\*\//gs, ""), /var\(--sa-/, "o cartão não depende de token de tema");
});

test("o CSS do cartão usa só a pilha serifada do app, sem fonte nova, sem movimento e com forced-colors", () => {
  const css = cssDoCartao();
  assert.doesNotMatch(css, /@font-face|@import|url\(|fonts\.googleapis/);
  const familias = [...css.matchAll(/font-family:\s*([^;]+);/g)].map((m) => m[1]);
  assert.ok(familias.length > 0 && familias.every((f) => f === "var(--font-epigraphic)"), familias.join(" | "));
  assert.doesNotMatch(css, /\b(transition|animation)\b/);
  assert.match(css, /@media \(forced-colors: active\)/);
  const foto = css.match(/\.sv-frase-foto \{[^}]*\}/)[0];
  assert.match(foto, /filter: grayscale\(1\) sepia\(0?\.\d+\)/, "retrato em preto e branco com sépia suave, nunca colorido");
  assert.doesNotMatch(css.slice(css.indexOf("@media (forced-colors")), /filter:/, "forced-colors não tira o filtro da foto");
  assert.doesNotMatch(css, /\bbutton\b|cursor:\s*pointer|:hover/, "o cartão não tem controle interativo");
});
