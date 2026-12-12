/**
 * Rótulos confirmados: faixa de leitura sem promessa de "sem e-mail", um só nome para criar pauta
 * e mensagens do backup que dizem o que fazer, sem culpar.
 * @module tests/ui-rotulos-pontos-confirmados
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";

const { renderReadFirstBannerHtml } = await import("../client/js/app/read-first.js");
const { renderBackupWizard } = await import("../client/js/render/guided-setup.js");
const { renderVoteDashboard } = await import("../client/js/render/vote.js");

test("faixa de leitura: convida a entrar sem afirmar que não pede e-mail", () => {
  const html = renderReadFirstBannerHtml();
  assert.doesNotMatch(html, /e-mail/i);
  assert.match(html, /entre só com um nome/);
});

test("votações vazias: o botão de criar usa o mesmo nome do cabeçalho", () => {
  const html = renderVoteDashboard([]);
  assert.match(html, /\+ Propor votação/);
  assert.doesNotMatch(html, /Abrir uma pauta/);
});

test("backup: erros dizem o próximo passo e não culpam a pessoa", () => {
  const main = { innerHTML: "" };
  renderBackupWizard(main);
  const html = main.innerHTML;
  assert.doesNotMatch(html, /As senhas não conferem\.|Se não lembrar agora, não vai lembrar|Não confere — anote/);
  assert.match(html, /Digite a mesma senha da etapa anterior\./);
  assert.match(html, /Não é a mesma senha\. Volte uma etapa e confira/);
});
