/**
 * @file O JS consulta as fronteiras de largura em `em`, as mesmas do CSS (WCAG 1.4.4/1.4.10). Com a fonte padrão do
 * navegador em 20 px, `matchMedia("(min-width: 768px)")` vale 768 px enquanto a folha muda de layout aos 48em (960 px):
 * entre os dois o CSS mostra o layout estreito e o JS age como no largo. A guarda reprova px em qualquer `matchMedia`
 * de largura em `client/` e confere que cada constante de `client/js/breakpoints.js` existe nas folhas.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DM_SPLIT_QUERY, SHELL_DESKTOP_QUERY } from "../client/js/breakpoints.js";
import * as css from "./helpers/css-contrato.js";

const RAIZ = new URL("../client/js/", import.meta.url);

/** Todos os `.js` de `client/js/`, com o caminho relativo. */
function fontes(dir = "") {
  return readdirSync(new URL(dir, RAIZ), { withFileTypes: true }).flatMap((e) => {
    const rel = join(dir, e.name).replace(/\\/g, "/");
    if (e.isDirectory()) return fontes(`${rel}/`);
    return e.name.endsWith(".js") ? [rel] : [];
  });
}

const TEXTOS = new Map(fontes().map((f) => [f, readFileSync(new URL(f, RAIZ), "utf8")]));
const LARGURA_EM_PX = /\(\s*(?:min|max)-(?:width|height)\s*:\s*[\d.]+px\s*\)/;

test("nenhum matchMedia de largura em px em client/js", () => {
  assert.ok(TEXTOS.size > 100, "a leitura dos módulos acha os arquivos");
  const usos = [];
  for (const [arquivo, texto] of TEXTOS) {
    for (const m of texto.matchAll(/matchMedia\(\s*([^)]*\)[^)]*)\)/g)) if (LARGURA_EM_PX.test(m[1])) usos.push(`${arquivo}: ${m[0]}`);
    for (const m of texto.matchAll(/["'`]\(\s*(?:min|max)-width\s*:\s*[\d.]+px\s*\)["'`]/g)) usos.push(`${arquivo}: ${m[0]}`);
  }
  assert.deepEqual(usos, [], "a fronteira de largura no JS é em `em`, uma constante de client/js/breakpoints.js");
});

test("cada constante de breakpoints.js existe nas folhas, na mesma unidade", () => {
  const todas = readdirSync(new URL("../client/css/", import.meta.url)).filter((f) => f.endsWith(".css")).map((f) => css.readCss(f));
  for (const [nome, consulta] of [["SHELL_DESKTOP_QUERY", SHELL_DESKTOP_QUERY], ["DM_SPLIT_QUERY", DM_SPLIT_QUERY]]) {
    assert.match(consulta, /^\(min-width: [\d.]+em\)$/, `${nome} é um min-width em em`);
    assert.ok(todas.some((c) => c.includes(`@media ${consulta}`) || c.includes(consulta)), `${nome} (${consulta}) não existe em nenhuma folha: o JS e o CSS divergem`);
  }
});

test("o shell e a DM usam as constantes, não um texto próprio", () => {
  const shell = TEXTOS.get("render/shell-drawer.js");
  const dm = TEXTOS.get("app/screens-dm-thread.js");
  assert.match(shell, /matchMedia\(SHELL_DESKTOP_QUERY\)/);
  assert.match(dm, /matchMedia\(DM_SPLIT_QUERY\)/);
  assert.match(shell, /import \{ SHELL_DESKTOP_QUERY \} from "\.\.\/breakpoints\.js"/);
  assert.match(dm, /import \{ DM_SPLIT_QUERY \} from "\.\.\/breakpoints\.js"/);
});
