import "../tests/setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "client");
const render = await import("../client/js/render.js");
const bskyFeed = await import("../client/js/bsky-feed.js");

test("feed layout - full display name without truncation", () => {
  const bskyPost = bskyFeed.normalizeBskyPost({
    post: {
      uri: "at://did:plc:theintercept/app.bsky.feed.post/3k999",
      cid: "bafyintercept",
      author: {
        handle: "theintercept.com",
        displayName: "The Intercept",
        avatar: "https://theintercept.com/avatar.jpg",
      },
      record: {
        text: "Investigative journalism on junk science across courts.",
        createdAt: "2026-10-28T18:00:00.000Z",
      },
      likeCount: 98,
      replyCount: 2,
    },
  });

  const html = render.renderPostItem(bskyPost);

  // Must contain the full name, never truncated to "The Inte" or "The"
  assert.ok(html.includes("The Intercept"), "Display name 'The Intercept' should be preserved in full");
  assert.ok(!html.includes("The Inte "), "Truncated 'The Inte ' should not appear");
  assert.match(html, /class="post-head-name"[^>]*><span>The Intercept<\/span>/);
  assert.ok(html.includes("post-head-ext"), "selo de rede externa na mesma linha");
});

test("feed layout - foto: cabeçalho antes da mídia, ações depois dela e comentários no fim", () => {
  const html = render.renderPostItem({
    id: "post_intercept_photo",
    author: "theintercept.com",
    authorDisplay: "The Intercept",
    title: "Vozes da Investigação",
    body: "Reportagem fotográfica exclusiva.",
    image: "https://example.com/theintercept-hero.jpg",
    ts: Date.now(),
  });
  const ordem = ["post-head", "Vozes da", "post-media-hero", "post-toolbar", "post-comments"].map((s) => html.indexOf(s));
  assert.ok(ordem.every((i) => i >= 0), ordem.join());
  assert.deepEqual(ordem, [...ordem].sort((a, b) => a - b));
});

test("feed layout - CSS rules enforce wider post width (640px)", () => {
  const css = fs.readFileSync(path.join(root, "css/style.css"), "utf8");

  // 1. Post width standardized wider: 640px
  assert.ok(css.includes("--feed-max: 640px;"), "Feed max variable must be 640px");
  assert.ok(css.includes("var(--feed-max, 640px)"), "Fallback must use 640px");

});
