/**
 * Testes de nomenclatura: a tela principal se chama Ágora e a validação do kit não promete envio.
 * @module tests/copy-agora-nomenclatura
 */
import "../tests/setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { validateEmailEntryIssue } = await import("../client/js/email-kit.js");

const lerFonte = (caminho) => readFileSync(new URL(`../${caminho}`, import.meta.url), "utf8");

test("textos que apontam para a tela principal dizem Ágora, não Início", () => {
  const casos = [
    ["client/js/render/ajuda-teste.js", /compositor na Ágora/],
    ["client/js/render/voxpedia.js", /Use <strong>Ágora<\/strong> para ver posts/],
    ["client/js/render/profile-wallet.js", /← Voltar à Ágora/],
    ["client/js/render/tag-polis.js", /← Ágora<\/a>/],
    ["client/js/labs/mofn-lab.js", /← Ágora<\/a>/],
  ];
  for (const [arquivo, esperado] of casos) {
    const fonte = lerFonte(arquivo);
    assert.match(fonte, esperado, arquivo);
    assert.doesNotMatch(fonte, /(compositor no|Use <strong>|← Voltar ao|← )Início/, arquivo);
  }
});

test("e-mail inválido: a mensagem diz preparar o kit, não enviar", () => {
  const issue = validateEmailEntryIssue({ rawName: "Ana", email: "sem-arroba", pass: "x", includePhrase: false });
  assert.equal(issue?.field, "email");
  assert.match(issue.message, /para preparar seu kit de volta/);
  assert.doesNotMatch(issue.message, /enviar/);
});
