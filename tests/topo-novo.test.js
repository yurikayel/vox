/**
 * @file Barra do topo das abas: lupa, marca ou título, Mensagens e +; a marca oficial de cada tema; e o que saiu para não
 * repetir ação na mesma tela. A medição de tela (375, 320 e 1280 px) fica na conferência no navegador.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import * as css from "./helpers/css-contrato.js";
import { FakeElement, installFakeDocument } from "./helpers/cov-t7-fake-dom.mjs";
import { renderTopBar } from "../client/js/render/shell-chrome.js";
import { attachIdentityDrawerBehavior, renderIdentityDrawer, renderSidebar } from "../client/js/render/shell-drawer.js";

const agora = css.readCss("agora.css");
const PESSOA = { address: "", displayName: "Visitante", avatarUrl: "" };
/** Topo de uma aba, como a shell o monta. */
const topo = (activeTab, title = "") => renderTopBar(PESSOA, "Rede", { activeTab, title });
/** Corpos de todas as regras cujo seletor termina em `sel`. */
const corpos = (sel) => [...agora.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1].trim().endsWith(sel)).map((m) => m[2]).join(";");
/** Cores opacas da paleta de um PNG indexado. */
function paleta(arquivo) {
  const png = fs.readFileSync(new URL(`../client/${arquivo}`, import.meta.url));
  assert.equal(png[25], 3, `${arquivo}: PNG de paleta`);
  const i = png.indexOf("PLTE");
  const t = png.indexOf("tRNS");
  const cores = [];
  for (let c = 0; c < png.readUInt32BE(i - 4) / 3; c++) {
    const alfa = t > 0 && c < png.readUInt32BE(t - 4) ? png[t + 4 + c] : 255;
    if (alfa > 200) cores.push([...png.subarray(i + 4 + c * 3, i + 7 + c * 3)]);
  }
  return { cores, bytes: png.length, lado: png.readUInt32BE(16) };
}

test("ordem: lupa, centro, Mensagens e +, cada um com nome", () => {
  const html = topo("home");
  const ordem = ['aria-label="Buscar pessoas"', 'aria-label="Vox, ir para a Ágora"', 'aria-label="Mensagens"', 'aria-label="Escrever um post"'].map((s) => html.indexOf(s));
  assert.ok(ordem.every((i) => i > 0), `falta peça: ${ordem}`);
  assert.deepEqual([...ordem].sort((a, b) => a - b), ordem);
  assert.match(html, /<a href="#\/people"[^>]*aria-label="Buscar pessoas"/);
});

test("símbolo na Ágora e título em Vote, Comunidades e Perfil; tela de dentro fica com o símbolo", () => {
  assert.doesNotMatch(topo("home"), /agora-topbar-title/);
  for (const [aba, nome] of [["vote", "Vote"], ["communities", "Comunidades"], ["profile", "Perfil"]]) {
    assert.match(topo(aba, nome), new RegExp(`class="agora-topbar-title">${nome}<`));
    assert.doesNotMatch(topo(aba, nome), /agora-marca/);
  }
  for (const [aba, nome] of [["communities", "Comunidade"], ["profile", "Guardiões"], ["dm", "Mensagens"]]) assert.match(topo(aba, nome), /agora-marca/);
});

