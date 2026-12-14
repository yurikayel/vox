import "../tests/setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const render = await import("../client/js/render.js");

/** Pedaço do HTML da entrada (primeiro degrau), sem os passos "já tenho conta" e pacto. */
function entryStepHtml() {
  const c = { innerHTML: "" };
  render.renderOAuthEnrich(c);
  const html = c.innerHTML;
  const start = html.indexOf('data-genesis-step="entry"');
  const end = html.indexOf('data-genesis-step="have"');
  return html.slice(start, end);
}

test("entrada em dois degraus: o nome fica à vista e e-mail e senha ficam recolhidos", () => {
  const entry = entryStepHtml();
  const detailsAt = entry.indexOf('<details class="genesis-proteger"');
  assert.ok(detailsAt > 0, "falta o bloco recolhido");
  assert.ok(!/<details[^>]*\sopen/.test(entry), "o bloco começa fechado");
  assert.ok(entry.includes("Proteger com e-mail e senha (opcional)"));
  const detailsEnd = entry.indexOf("</details>");
  for (const id of ["oauth-entry-email-input", "oauth-entry-pass-input", "btn-oauth-toggle-pass"]) {
    const at = entry.indexOf(`id="${id}"`);
    assert.ok(at > detailsAt && at < detailsEnd, `#${id} deve ficar dentro do bloco recolhido`);
  }
  assert.ok(entry.indexOf('id="oauth-custom-name-input"') < detailsAt, "o nome vem antes do bloco recolhido");
});

test("entrada em dois degraus: um só botão principal e sem o atalho repetido 'Entrar só com o nome'", () => {
  const entry = entryStepHtml();
  assert.equal((entry.match(/agora-btn--primary/g) || []).length, 1);
  assert.ok(!entry.includes("btn-oauth-name-only") && !entry.includes("Entrar só com o nome"));
  assert.ok(entry.includes('id="btn-oauth-save-name"') && entry.includes('id="btn-oauth-skip"'));
});

test("entrada em dois degraus: textos dos campos cabem a 375 px", () => {
  const entry = entryStepHtml();
  for (const m of entry.matchAll(/placeholder="([^"]*)"/g)) {
    assert.ok(m[1].length <= 26, `placeholder longo demais para 375 px: "${m[1]}"`);
  }
  const css = readFileSync(new URL("../client/css/sv-agora.css", import.meta.url), "utf8");
  assert.match(css, /\.genesis-pass-row\s*\{[^}]*flex-wrap:\s*wrap/, "a linha da senha quebra em vez de cortar");
  assert.match(css, /\.genesis-proteger__summary\s*\{[^}]*min-height:\s*44px/, "o título do bloco tem alvo de 44 px");
});
