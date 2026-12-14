/**
 * @file Lote 2 da crítica de design (LD-07 a LD-13): alvos de toque de 44 px, aviso de demonstração único, mapa vazio com
 * orientação, barra tática com títulos e ativo preenchido, passo concluído legível, rótulos de 12 px e texto claro da faixa de conta.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readCss, ruleBody } from "./helpers/css-contrato.js";
import { renderTacticalToolbar } from "../client/js/dungeon/screen-table-tactics.js";
import { renderAccountExitBannerHtml } from "../client/js/app/account-exit-banner.js";

const src = (p) => readFileSync(new URL(`../client/${p}`, import.meta.url), "utf8");

test("LD-05: botão de ferramenta tem 44 px em qualquer aparelho, e caixa de marcar tem área maior que 13 px", () => {
  const body = `${ruleBody(readCss("agora.css"), ".dungeon-chip-btn")}; ${ruleBody(readCss("sv-estados.css"), ".dungeon-chip-btn")}`;
  assert.match(body, /min-height: 44px/);
  assert.match(body, /min-width: 44px/);
  assert.match(readCss("sv-estados.css"), /\.dungeon-sanctum input\[type="checkbox"\] \{[^}]*width: 1\.25rem;[^}]*height: 1\.25rem;/);
});

test("LD-07: o aviso de demonstração é um só componente, mesma fonte e texto completo também no celular", () => {
  const layout = readCss("dungeon-layout.css");
  assert.match(ruleBody(layout, ".dungeon-demo-note"), /font-size: 0\.72rem/);
  assert.doesNotMatch(layout, /is-session-gm \.dungeon-demo-note/);
  assert.doesNotMatch(readCss("sv-estados.css"), /\.dungeon-demo-detail \{ display: none;/);
});

test("LD-08: mapa sem token no andar mostra a orientação, e o Mestre é mandado ao botão Adicionar Token", () => {
  const code = src("js/dungeon/screen-table.js");
  assert.match(code, /dungeon-map-empty/);
  assert.match(code, /Nenhum token neste andar/);
  assert.match(code, /Adicionar Token/);
});

test("LD-09: a barra tática tem títulos de seção e o botão ativo é preenchido", () => {
  const scene = { floors: [{ z: 0, name: "Térreo" }, { z: 1, name: "Andar" }], activeFloorZ: 0 };
  const html = renderTacticalToolbar({ activeTool: "select" }, scene, { fog: { enabled: true } }, true);
  for (const t of ["Ferramentas", "Névoa e limpeza", "Andares"]) assert.match(html, new RegExp(`dungeon-toolbar-title">${t}<`));
  assert.match(ruleBody(readCss("agora.css"), ".dungeon-chip-btn.is-selected"), /background: var\(--sa-primary/);
});

test("LD-10: passo concluído mantém a cor do texto comum, com marca de feito (sem esmaecer)", () => {
  const css = readCss("sv-primeira-mesa.css");
  assert.doesNotMatch(ruleBody(css, ".dungeon-first-table-step.is-done"), /on-surface-variant/);
  assert.match(ruleBody(css, ".dungeon-first-table-step.is-done::before"), /content: "\2713/);
});

test("LD-12: rótulo da barra de baixo do celular tem 12 px ou mais", () => {
  assert.match(ruleBody(readCss("agora.css"), ".dungeon-dock-link"), /font-size: 0\.75rem/);
});

test("LD-13: o botão da faixa diz o que cria e a frase explica o efeito", () => {
  const html = renderAccountExitBannerHtml();
  assert.match(html, />Salvar cópia de segurança</);
  assert.doesNotMatch(html, /Criar minha saída/);
});
