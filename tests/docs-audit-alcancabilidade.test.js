/**
 * @file `docs-audit`: alcançabilidade a partir do README.md da raiz. Um .md da raiz (como SECURITY.md) ou de docs/
 * que o README não alcança por links reprova como órfão; ligado por uma folha, passa.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const BANNER = "> **Status:** canônico\n";

/** Projeto mínimo em pasta temporária (apagada ao fim do teste), com README na raiz. */
function project(t, files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vox-docs-reach-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const all = { "scripts/docs-debt.json": '{"_leia":"teste"}', ...files };
  for (const [rel, text] of Object.entries(all)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), text);
  }
  fs.copyFileSync(path.join(ROOT, "scripts", "docs-audit.mjs"), path.join(dir, "scripts", "docs-audit.mjs"));
  fs.symlinkSync(path.join(ROOT, "node_modules"), path.join(dir, "node_modules"), "junction");
  const r = spawnSync("node", ["scripts/docs-audit.mjs"], { cwd: dir, encoding: "utf8" });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
}

test("um .md da raiz que o README não alcança é órfão", (t) => {
  const r = project(t, { "README.md": "# Raiz\n\n[docs](./docs/README.md)\n", "docs/README.md": `# Índice\n\n${BANNER}`, "SECURITY.md": "# Segurança\n" });
  assert.match(r.out, /SECURITY\.md orphan/, r.out);
  assert.equal(r.status, 1, r.out);
});

test("um .md da raiz ligado por uma folha não é órfão, e um .md avulso da raiz fica fora da busca", (t) => {
  const r = project(t, {
    "README.md": "# Raiz\n\n[docs](./docs/README.md)\n",
    "docs/README.md": `# Índice\n\n${BANNER}\n[seg](../SECURITY.md)\n`,
    "SECURITY.md": "# Segurança\n",
    "AGENTS.md": "# Agentes\n",
  });
  assert.equal(r.status, 0, r.out);
});

test("um doc de docs/ fora do alcance do README da raiz é órfão", (t) => {
  const r = project(t, { "README.md": "# Raiz\n", "docs/README.md": `# Índice\n\n${BANNER}` });
  assert.match(r.out, /docs\/README\.md orphan/, r.out);
});
