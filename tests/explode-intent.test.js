/**
 * @file Texto levado a cada rede (`explode-intent.js`): só o que a pessoa escreveu (título, trecho, hashtags dela) e o
 * link, dentro do limite de cada rede, sem chamado, emoji nem hashtag do app.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import * as explode from "../client/js/explode-dispatch.js";
import { stripHtmlTags } from "../client/js/explode-intent.js";

const LINK = "https://yurikayel.github.io/vox/#/t/top_123";
const APP_WORDS = /mobiliza|explode|espalhe|algoritmo|veja e participe|democracia|vozdopovo|#vox\b|\p{Extended_Pictographic}/iu;

/** Texto de cada rede para o mesmo post. */
const textsFor = (post) => ({
  geral: explode.buildExplodeText({ ...post, url: LINK }),
  x: explode.buildTwitterExplodeText(post),
  bluesky: explode.buildBlueskyExplodeText({ ...post, url: LINK }),
});

test("explode - cada rede leva só título, trecho, hashtags da pessoa e link", () => {
  const body = `${"Reunião na quadra para falar da horta. ".repeat(5)}#Horta #Bairro`;
  const t = textsFor({ title: "Horta do bairro", body });
  assert.equal(t.geral, `Horta do bairro\n\n"${body.slice(0, 137)}…"\n\n${LINK}\n\n#Horta #Bairro`);
  assert.equal(t.x, `Horta do bairro — "${body.slice(0, 77)}…"\n\n#Horta #Bairro`);
  assert.equal(t.bluesky, `Horta do bairro — "${body.slice(0, 97)}…"\n\n${LINK}\n\n#Horta #Bairro`);
});

test("explode - post sem hashtag sai sem hashtag, emoji nem chamado do app", () => {
  const t = textsFor({ title: "Comunicado geral", body: "Sem tags aqui" });
  assert.equal(t.geral, `Comunicado geral\n\n"Sem tags aqui"\n\n${LINK}`);
  assert.equal(t.x, 'Comunicado geral — "Sem tags aqui"');
  assert.equal(t.bluesky, `Comunicado geral — "Sem tags aqui"\n\n${LINK}`);
  for (const [rede, text] of Object.entries(t)) assert.doesNotMatch(text.replace(LINK, ""), APP_WORDS, rede);
});

test("explode - post sem título não ganha título do app; sem nada, vai só o link", () => {
  assert.deepEqual(textsFor({ title: "  ", body: "Só o texto" }), {
    geral: `"Só o texto"\n\n${LINK}`,
    x: '"Só o texto"',
    bluesky: `"Só o texto"\n\n${LINK}`,
  });
  assert.deepEqual(textsFor({}), { geral: LINK, x: "", bluesky: LINK });
});

