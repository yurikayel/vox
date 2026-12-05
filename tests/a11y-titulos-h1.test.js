import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { renderBackupWizard } from "../client/js/render/guided-setup.js";

test("guia de backup: um h1 só para leitor de tela e o rótulo visual sem duplicar (WCAG 1.3.1)", () => {
  const main = { innerHTML: "" };
  renderBackupWizard(main);
  assert.equal((main.innerHTML.match(/<h1[ >]/g) || []).length, 1);
  assert.match(main.innerHTML, /<h1 class="sr-only">Backup da identidade<\/h1>/);
  assert.match(main.innerHTML, /<p class="agora-composer-kicker" aria-hidden="true">/);
});
