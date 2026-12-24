/**
 * @file Navegação móvel (QA-NAV-01): o botão Publicar cabe dentro da barra de baixo e a gaveta leva a Mensagens, Pessoas e
 * Voxpedia por toque. A medição no navegador (360x640 e 375x812) fica no roteiro de QA ao vivo; aqui trava-se o contrato do CSS e do HTML.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import * as css from "./helpers/css-contrato.js";
import { renderIdentityDrawer } from "../client/js/render/shell-drawer.js";

const agora = css.readCss("agora.css");
const style = css.readCss("style.css");
const MARCA = "/* Navegação móvel:";

/** Bloco final de `agora.css` desta correção (vence as regras anteriores por ordem, com a mesma especificidade). */
function blocoFinal() {
  const i = agora.lastIndexOf(MARCA);
  assert.ok(i > 0, "bloco de navegação móvel no fim de agora.css");
  return agora.slice(i);
}

/** Pixels de uma declaração `NNpx` ou `calc(NNpx + ...)`. */
function px(texto) {
  const m = /(\d+(?:\.\d+)?)px/.exec(texto);
  assert.ok(m, `sem px em: ${texto}`);
  return Number(m[1]);
}

test("Publicar: base, altura e anel cabem dentro da altura da barra (--nav-bottom-h)", () => {
  const bloco = blocoFinal();
  const barra = px(/--nav-bottom-h:\s*([^;]+);/.exec(style)[1]);
  const base = px(/\.agora-ui \.sidebar-compose-slot\s*\{[^}]*bottom:\s*([^;]+);/.exec(bloco)[1]);
  const corpo = /\.agora-ui \.sidebar-compose-slot \.tab-item\.compose-tab\s*\{([^}]*)\}/.exec(bloco)[1];
  const altura = px(/(?:^|;|\s)height:\s*([^;]+);/.exec(corpo)[1]);
  const anel = px(/box-shadow:\s*0 0 0\s+([^,]+),/.exec(corpo)[1]);
  assert.ok(altura >= 44, `alvo de toque de 44 px (tem ${altura})`);
  assert.ok(base + altura + anel <= barra, `topo do botão (${base + altura + anel} px) passa da barra (${barra} px)`);
  assert.doesNotMatch(bloco, /!important/);
});

test("gaveta: Pessoas e Voxpedia aparecem uma vez, antes da seção de rede, só no celular", () => {
  const html = renderIdentityDrawer({ displayName: "Teste", address: "" }, "");
  const ordem = ["#/people", "#/voxpedia"].map((h) => {
    assert.equal(html.split(`href="${h}"`).length - 1, 1, `${h} uma vez`);
    return html.indexOf(`href="${h}"`);
  });
  assert.deepEqual([...ordem].sort((a, b) => a - b), ordem, "ordem Pessoas, Voxpedia");
  assert.ok(ordem[1] < html.indexOf("Rede deste aparelho"), "destinos acima da seção de rede, visíveis sem rolar");
  assert.match(html, /agora-drawer-section--mobile/);
  assert.match(blocoFinal(), /@media \(min-width: 48em\)\s*\{\s*\.agora-drawer \.agora-drawer-section--mobile\s*\{\s*display:\s*none/);
});
