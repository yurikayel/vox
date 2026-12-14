/**
 * @file Rótulo acessível em todo campo de formulário montado em template (WCAG 1.3.1 e 4.1.2): `<input>`, `<textarea>` e
 * `<select>` precisam de `aria-label`, `aria-labelledby`, `title`, `<label for>` ou estar dentro de `<label>`. O
 * `placeholder` não conta como rótulo. Portão estático sobre o código das telas. Modelo: `tests/a11y-wcag-aa.test.js`.
 */
import "./setup.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const JS_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../client/js");
const NO_LABEL_NEEDED = /type="(hidden|checkbox|radio|submit|button|file)"/;

/** @param {string} dir Pasta. @returns {string[]} Arquivos `.js` abaixo dela. */
function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return walk(full);
    return e.name.endsWith(".js") ? [full] : [];
  });
}

/** @param {string} src Código. @param {number} index Posição. @returns {boolean} A posição está numa linha de comentário. */
function inComment(src, index) {
  const start = src.lastIndexOf("\n", index) + 1;
  return /^\s*(\*|\/\/|\/\*)/.test(src.slice(start, index + 1));
}

/** @param {string} src Código. @param {string} attrs Atributos do campo. @param {number} index Posição. @returns {boolean} Tem rótulo. */
function isLabelled(src, attrs, index) {
  if (/aria-label(ledby)?=|\btitle=/.test(attrs)) return true;
  const id = /\bid="([^"]+)"/.exec(attrs)?.[1];
  if (id && src.includes(`for="${id}"`)) return true;
  const open = src.lastIndexOf("<label", index);
  return open > src.lastIndexOf("</label>", index) && open > index - 400;
}

/** @returns {string[]} `arquivo:linha` de cada campo sem rótulo. */
function unlabelledFields() {
  const out = [];
  for (const file of walk(JS_ROOT)) {
    const src = fs.readFileSync(file, "utf8");
    for (const m of src.matchAll(/<(input|textarea|select)\b([^>]*)>/g)) {
      if (NO_LABEL_NEEDED.test(m[2]) || inComment(src, m.index) || isLabelled(src, m[2], m.index)) continue;
      const id = /\bid="\$\{([^}]+)\}"/.exec(m[2])?.[1];
      if (id && src.includes(`for="\${${id}}"`)) continue;
      out.push(`${path.relative(JS_ROOT, file).replaceAll("\\", "/")}:${src.slice(0, m.index).split("\n").length}`);
    }
  }
  return out;
}

test("a11y - todo campo de formulário tem rótulo acessível (placeholder não conta)", () => {
  assert.deepEqual(unlabelledFields(), []);
});

test("a11y - os botões de voto de cada pauta formam um grupo que diz de qual pauta se trata", async () => {
  const { renderDeliberation } = await import("../client/js/render/vote.js");
  const html = renderDeliberation({ id: "p1", communityId: "c1", title: "Reforma da quadra", state: "open", isMember: true, isEligible: true });
  assert.match(html, /role="group" aria-label="Votar na pauta: Reforma da quadra"/);
});