test("explode - hashtag que já aparece no trecho não se repete no fim", () => {
  const t = textsFor({ title: "Horta", body: "Hoje tem #Horta" });
  for (const [rede, text] of Object.entries(t)) assert.equal(text.match(/#Horta/g).length, 1, rede);
});

test("explode - corte no meio de uma hashtag não cria outra hashtag", () => {
  for (const [rede, max] of [["geral", 137], ["x", 77], ["bluesky", 97]]) {
    const text = textsFor({ title: "T", body: `${"a".repeat(max - 5)} #SalarioDigno ${"b".repeat(60)}` })[rede];
    assert.deepEqual(text.replace(LINK, "").match(/#[a-z]+/gi), ["#SalarioDigno"], rede);
  }
});

test("explode - âncora de link, entidade e número não viram hashtag", () => {
  const body = `${"x ".repeat(90)}https://exemplo.org/a#parte &#39; #123 #Feira`;
  for (const [rede, text] of Object.entries(textsFor({ title: "T", body }))) {
    assert.deepEqual(text.replace(LINK, "").match(/#\w+/g), ["#Feira"], rede);
  }
});

test("explode - título enorme respeita o limite de cada rede", () => {
  const t = textsFor({ title: "título longo ".repeat(40), body: "corpo #Feira" });
  assert.ok(t.x.length <= 220, String(t.x.length));
  assert.ok(t.bluesky.length <= 280, String(t.bluesky.length));
  for (const text of [t.x, t.bluesky]) assert.ok(text.includes("#Feira"));
  assert.ok(t.bluesky.includes(LINK));
});

test("explode - a dica da folha descreve o que vai na mensagem", () => {
  const html = explode.buildExplodeSheetHtml({ id: "post_dica", title: "Dica" });
  assert.ok(html.includes("Vai o título, um trecho do texto, as hashtags do post e o link."));
  assert.ok(!html.includes("Mensagem pronta"));
});

test("explode - buildTwitterExplodeText formats concise tweet under character limits", () => {
  const tw = explode.buildTwitterExplodeText({
    title: "Voto Popular na Praça contra a escala 6x1 e pelos direitos",
    body: "Vamos defender o salário mínimo e a soberania popular! Mais de mil trabalhadores reunidos hoje em São Paulo. #SalarioDigno #6x1Nao",
  });
  assert.ok(tw.startsWith("Voto Popular na Praça"));
  assert.ok(tw.includes("#SalarioDigno"));
  assert.ok(tw.length <= 220);
});

test("explode - buildBlueskyExplodeText formats post under 290 characters", () => {
  const bsky = explode.buildBlueskyExplodeText({
    title: "Voto Popular na Praça contra a escala 6x1 e pelos direitos",
    body: "Vamos defender o salário mínimo e a soberania popular! Mais de mil trabalhadores reunidos hoje em São Paulo. #SalarioDigno #6x1Nao",
    url: "https://yurikayel.github.io/vox/#/t/top_bsky_123",
  });
  assert.ok(bsky.includes("https://yurikayel.github.io/vox/#/t/top_bsky_123"));
  assert.ok(bsky.includes("#SalarioDigno"));
  assert.ok(bsky.length <= 290);
});

const FAMILY = "👨‍👩‍👧‍👦";
const LONG_LINK = `${LINK}?c=${"comunidade-do-bairro-".repeat(6)}`;
/** Tamanho como o Bluesky conta: grafemas. */
const graphemeCount = (text) => [...new Intl.Segmenter("pt-BR", { granularity: "grapheme" }).segment(text)].length;

test("explode - Bluesky: endereço longo e duas hashtags cabem no limite, com o endereço inteiro", () => {
  const body = "Reunião #HortaComunitariaDoBairro #AssembleiaDeMoradores";
  for (const url of [LINK, LONG_LINK, `${LINK}?c=${"x".repeat(190)}`]) {
    for (const post of [{ title: "título longo ".repeat(40), body }, { title: "", body: `${"texto longo ".repeat(40)}${body}` }]) {
      const text = explode.buildBlueskyExplodeText({ ...post, url });
      assert.ok(graphemeCount(text) <= 280, `${graphemeCount(text)} com endereço de ${url.length}`);
      assert.ok(text.split("\n\n").includes(url), "endereço inteiro");
      assert.ok(/^"?t/.test(text), "leva o começo do texto da pessoa");
    }
  }
  const text = explode.buildBlueskyExplodeText({ title: "título longo ".repeat(40), body, url: LONG_LINK });
  assert.ok(text.endsWith("#HortaComunitariaDoBairro #AssembleiaDeMoradores"));
});

test("explode - Bluesky: endereço que toma o limite sozinho vai inteiro e sem mais nada", () => {
  const url = `${LINK}?c=${"x".repeat(300)}`;
  assert.equal(explode.buildBlueskyExplodeText({ title: "Horta", body: "Oi #Feira", url }), url);
});

test("explode - Bluesky conta grafemas: emoji composto vale 1 e não é partido", () => {
  const short = explode.buildBlueskyExplodeText({ title: FAMILY.repeat(60), body: "", url: LINK });
  assert.equal(short, `${FAMILY.repeat(60)}\n\n${LINK}`);
  for (const [rede, text] of Object.entries(textsFor({ title: FAMILY.repeat(400), body: FAMILY.repeat(300) }))) {
    assert.doesNotMatch(text.replaceAll(FAMILY, ""), /\p{Extended_Pictographic}|\u200d/u, rede);
  }
});

test("explode - nenhuma rede recebe espaço antes das reticências", () => {
  for (let pad = 0; pad < 12; pad++) {
    const words = `${"a".repeat(pad)} ${"palavra comprida ".repeat(40)}`.trim();
    for (const [rede, text] of Object.entries(textsFor({ title: words, body: `x${words}` }))) assert.doesNotMatch(text, /\s…|……/, rede);
  }
});

test("explode - < e > escritos pela pessoa ficam; marcação HTML sai", () => {
  assert.equal(stripHtmlTags("Amo a horta <3 e 5 > 4 #Horta"), "Amo a horta <3 e 5 > 4 #Horta");
  assert.equal(stripHtmlTags("<p>Oi <b>gente</b></p>"), "Oi gente");
});

const TWO_LINES = "Mutirão da horta no sábado\nTragam luvas e água. #Horta";
const LONG_LINE = "Hoje a associação de moradores se reuniu na quadra para decidir como cuidar da horta comunitária durante todo o verão e quem fica com a chave";

test("explode - corpo que começa pelo título: cada trecho aparece uma vez só", () => {
  for (const [rede, text] of Object.entries(textsFor({ title: "Mutirão da horta no sábado", body: TWO_LINES }))) {
    assert.equal(text.match(/Mutirão da horta/g).length, 1, rede);
    assert.match(text, /^Mutirão da horta no sábado(\n\n| — )"Tragam luvas e água\. #Horta"/, rede);
  }
  for (const [rede, text] of Object.entries(textsFor({ title: LONG_LINE.slice(0, 120), body: LONG_LINE }))) {
    assert.equal(text.match(/Hoje a associação/g).length, 1, `${rede}, título cortado em 120`);
  }
  assert.equal(explode.buildExplodeText({ title: "Oi gente", body: "Oi gente", url: LINK }), `Oi gente\n\n${LINK}`);
});

test("explode - link da pessoa vai inteiro ou não vai, em qualquer ponto do corte", () => {
  const link = "https://exemplo.org/horta/fotos-do-mutirao?dia=12";
  for (let pad = 1; pad < 300; pad += 3) {
    const words = `${"palavra ".repeat(40).slice(0, pad).trim()} ${link} e mais ${"texto ".repeat(60)}`;
    for (const post of [{ title: "T", body: words }, { title: words, body: "" }, { title: "", body: words }]) {
      for (const [rede, text] of Object.entries(textsFor(post))) {
        const rest = text.replaceAll(LINK, "").replaceAll(`${link} `, "");
        assert.doesNotMatch(rest, /https?:|exemplo\.org/, `${rede}, ${pad}`);
        assert.doesNotMatch(rest, /— "?…/, `${rede}, ${pad}`);
      }
    }
  }
});

test("explode - Telegram e Threads recebem o endereço uma vez", () => {
  const post = { title: "Horta", body: "Oi #Feira" };
  const text = explode.buildExplodeText({ ...post, url: LINK });
  for (const rede of ["telegram", "threads", "facebook"]) {
    const target = new URL(explode.resolveBurstTargetUrl(rede, text, LINK, post));
    const all = [...target.searchParams.values()].join("\n");
    assert.equal(all.split(LINK).length - 1, 1, rede);
    assert.match(all, /Horta[^]*#Feira/, rede);
  }
});

test("explode - \"<\" seguido de letra sem \">\" não apaga o resto do texto", () => {
  for (const text of ["Se a<b então soma. #Horta", "nota <importante leiam tudo", "x <b y <c z", "fim <a"]) assert.equal(stripHtmlTags(text), text);
  assert.equal(stripHtmlTags('a <a href="x">b</a> <br/>c <!-- d -->e <f'), "a b c e <f");
});
