/**
 * @file Navegação móvel (QA-NAV-01): a barra de baixo tem cinco abas, na ordem da tela, sem botão de publicar (ele fica
 * no topo), e a gaveta leva à Voxpedia por toque. A medição no navegador (360x640 e 375x812) fica no roteiro de QA ao vivo; aqui trava-se o contrato do CSS e do HTML.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import * as css from "./helpers/css-contrato.js";
import { renderIdentityDrawer } from "../client/js/render/shell-drawer.js";
import { renderSidebarNav } from "../client/js/render/shell-nav.js";

const agora = css.readCss("agora.css");
const MARCA = "/* Navegação móvel:";

/** Bloco final de `agora.css` desta correção (vence as regras anteriores por ordem, com a mesma especificidade). */
function blocoFinal() {
  const i = agora.lastIndexOf(MARCA);
  assert.ok(i > 0, "bloco de navegação móvel no fim de agora.css");
  return agora.slice(i);
}

test("barra de baixo: a ordem do Tab é a da tela, com o subVersus no centro", () => {
  const abas = [...renderSidebarNav("home").matchAll(/data-tab="(\w+)"/g)].map((m) => m[1]).filter((t) => !["dm", "people", "voxpedia"].includes(t));
  assert.deepEqual(abas, ["home", "vote", "subversus", "communities", "profile"]);
  const todo = agora + css.readCss("sv-agora.css");
  const colunas = abas.map((t) => Number(new RegExp(`\\.tab-item\\[data-tab="${t}"\\]\\s*\\{\\s*grid-column:\\s*(\\d)`).exec(todo)?.[1]));
  assert.deepEqual(colunas, [1, 2, 3, 4, 5]);
});

test("gaveta: Voxpedia aparece uma vez, antes da seção de rede, só no celular", () => {
  const html = renderIdentityDrawer({ displayName: "Teste", address: "" }, "");
  assert.equal(html.split('href="#/voxpedia"').length - 1, 1);
  assert.ok(html.indexOf('href="#/voxpedia"') < html.indexOf("Rede deste aparelho"), "destino acima da seção de rede, visível sem rolar");
  assert.match(html, /agora-drawer-section--mobile/);
  assert.match(blocoFinal(), /@media \(min-width: 48em\)\s*\{\s*\.app-footer-visita,\s*\.agora-drawer \.agora-drawer-section--mobile\s*\{\s*display:\s*none/);
});