test("o + leva à publicação que cada aba já abria; some em quem já está compondo", () => {
  assert.match(topo("home"), /href="#\/compose\/topic"[^>]*aria-label="Escrever um post"/);
  assert.match(topo("vote", "Vote"), /href="#\/compose\/proposal\?c=vox"[^>]*aria-label="Propor votação"/);
  assert.match(topo("communities", "Comunidades"), /href="#\/compose\/community"[^>]*aria-label="Criar comunidade"/);
  assert.doesNotMatch(topo("compose", "Novo Post"), /#\/compose/);
});

test("Perfil: engrenagem no lugar do + e a gaveta devolve o foco a ela", () => {
  const html = topo("profile", "Perfil");
  assert.match(html, /id="agora-ajustes-toggle"[^>]*aria-label="Ajustes"/);
  assert.doesNotMatch(html, /#\/compose/);
  const dom = installFakeDocument();
  try {
    const [chip, engrenagem, gaveta] = ["agora-identity-toggle", "agora-ajustes-toggle", "agora-identity-drawer"].map((id) => {
      const el = Object.assign(new FakeElement("button"), { id });
      dom.document.body.appendChild(el);
      return el;
    });
    gaveta.hidden = true;
    dom.document.removeEventListener = () => {};
    attachIdentityDrawerBehavior();
    engrenagem.dispatch("click");
    assert.equal(gaveta.hidden, false);
    assert.equal(engrenagem.getAttribute("aria-expanded"), "true");
    assert.notEqual(chip.getAttribute("aria-expanded"), "true");
    engrenagem.dispatch("click");
    assert.equal(gaveta.hidden, true);
    assert.equal(engrenagem.focused, true);
  } finally {
    dom.restore();
  }
});

test("marca: versão B em cores no escuro e preta no claro, só imagem, a 38 px", () => {
  const link = /<a href="#\/" class="agora-wordmark"[\s\S]*?<\/a>/.exec(topo("home"))[0];
  assert.match(link, /class="agora-marca-escuro" src="icons\/marca-vox-cores\.png" width="38" height="38" alt=""/);
  assert.match(link, /class="agora-marca-claro" src="icons\/marca-vox-preto\.png" width="38" height="38" alt=""/);
  assert.doesNotMatch(link, /<svg|<span/);
  assert.match(agora, /:root\[data-color-mode="light"\] \.agora-marca-escuro,\s*:root:not\(\[data-color-mode="light"\]\) \.agora-marca-claro\s*\{\s*display:\s*none/);
  assert.match(agora, /prefers-color-scheme: light\)\s*\{\s*:root:not\(\[data-color-mode\]\) \.agora-marca-escuro\s*\{\s*display:\s*none;?\s*\}\s*:root:not\(\[data-color-mode\]\) \.agora-marca-claro\s*\{\s*display:\s*block/);
});

test("marca: o arquivo de cada tema é o certo e é leve", () => {
  const cores = paleta("icons/marca-vox-cores.png");
  const preto = paleta("icons/marca-vox-preto.png");
  for (const p of [cores, preto]) assert.ok(p.bytes <= 6144 && p.lado >= 114, `${p.bytes} B, ${p.lado} px`);
  assert.ok(preto.cores.every((c) => Math.max(...c) < 60), "preto: só tons do preto");
  /** Há cor opaca perto da oficial. */
  const tem = (alvo) => cores.cores.some((c) => c.every((v, i) => Math.abs(v - alvo[i]) <= 24));
  for (const alvo of [[0x39, 0xb0, 0x81], [0xe7, 0xc2, 0x6b], [0x4b, 0xac, 0xa5]]) assert.ok(tem(alvo), `cor ${alvo}`);
});

test("sem repetir ação: a barra de baixo perde o Postar, a lateral perde a marca e a gaveta perde Pessoas", () => {
  assert.doesNotMatch(renderSidebar("home", { showFeedNav: false, activeFeed: "", chipHtml: "", walletBadge: "" }), /agora-marca|agora-wordmark|agora-sidebar-brand/);
  assert.doesNotMatch(renderIdentityDrawer(PESSOA, ""), /href="#\/people"/);
  assert.doesNotMatch(topo("home"), /#\/status|#\/settings\/network/);
  assert.match(agora, /\.agora-ui \.sidebar-compose-slot,\s*\.agora-topbar--titulo ~ #app-main \.agora-page-actions\s*\{\s*display:\s*none/);
});

test("grade: o centro cede só quando o lado direito precisa, e o título corta com reticências", () => {
  assert.match(corpos(".agora-topbar"), /grid-template-columns:\s*minmax\(44px, 1fr\) minmax\(0, auto\) minmax\(max-content, 1fr\)/);
  assert.match(corpos(".agora-topbar-title"), /text-overflow:\s*ellipsis/);
  assert.match(corpos(".agora-topbar-icon"), /min-width:\s*44px[\s\S]*height:\s*44px/);
});
