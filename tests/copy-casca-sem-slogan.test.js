/**
 * Testes de texto da casca: sem slogan de causa, sem promessa de verificação ou de apuração,
 * e-mail sem contradição e botão do pacto com motivo visível.
 * @module tests/copy-casca-sem-slogan
 */
import "../tests/setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const render = await import("../client/js/render.js");
const { OFFICIAL_WELCOME_POST_BODY } = await import("../client/js/vox-welcome-profile.js");
const { renderPactStepHtml, renderPactModalHtml } = await import("../client/js/render/welcome-pact.js");
const { renderVoteDashboard } = await import("../client/js/render/vote.js");

test("post de boas-vindas: sem slogan de causa nem promessa de gente verificada", () => {
  assert.match(OFFICIAL_WELCOME_POST_BODY, /^Boas-vindas à Vox!/);
  for (const velho of [/bilionários/i, /A Vox é nossa/i, /algoritmos de ódio/i, /pessoas reais/i, /popular no Brasil/i, /soberana/i]) {
    assert.doesNotMatch(OFFICIAL_WELCOME_POST_BODY, velho);
  }
});

test("Pessoas: sem 'verificada' nem 'autenticados', diz que as contas não são verificadas", () => {
  const main = { innerHTML: "" };
  render.renderPeopleSearch(main, { sections: { all: [{ routeId: "vx_a", name: "Ana", handle: "ana", source: "mesh" }] }, results: [], query: "" });
  const html = main.innerHTML;
  assert.match(html, /as contas não são verificadas/);
  assert.match(html, /Este aparelho já viu <strong>1 pessoa<\/strong>/);
  assert.doesNotMatch(html, /identidade criptográfica verificada/);
  assert.doesNotMatch(html, /Registros autenticados/);
});

test("Vote: enquete do círculo, resultado provisório, voto tardio visível e abstenção no quórum", () => {
  const html = renderVoteDashboard([]);
  assert.match(html, /Enquetes do seu círculo/);
  assert.match(html, /contas não são verificadas/);
  assert.match(html, /resultado depois do prazo é provisório/);
  assert.match(html, /voto que chega tarde continua visível/);
  assert.match(html, /abstenção conta para o quórum e fica fora da maioria/);
  assert.doesNotMatch(html, /1 membro = 1 voto/);
  assert.doesNotMatch(html, /não altera o resultado/);
});

test("entrada: o e-mail é opcional e o aviso não se contradiz", () => {
  const c = { innerHTML: "" };
  render.renderOAuthEnrich(c);
  const html = c.innerHTML;
  assert.match(html, /Proteger com e-mail e senha \(opcional\)/);
  assert.match(html, /Seu e-mail fica neste aparelho\. A Vox só prepara um rascunho/);
  assert.doesNotMatch(html, /para enviar seu kit de volta/);
  assert.doesNotMatch(html, /não sai deste aparelho/);
});

test("pacto: o botão 'Entrar na roda' aponta para o motivo de estar desabilitado", () => {
  for (const html of [renderPactStepHtml(), renderPactModalHtml()]) {
    assert.match(html, /id="pact-accept-hint">Os botões liberam depois que você confirma a sua idade acima\./);
    assert.match(html, /id="btn-pact-accept"[^>]*aria-describedby="pact-accept-hint"/);
  }
});

test("proposta: o slogan não promete comunidades reais, no og:description nem no tagline", () => {
  const html = readFileSync(new URL("../docs/product/proposta-vox.html", import.meta.url), "utf8");
  assert.match(html, /property="og:description"[^>]*content="Poste uma vez\. Pertença a comunidades\. Ecoe/);
  assert.match(html, /<p class="tagline">\s*Poste uma vez\. Pertença a comunidades\. Ecoe/);
  assert.doesNotMatch(html, /Pertença a comunidades reais/);
});
