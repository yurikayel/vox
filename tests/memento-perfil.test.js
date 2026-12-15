/**
 * @file Perfil memento (`#/memento/<slug>`): a rota, o cabeçalho com o nome e os anos de vida (só ali), um post
 * memento por citação do autor, a citação marcada por `?c=`, o slug que não existe e o título do documento.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { FRASES } from "../client/js/data/frases-dominio-publico.js";
import { mementosDoAutor } from "../client/js/data/mementos.js";
import { parseRoute, routeTitle } from "../client/js/app/route-parse.js";
import { renderMementoProfileHtml, showMemento } from "../client/js/app/screens-memento.js";

/** Lê a rota de um hash. */
function rotaDe(hash) {
  const antes = globalThis.location;
  globalThis.location = { hash, search: "" };
  try {
    return parseRoute();
  } finally {
    globalThis.location = antes;
  }
}

test("a rota #/memento/<slug> leva o slug e a citação marcada", () => {
  assert.deepEqual(rotaDe("#/memento/mary-wollstonecraft"), { name: "memento", slug: "mary-wollstonecraft", c: "" });
  assert.deepEqual(rotaDe("#/memento/rui-barbosa?c=rui-justica-atrasada"), { name: "memento", slug: "rui-barbosa", c: "rui-justica-atrasada" });
  assert.deepEqual(rotaDe("#/memento"), { name: "memento", slug: "", c: "" });
});

test("o perfil mostra o nome no h1, os anos de vida só no cabeçalho e um cartão por citação", () => {
  const html = renderMementoProfileHtml("mary-wollstonecraft");
  assert.match(html, /<h1[^>]*>Mary Wollstonecraft<\/h1>/);
  assert.equal(html.split("1759–1797").length - 1, 1, "as datas aparecem uma vez");
  const cabecalho = html.slice(0, html.indexOf("</header>"));
  assert.ok(cabecalho.includes("1759–1797"));
  const cartoes = html.match(/<article class="sv-memento/g) || [];
  assert.equal(cartoes.length, mementosDoAutor("mary-wollstonecraft").length);
});

test("autores antigos e texto oficial: anos com a.C.; o texto oficial não tem datas", () => {
  assert.match(renderMementoProfileHtml("aristoteles"), /384 a\.C\.–322 a\.C\./);
  const oficial = renderMementoProfileHtml("texto-oficial");
  assert.doesNotMatch(oficial.slice(0, oficial.indexOf("</header>")), /\d{4}/);
  assert.equal((oficial.match(/<article class="sv-memento/g) || []).length, FRASES.filter((f) => f.oficial).length);
});

test("?c=<id> marca o cartão da citação", () => {
  const html = renderMementoProfileHtml("rui-barbosa", "rui-justica-atrasada");
  assert.match(html, /<article class="sv-memento is-destaque" data-memento-id="rui-justica-atrasada" tabindex="-1">/);
  assert.equal((html.match(/is-destaque/g) || []).length, 1);
  assert.doesNotMatch(renderMementoProfileHtml("rui-barbosa", "nao-existe"), /is-destaque/);
});

test("slug inexistente mostra \"Perfil não encontrado\" com link para a Praça", () => {
  const html = renderMementoProfileHtml("xyz");
  assert.match(html, /<h1[^>]*>Perfil não encontrado<\/h1>/);
  assert.match(html, /<a [^>]*href="#\/"/);
  assert.doesNotMatch(html, /<article/);
});

test("showMemento monta no shell, põe o nome no título do documento e rola até a citação marcada", async () => {
  const rolados = [];
  const destaque = { scrollIntoView: (o) => rolados.push(o), focus: () => rolados.push("foco") };
  const main = { innerHTML: "", querySelector: (sel) => (sel === ".is-destaque" ? destaque : null), querySelectorAll: () => [] };
  const titulos = [];
  const rota = { name: "memento", slug: "mary-wollstonecraft", c: FRASES.find((f) => f.autor === "Mary Wollstonecraft").id };
  await showMemento("eu", rota, { montar: (user, titulo) => (titulos.push([user, titulo]), main), depois: (fn) => fn() });
  assert.deepEqual(titulos, [["eu", "Mary Wollstonecraft"]]);
  assert.match(main.innerHTML, /<h1/);
  assert.equal(routeTitle(rota), "Mary Wollstonecraft · Vox");
  assert.equal(rolados.length, 2, "rola e foca a citação marcada");
  const vazio = { name: "memento", slug: "xyz", c: "" };
  await showMemento("eu", vazio, { montar: () => main, depois: (fn) => fn() });
  assert.match(main.innerHTML, /Perfil não encontrado/);
  assert.equal(routeTitle(vazio), "Perfil não encontrado · Vox");
});
