import "../tests/setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as render from "../client/js/render.js";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "client");

test("post com foto: cabeçalho, texto uma vez só, foto e barra", () => {
  const html = render.renderPostItem({
    id: "overlay-1",
    title: "Mutirão na praça",
    body: "Mutirão na praça\nPlantamos mudas #verde #comunidade",
    image: "https://example.com/photo.jpg",
    author: "vx_demo_mg",
    ts: Date.now(),
  });
  assert.ok(html.includes("post-media-hero"));
  assert.ok(html.includes("post-media-lightbox-trigger"));
  assert.ok(html.includes('<header class="post-head">'));
  assert.ok(html.includes("btn-post-more-menu"));
  assert.ok(html.includes("post-toolbar"));
  assert.ok(html.includes("btn-save"));
  assert.ok(!html.includes("Demo ·"));
  assert.equal(html.match(/>#verde</g).length, 1, "o texto sai uma vez só, acima da foto");
  assert.ok(html.indexOf(">#verde<") < html.indexOf("post-media-hero"));
});

test("photo chrome - caption-only não duplica título no expander", () => {
  const unique = "LinhaUnicaOverlayDedupe";
  const html = render.renderPostItem({
    id: "overlay-dup",
    title: unique,
    body: unique,
    image: "https://example.com/x.jpg",
    imageAlt: "foto demo",
    author: "vx_demo_sp",
  });
  assert.ok(!html.includes("post-photo-title"));
  const commentsSlice = html.slice(html.indexOf("post-comments-surface"));
  assert.ok(!commentsSlice.includes("post-photo-message"), "Expander não duplica legenda quando title == body");
});

test("post overlay - index.html exposes lightbox shell", () => {
  const indexHtml = fs.readFileSync(path.join(root, "index.html"), "utf8");
  assert.ok(indexHtml.includes('id="post-media-lightbox"'));
  assert.ok(indexHtml.includes("post-lightbox"));
});

test("cartão - CSS sem as marcações antigas do cabeçalho e da barra", () => {
  for (const file of ["style.css", "agora.css", "sv-agora.css", "sv-tokens.css"]) {
    const css = fs.readFileSync(path.join(root, "css", file), "utf8");
    assert.doesNotMatch(css, /\.post-ig-|\.post-media-header|\.btn-overlay-follow|\.post-photo-bleed|\.post-photo-message/, file);
  }
  const css = fs.readFileSync(path.join(root, "css/style.css"), "utf8");
  assert.ok(css.includes(".post-lightbox"));
  assert.ok(css.includes(".post-more-sheet"));
});
