/**
 * @file Vigia de segredos dos E2E (`scripts/e2e-secrets.mjs`): acha o que não pode vazar e limpa o terminal.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { createSecretWatch } from "../scripts/e2e-secrets.mjs";

const PHRASE = "um dois três quatro cinco seis sete oito nove dez onze doze";

/**
 * Vigia com uma senha e uma frase de mentira.
 * @returns {ReturnType<typeof createSecretWatch>}
 */
function watch() {
  const w = createSecretWatch();
  w.watchSecret("senha-de-mentira-7");
  w.watchSecret(PHRASE);
  return w;
}

test("acha senha e frase em claro, em URL, em formulário e em JSON", () => {
  const { hasSecret } = watch();
  for (const text of [
    "a senha é SENHA-de-mentira-7.",
    `https://x.invalid/?f=${encodeURIComponent(PHRASE)}`,
    `f=${encodeURIComponent(PHRASE).replaceAll("%20", "+")}&b=100%`,
    JSON.stringify(PHRASE.split(" ")),
  ]) assert.equal(hasSecret(text), true, text);
});

test("pedaço de 4 palavras da frase já conta; texto comum e 3 palavras, não", () => {
  const { hasSecret } = watch();
  assert.equal(hasSecret("... cinco seis sete oito ..."), true);
  assert.equal(hasSecret("cinco seis sete"), false);
  assert.equal(hasSecret("senha de outra pessoa, 100%"), false);
  assert.equal(createSecretWatch().hasSecret(PHRASE), false);
});

test("safeText tira a linha com segredo ou valor digitado e mantém as outras", () => {
  const { safeText } = watch();
  const out = safeText(`Timeout\n  - fill("qualquer coisa")\n  ${PHRASE}\nfim`);
  assert.equal(out, "Timeout\n[linha omitida: valor digitado]\n[linha omitida: valor digitado]\nfim");
});
