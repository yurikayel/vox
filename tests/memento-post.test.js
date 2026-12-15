/**
 * @file Post memento: slug do autor, as três últimas palavras presas, o HTML do cartão quadrado (link que cobre o
 * cartão, dois botões fora dele, sem datas, sem rótulo de "memorial" nem nota de tradução) e o agrupamento por autor
 * usado no perfil memento.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { FRASES, FOTOS_AUTORES, slugDoAutor } from "../client/js/data/frases-dominio-publico.js";
import { autorDoSlug, mementosDoAutor } from "../client/js/data/mementos.js";
import { mementoSaveId, monogramaDoAutor, prenderUltimas, renderMementoPost } from "../client/js/render/frase-do-dia.js";

const NBSP = " ";
const comFoto = () => FRASES.find((f) => FOTOS_AUTORES[f.autor]);
const semFoto = () => FRASES.find((f) => !FOTOS_AUTORES[f.autor]);
/** Texto visível do cartão sem a linha da fonte (a obra leva o ano dela, que pode coincidir com o da morte). */
const visivelSemFonte = (html) => html.replace(/<p class="sv-memento-fonte">.*?<\/p>/s, "").replace(/<[^>]+>/g, " ");

test("slugDoAutor: sem acento, minúsculas e hífen; texto oficial tem slug próprio", () => {
  assert.equal(slugDoAutor("Mary Wollstonecraft"), "mary-wollstonecraft");
  assert.equal(slugDoAutor("Texto oficial"), "texto-oficial");
  assert.equal(slugDoAutor("Étienne de La Boétie"), "etienne-de-la-boetie");
  assert.equal(slugDoAutor("Sócrates, em Platão"), "socrates-em-platao");
  const autores = [...new Set(FRASES.map((f) => f.autor))];
  assert.equal(new Set(autores.map(slugDoAutor)).size, autores.length, "todo autor do acervo tem slug único");
  for (const a of autores) assert.match(slugDoAutor(a), /^[a-z0-9]+(-[a-z0-9]+)*$/, a);
});

test("prenderUltimas une as três últimas palavras com espaço que não quebra", () => {
  const t = prenderUltimas("Não desejo que tenham poder sobre os homens, mas sobre si mesmas.");
  assert.ok(t.endsWith(`sobre${NBSP}si${NBSP}mesmas.`), t);
  assert.ok(t.startsWith("Não desejo que"), "o começo segue com espaço comum");
  assert.equal(prenderUltimas("No princípio era a ação."), "No princípio era a ação.", "até 5 palavras volta igual");
});

test("o cartão de cada frase do acervo: link único, dois botões fora dele, sem datas e sem rótulos proibidos", () => {
  for (const f of FRASES) {
    const html = renderMementoPost(f);
    assert.doesNotMatch(html, /tradução própria|memorial|frase do dia/i, f.id);
    const visivel = visivelSemFonte(html);
    if (f.morte !== null) assert.doesNotMatch(visivel, new RegExp(`\\b${Math.abs(f.morte)}\\b`), `${f.id}: ano da morte`);
    const links = html.match(/<a class="sv-memento-link"[^>]*>/g) || [];
    assert.equal(links.length, 1, f.id);
    assert.ok(links[0].includes(`href="#/memento/${slugDoAutor(f.autor)}"`), f.id);
    assert.match(links[0], /aria-label="[^"]+, abrir perfil"/);
    assert.match(html, /<button type="button" class="sv-memento-acao" data-memento-share aria-label="Compartilhar"/);
    assert.match(html, /<button type="button" class="sv-memento-acao" data-memento-save aria-label="Guardar" aria-pressed="false"/);
    assert.doesNotMatch(html, /<a class="sv-memento-link"[^>]*>[^]*?<button[^]*?<\/a>/, `${f.id}: botão dentro do link`);
    assert.match(html, new RegExp(`<article class="sv-memento" data-memento-id="${f.id}">`));
    assert.match(html, /<blockquote class="sv-memento-texto"><p>.+<\/p><\/blockquote>/s);
    assert.match(html, /<p class="sv-memento-fonte"><cite>.+<\/cite>, [^<]+<\/p>/);
    assert.match(html, /<svg class="sv-memento-orn"[^>]*aria-hidden="true"/);
    assert.doesNotMatch(html.match(/<blockquote.*<\/blockquote>/s)[0], /\.\.\.|…/, `${f.id}: reticências na citação`);
  }
});

test("sem foto: nenhuma imagem e o avatar é o monograma", () => {
  const f = semFoto();
  const html = renderMementoPost(f);
  assert.doesNotMatch(html, /<img/);
  assert.ok(html.includes(`<span class="sv-memento-mono" aria-hidden="true">${monogramaDoAutor(f.autor)}</span>`));
});

test("com foto: fundo e avatar usam o mesmo arquivo, com carga preguiçosa e fallback de erro", () => {
  const f = comFoto();
  const html = renderMementoPost(f);
  const src = `images/autores/${FOTOS_AUTORES[f.autor]}.webp`;
  const imgs = html.match(/<img[^>]*>/g);
  assert.equal(imgs.length, 2);
  assert.match(imgs[0], /class="sv-memento-fundo"/);
  assert.match(imgs[1], /class="sv-memento-foto"/);
  for (const img of imgs) {
    assert.ok(img.includes(`src="${src}"`), img);
    for (const a of ['alt=""', 'loading="lazy"', "data-fallback-next"]) assert.ok(img.includes(a), `${a} em ${img}`);
  }
  assert.match(imgs[1], /width="32" height="32"/);
  assert.match(html, /<img class="sv-memento-foto"[^>]*><span class="sv-memento-mono" aria-hidden="true">/, "o monograma vem logo depois do avatar");
});

test("saved liga aria-pressed no botão de guardar; o id salvo leva o prefixo memento:", () => {
  const html = renderMementoPost(FRASES[0], { saved: true });
  assert.match(html, /data-memento-save aria-label="Guardar" aria-pressed="true"/);
  assert.equal(mementoSaveId("x"), "memento:x");
});

test("texto escapado e sem rede: nenhum script nem URL externa", () => {
  const html = renderMementoPost({ ...FRASES[0], texto: "<b>a</b> & \"b\"", obra: "<i>", autor: "Texto oficial" });
  assert.doesNotMatch(html, /<b>|<i>|https?:|<script/);
  assert.match(html, /&lt;b&gt;/);
});

test("mementosDoAutor e autorDoSlug agrupam o acervo por autor, com nascimento quando há", () => {
  const ws = mementosDoAutor("mary-wollstonecraft");
  assert.ok(ws.length >= 1 && ws.every((f) => f.autor === "Mary Wollstonecraft"));
  assert.deepEqual(autorDoSlug("mary-wollstonecraft"), { autor: "Mary Wollstonecraft", nascimento: 1759, morte: 1797, foto: "wollstonecraft" });
  assert.equal(autorDoSlug("texto-oficial").morte, null);
  assert.equal(autorDoSlug("xyz"), null);
  assert.deepEqual(mementosDoAutor("xyz"), []);
  const total = [...new Set(FRASES.map((f) => slugDoAutor(f.autor)))].reduce((n, s) => n + mementosDoAutor(s).length, 0);
  assert.equal(total, FRASES.length, "toda frase cai em exatamente um perfil");
  for (const s of new Set(FRASES.map((f) => slugDoAutor(f.autor)))) {
    const a = autorDoSlug(s);
    if (a.morte !== null) assert.ok(Number.isInteger(a.nascimento) && a.nascimento < a.morte, `${s}: nascimento antes da morte`);
  }
});
