/**
 * @file F95 — boot offline completo: todo arquivo que o `index.html` pede e todo módulo do fechamento estático de
 * `app.js` (mais as telas essenciais por `import()`, `OFFLINE_LAZY_ROOTS`) tem de estar no `SHELL_ASSETS`. Um módulo
 * estático ausente aborta a avaliação de `app.js` inteira offline e o `#app-root` fica vazio.
 * Em PR comum o `client/sw.js` fica congelado (`scripts/check-sw-release.mjs`), então o fechamento só vira ERRO no corte
 * (branch `chore/release-*` / `release/*`), em PR para `main` ou com `VOX_STRICT_OFFLINE_CLOSURE=1`; nos demais casos o
 * teste confere o que já vale (tudo existe em disco, nada estático aponta para `UNPLUGGED_MODULES`) e imprime o que falta.
 * Os módulos JS do fechamento (boot, telas por rota e Mesa) são a exceção: reprovam em qualquer branch, porque um import
 * estático fora do precache derruba a rota inteira sem rede e o E2E de boot offline já reprova o mesmo caso.
 * A leitura do grafo tem testes próprios, numa árvore pequena criada no disco temporário.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { OFFLINE_LAZY_ROOTS, indexHtmlAssets, isStrictClosure, readSwList, requiredAssets } from "../scripts/shell-closure-lib.mjs";
import { staticModules } from "../scripts/shell-graph.mjs";

const clientRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "client");
const sw = fs.readFileSync(path.join(clientRoot, "sw.js"), "utf8");
const shell = new Set(readSwList(sw, "SHELL_ASSETS"));
const unplugged = new Set(readSwList(sw, "UNPLUGGED_MODULES"));
const { required, modules } = requiredAssets(clientRoot);
const missing = required.filter((asset) => !shell.has(asset));

/** Branch do checkout, para o modo estrito local (em CI vêm `GITHUB_HEAD_REF` e afins). */
function currentBranch() {
  try {
    return execFileSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], { cwd: clientRoot, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return "";
  }
}

test("o fechamento do boot offline existe em disco e nada dele está em UNPLUGGED_MODULES", () => {
  const absent = required.filter((a) => a !== "./" && !fs.existsSync(path.join(clientRoot, a)));
  assert.deepEqual(absent, [], "arquivo do grafo estático que não existe em disco");
  assert.deepEqual(required.filter((a) => unplugged.has(a)), [], "módulo do boot em UNPLUGGED_MODULES: ele está plugado");
});

test("o fechamento estático do boot está todo no SHELL_ASSETS (erro no corte, informativo no resto)", (t) => {
  const bytes = missing.reduce((n, a) => n + (a === "./" ? 0 : fs.statSync(path.join(clientRoot, a)).size), 0);
  t.diagnostic(`fechamento: ${required.length} arquivos exigidos, ${missing.length} fora do SHELL_ASSETS (${bytes} bytes)`);
  if (!isStrictClosure({ branch: currentBranch() })) return;
  assert.deepEqual(missing, [], `o precache não fecha o boot offline: ${missing.length} arquivo(s) faltam (rode scripts/sync-shell-assets.mjs --write)`);
});

test("todo módulo JS do fechamento (boot, telas por rota e Mesa) está no SHELL_ASSETS, em qualquer branch", () => {
  // Um import estático fora do precache derruba o módulo que o pede: sem servidor, `screens-labs.js` não carrega e a Mesa
  // não abre. Como o `sw.js` só muda no corte, código novo no fechamento entra num módulo que já está no precache (ou por
  // `import()` fora das raízes) até o corte; só folhas de estilo e ícones seguem informativos fora dele.
  assert.ok(modules.includes("./js/app/screens-labs.js"), "o fechamento alcança a fachada da Mesa");
  const fora = modules.filter((m) => !shell.has(m));
  assert.deepEqual(fora, [], `módulo estático fora do SHELL_ASSETS, a rota que o importa não abre sem rede: ${fora.join(", ")}`);
});

test("isStrictClosure: branch de corte, PR para main e a variável de controle ligam o modo estrito; o resto não", () => {
  assert.equal(isStrictClosure({ env: {}, branch: "chore/release-pwa-v7.176" }), true);
  assert.equal(isStrictClosure({ env: { GITHUB_HEAD_REF: "release/v7.176" }, branch: "" }), true);
  assert.equal(isStrictClosure({ env: { GITHUB_BASE_REF: "main", GITHUB_HEAD_REF: "develop" }, branch: "" }), true);
  assert.equal(isStrictClosure({ env: { GITHUB_REF_NAME: "main" }, branch: "" }), true);
  assert.equal(isStrictClosure({ env: { VOX_STRICT_OFFLINE_CLOSURE: "1" }, branch: "feat/x" }), true);
  assert.equal(isStrictClosure({ env: { GITHUB_HEAD_REF: "feat/x", GITHUB_BASE_REF: "develop" }, branch: "chore/release-y" }), false, "o nome da branch do PR vale mais que o checkout");
  assert.equal(isStrictClosure({ env: {}, branch: "fix/ficha" }), false);
  assert.equal(isStrictClosure({ env: { VOX_STRICT_OFFLINE_CLOSURE: "0" }, branch: "" }), false);
  assert.equal(isStrictClosure({ env: {}, branch: "" }), false);
});

