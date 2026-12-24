import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as render from "../client/js/render.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const css = fs.readFileSync(path.join(__dirname, "../client/css/style.css"), "utf8");

test("feed follow - CSS Seguir texto no header sobre mídia", () => {
  assert.ok(css.includes(".post-media-header"));
  assert.ok(css.includes(".btn-overlay-follow"));
});

test("feed follow - comentários decoupled do overlay", () => {
  const html = render.renderPostItem({
    id: "c1",
    title: "Debate",
    body: "Texto",
    image: "https://example.com/x.jpg",
    author: "vx_demo_mg",
    repliesCount: 1,
    ts: Date.now(),
  });
  assert.ok(html.includes("post-comments-surface"));
  const commentsIdx = html.indexOf("post-comments");
  const mediaBlock = html.slice(html.indexOf("post-media-container"), commentsIdx === -1 ? html.length : commentsIdx);
  assert.ok(!mediaBlock.includes("post-comments"));
  assert.ok(html.includes("post-ig-toolbar"));
  assert.ok(!html.includes("post-toolbar"));
});

test("feed toolbar - o ⋯ abre a folha única e estrela e copy-md saem da barra", () => {
  const html = render.renderPostItem({
    id: "t1",
    title: "Post",
    author: "vx_demo_sp",
    ts: Date.now(),
  });
  assert.ok(html.includes('role="toolbar"') && html.includes("post-bar"), "barra única");
  assert.ok(html.includes("btn-post-more-menu"), "o ⋯ da barra abre a folha única");
  assert.ok(!html.includes("toolbar-overflow"), "sem o menu <details> antigo");
  assert.ok(!html.includes("btn-star") && !html.includes("btn-copy-md"), "estrela e copiar .md moram na folha");
  assert.ok(html.includes("btn-save"));
});
