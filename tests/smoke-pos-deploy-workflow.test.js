/**
 * @file Contrato dos workflows com `| tee`: sem `pipefail` o passo sai com o código do `tee` (sempre 0) e a falha do
 * comando some. No `smoke-pos-deploy.yml` isso deixava a fumaça sempre verde e a issue automática nunca abria.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", ".github", "workflows");
const PIPE_TEE = /\|\s*tee\b/;

/**
 * Passos (`- name: …` até o próximo) de um workflow que mandam a saída de um comando para o `tee`.
 * @param {string} file Nome do arquivo em `.github/workflows`.
 * @returns {string[]} Texto de cada passo com `| tee`.
 */
function stepsWithTee(file) {
  const text = fs.readFileSync(path.join(DIR, file), "utf8").replace(/\r\n/g, "\n");
  return text.split(/\n(?= {6}- )/).filter((step) => PIPE_TEE.test(step));
}

test("smoke-pos-deploy.yml: o passo da fumaça roda em bash com pipefail", () => {
  const steps = stepsWithTee("smoke-pos-deploy.yml");
  assert.equal(steps.length, 1, "um passo com | tee");
  assert.match(steps[0], /^ {8}id: smoke$/m);
  assert.match(steps[0], /^ {8}shell: bash$/m);
  assert.match(steps[0], /^ {10}set -o pipefail$/m);
  assert.ok(steps[0].indexOf("set -o pipefail") < steps[0].search(PIPE_TEE), "pipefail antes do pipe");
});

test("smoke-pos-deploy.yml: a issue abre quando o passo da fumaça falha", () => {
  const text = fs.readFileSync(path.join(DIR, "smoke-pos-deploy.yml"), "utf8");
  assert.match(text, /if: failure\(\) && steps\.smoke\.conclusion == 'failure'/);
  assert.match(text, /gh issue create/);
});

test("nenhum workflow manda saída para o tee sem pipefail", () => {
  const files = fs.readdirSync(DIR).filter((f) => /\.ya?ml$/.test(f));
  assert.ok(files.length > 0);
  for (const file of files) {
    for (const step of stepsWithTee(file)) {
      assert.match(step, /set -o pipefail/, `${file}: passo com | tee sem pipefail`);
    }
  }
});
