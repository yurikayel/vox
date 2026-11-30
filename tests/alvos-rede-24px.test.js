/**
 * @file Alvos de toque de 24 px na tela da Rede (WCAG 2.5.8, F81): os links "participation-link" mediam 17 px de altura e o
 * checkbox de `1rem` (16 px, tamanho definido pelo próprio CSS, então a exceção do controle nativo não vale) 16×16. Os links
 * ganham altura mínima de 24 px; o checkbox passa a ficar dentro de um rótulo com 24 px, que é o alvo equivalente.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { installFakeDom, mount } from "./helpers/cov-t6-dom.mjs";
import { renderGeneralPreferencesHtml } from "../client/js/render/network-participation.js";

const STYLE_CSS = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "client", "css", "style.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const doc = installFakeDom();

/** Corpo da regra de um seletor simples de `style.css`, ou "" se não existe. */
const regra = (seletor) => STYLE_CSS.match(new RegExp(`(?:^|\\})\\s*${seletor.replace(/\./g, "\\.")}\\s*\\{([^}]*)\\}`))?.[1] ?? "";
const pxMinimo = (corpo, prop) => Number(corpo.match(new RegExp(`${prop}\\s*:\\s*([0-9.]+)px`))?.[1] ?? 0);

test("os links de participação têm altura mínima de 24 px, com a margem negativa que devolve o espaço", () => {
  const corpo = regra(".participation-link");
  assert.match(corpo, /display\s*:\s*inline-flex/, "inline-flex: o min-height vale para um link em linha");
  assert.ok(pxMinimo(corpo, "min-height") >= 24, `min-height ${pxMinimo(corpo, "min-height")}px < 24px`);
  assert.match(corpo, /margin-block\s*:\s*-\d/, "a margem negativa mantém o desenho");
  assert.ok(Math.abs(Number(corpo.match(/margin-block\s*:\s*(-[0-9.]+)px/)?.[1] ?? -99)) <= 6, "a margem negativa é pequena: só devolve o espaço do mínimo de altura");
});

test("o rótulo que envolve o checkbox de conexão direta tem 24 px no mínimo", () => {
  const corpo = regra(".form-group .check-target"); // `.form-group label` (0,1,1) vence `.check-target` (0,1,0): o seletor precisa de 0,2,0
  assert.ok(pxMinimo(corpo, "min-height") >= 24, `min-height ${pxMinimo(corpo, "min-height")}px < 24px`);
  assert.ok(pxMinimo(corpo, "min-width") >= 24, `min-width ${pxMinimo(corpo, "min-width")}px < 24px`);
});

test("o checkbox net-webrtc está dentro do rótulo .check-target e o rótulo aponta para ele", () => {
  const root = mount(doc, `<div>${renderGeneralPreferencesHtml({ webrtcEnabled: true }, false, "")}</div>`);
  const caixa = root.querySelector("#net-webrtc");
  assert.ok(caixa, "o checkbox existe");
  const rotulo = caixa.closest("label");
  assert.ok(rotulo, "o checkbox está dentro de um <label>");
  assert.ok(rotulo.classList.contains("check-target"));
  assert.equal(rotulo.getAttribute("for"), "net-webrtc");
  assert.match(rotulo.textContent, /Conectar diretamente a outros aparelhos/);
});

test("os links de participação usam a classe que recebe a altura mínima", () => {
  const html = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "client", "js", "render", "network-participation.js"), "utf8");
  const links = [...html.matchAll(/<a class="([^"]*)" href="#net-/g)].map((m) => m[1]);
  assert.ok(links.length >= 3, "os três links de participação existem");
  for (const classes of links) assert.ok(classes.split(" ").includes("participation-link"), `link sem a classe: ${classes}`);
});
