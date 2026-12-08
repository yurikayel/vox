/**
 * @file Hierarquia das ações do próprio perfil: "Editar perfil" é a ação principal (classe `profile-grid-btn-primary`),
 * o rótulo em inglês "Link connect" não aparece mais, e no celular a ação principal ocupa a linha inteira da grade 2×2
 * para as outras quatro não deixarem um botão órfão. Análise do HTML renderizado e do texto do CSS, sem navegador.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readCss, ruleBody } from "./helpers/css-contrato.js";

const fonte = readFileSync(new URL("../client/js/render/profile-header.js", import.meta.url), "utf8");
const linha = /function renderCurrentWalletActionRow[\s\S]*?\n}\n/.exec(fonte)?.[0] ?? "";

test("Editar perfil é o único botão primário da linha de ações da própria conta", () => {
  assert.match(linha, /profile-grid-btn-primary[^"]*"[^>]*>Editar perfil</);
  assert.equal((linha.match(/profile-grid-btn-primary/g) ?? []).length, 1);
});

test("o rótulo do link de conexão está em português", () => {
  assert.doesNotMatch(linha, /Link connect/);
  assert.match(linha, /id="btn-copy-connect-link"[^>]*>Copiar link de conexão</);
});

test("no celular a ação principal ocupa a linha inteira da grade", () => {
  assert.match(ruleBody(readCss("style.css"), ".profile-grid-actions > .profile-grid-btn-main"), /grid-column: 1 \/ -1/);
});
