import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as render from "../client/js/render.js";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "client");

test("post more menu - hero exposes trigger with post id", () => {
  const html = render.renderPostItem({
    id: "pm-1",
    title: "Foto",
    image: "https://example.com/p.jpg",
    author: "vx_demo_ac",
    ts: Date.now(),
  });
  assert.ok(html.includes("btn-post-more-menu"));
  assert.ok(html.includes('data-post-id="pm-1"'));
  assert.ok(!html.includes("Demo · AC"));
  assert.ok(html.includes("post-ig-header"));
});

test("post more menu - module defines sheet id and closed-by-default", () => {
  const src = fs.readFileSync(path.join(root, "js/app/post-more-menu.js"), "utf8");
  const actionsSrc = fs.readFileSync(path.join(root, "js/app/post-more-actions.js"), "utf8");
  assert.ok(src.includes("post-more-sheet"));
  assert.ok(actionsSrc.includes("Denunciar"));
  assert.ok(actionsSrc.includes("QR deste link"));
  assert.ok(actionsSrc.includes('action: "qr"'));
  assert.ok(src.includes('aria-hidden", "true"'));
  assert.ok(src.includes("is-open"));
  assert.ok(!src.includes("ensurePostMoreSheet();\n  if (!wired)"));
  assert.ok(src.includes("lastOpener"));
  assert.ok(!actionsSrc.includes("Incorporar"), "sem ação que o app não cumpre");
});

test("post more menu - CSS hides sheet until is-open", () => {
  const css = fs.readFileSync(path.join(root, "css/style.css"), "utf8");
  assert.ok(css.includes(".post-more-sheet:not(.is-open)"));
  assert.ok(css.includes("display: none !important"));
  assert.ok(css.includes(".post:has(.toolbar-overflow[open])"));
});

test("post more menu - Apoiar mora na folha, nenhuma barra tem zap solto", () => {
  const html = render.renderPostItem({
    id: "pm-zap-1",
    title: "Foto",
    image: "https://example.com/p.jpg",
    author: "vx_demo_ac",
    ts: Date.now(),
  });
  assert.ok(html.includes("post-ig-toolbar"));
  assert.ok(!html.includes("btn-zap-post"));
  const src = fs.readFileSync(path.join(root, "js/app/post-more-actions.js"), "utf8");
  assert.ok(src.includes('action: "zap"'));
  assert.ok(src.includes("Apoiar com Pix"));
  assert.ok(!src.includes('action: "save"') && !src.includes('action: "share"'), "Salvar e Enviar moram na barra");
  assert.ok(!src.includes('action: "repost"'), "Republicar já está na barra");
});

test("post more menu - route closes sheet on navigation", () => {
  const src = fs.readFileSync(path.join(root, "js/app/route.js"), "utf8");
  assert.ok(src.includes("closePostMoreMenu"));
});