/** Árvore mínima de `client/` no disco temporário. */
function arvore(arquivos) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vox-closure-"));
  for (const [rel, texto] of Object.entries(arquivos)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), texto);
  }
  return dir;
}

test("requiredAssets: index.html, imports estáticos e as raízes preguiçosas entram; import() fora das raízes não", () => {
  const dir = arvore({
    "index.html": '<link rel="stylesheet" href="css/a.css"><link rel="icon" href="icons/i.png"><link rel="preconnect" href="https://x"><link rel="stylesheet" href="https://cdn.exemplo/a.css"><script src="https://cdn.exemplo/x.js"></script><script src="//cdn.exemplo/y.js"></script><script src="boot.js"></script><script type="module" src="js/app.js"></script>',
    "css/a.css": "",
    "icons/i.png": "x",
    "boot.js": "",
    "js/app.js": 'import "./estatico.js"; const l = () => import("./so-dinamico.js");',
    "js/estatico.js": 'export * from "./fundo.js";',
    "js/fundo.js": "",
    "js/so-dinamico.js": "",
    "js/tela.js": 'import "./da-tela.js";',
    "js/da-tela.js": "",
  });
  try {
    const sem = requiredAssets(dir, { lazyRoots: [] }).required;
    assert.deepEqual(sem, ["./", "./boot.js", "./css/a.css", "./icons/i.png", "./index.html", "./js/app.js", "./js/estatico.js", "./js/fundo.js"]);
    const com = requiredAssets(dir, { lazyRoots: ["./js/tela.js"] }).required;
    assert.deepEqual(com.filter((a) => !sem.includes(a)), ["./js/da-tela.js", "./js/tela.js"], "a raiz preguiçosa e o fechamento dela entram");
    assert.equal(com.includes("./js/so-dinamico.js"), false);
    assert.deepEqual([...indexHtmlAssets(dir)].sort(), ["./boot.js", "./css/a.css", "./icons/i.png", "./js/app.js"]);
    assert.deepEqual([...staticModules(dir, ["js/app.js"])].sort(), ["js/app.js", "js/estatico.js", "js/fundo.js"]);
    assert.deepEqual([...staticModules(dir, ["js/naoexiste.js"])], [], "só módulo que existe entra no fechamento");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("readSwList lê as duas listas do sw.js e as telas essenciais listadas existem", () => {
  assert.ok(shell.has("./index.html") && shell.has("./"), "SHELL_ASSETS tem a raiz e o index");
  assert.ok(unplugged.size > 0);
  assert.deepEqual(
    [...OFFLINE_LAZY_ROOTS].sort(),
    ["./js/app/assembly-ui.js", "./js/app/deliberation-export.js", "./js/app/home-agora.js", "./js/app/home-vitrine.js", "./js/app/screens-community.js", "./js/app/screens-compose.js", "./js/app/screens-guardian-link.js", "./js/app/screens-guardian-return-view.js", "./js/app/screens-guardians-view.js", "./js/app/screens-guided-view.js", "./js/app/screens-network-view.js", "./js/app/screens-phrase-view.js", "./js/app/screens-profile.js", "./js/app/screens-status-view.js", "./js/app/screens-vote.js", "./js/vote-locked-rules.js"],
    "as 16 raízes offline: o painel da assembleia, backup, guardiões, voltar, frase, status, a Rede, a ajuda do vínculo, a vitrine de entrada, o painel Agora, a exportação da deliberação, a página da comunidade, as telas de compor, o Perfil, a votação e a checagem das regras de votação",
  );
  for (const fora of ["./js/app/screens-voxpedia.js", "./js/app/screens-ajuda-teste.js"]) {
    assert.equal(required.includes(fora), false, `${fora} fica fora do precache (PM-01)`);
  }
  for (const root of OFFLINE_LAZY_ROOTS) {
    assert.ok(fs.existsSync(path.join(clientRoot, root)), `${root} existe`);
    assert.ok(required.includes(root), `${root} entra no fechamento exigido`);
  }
  assert.throws(() => readSwList(sw, "NAO_EXISTE"), /precisa existir/);
});
