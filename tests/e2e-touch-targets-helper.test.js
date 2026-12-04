/**
 * @file Roda os testes Python do helper `e2e/touch_targets.py` dentro do `npm test` (e, portanto, do `npm run validate`).
 * O helper mede alvos de toque e texto miúdo com Playwright numa página estática. Se Python, o Playwright para Python
 * ou o Chromium não estiverem instalados, o teste fica `skip` com o motivo (nunca verde falso): o job de CI que
 * instala o Playwright (nightly `e2e-full-nightly`) roda os mesmos testes pelo `test:e2e`.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

/** Primeiro executável de Python que importa o Playwright, ou `null` (com o motivo no segundo item). */
function acharPython() {
  for (const exe of ["python", "python3", "py"]) {
    const r = spawnSync(exe, ["-c", "import playwright.sync_api"], { encoding: "utf8" });
    if (r.status === 0) return [exe, ""];
  }
  return [null, "Python com o pacote `playwright` não encontrado (pip install playwright)"];
}

test("e2e/touch_targets.py: aponta só o botão de 30 px, não o de 48 px (Chromium real)", (t) => {
  const [exe, motivo] = acharPython();
  if (!exe) return t.skip(`NOT RUN: ${motivo}`);
  const r = spawnSync(exe, ["-m", "unittest", "e2e.test_touch_targets_helper", "-v"], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  const saida = `${r.stdout}\n${r.stderr}`;
  if (/Executable doesn't exist|playwright install/i.test(saida)) return t.skip("NOT RUN: Chromium do Playwright não instalado (python -m playwright install chromium)");
  assert.equal(r.status, 0, saida);
  assert.match(saida, /Ran 6 tests/);
});
