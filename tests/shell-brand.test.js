import "../tests/setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { brandMarkSrcForColorScheme } from "../client/js/render/shell.js";
import { readShellRenderSource } from "./helpers/shell-render-source.mjs";

const styleCss = fs.readFileSync(
  path.join(path.dirname(fileURLToPath(import.meta.url)), "../client/css/style.css"),
  "utf8"
);

const shellSrc = readShellRenderSource(path.join(path.dirname(fileURLToPath(import.meta.url)), "../client"));

test("shell brand — Sovereign Agora: nav Ágora usa ícone de fórum, marca fica só no topo, em imagem", () => {
  const navBlock = shellSrc.match(/const NAV_ITEMS = \[[\s\S]*?\];/)?.[0] ?? "";
  assert.ok(navBlock.includes('tab: "home"') && navBlock.includes("ICONS.agora"));
  const wordmark = shellSrc.match(/function renderAgoraWordmark\(\)[\s\S]*?^}/m)?.[0] ?? "";
  assert.ok(wordmark.includes("BRAND_MARK_SRC") && wordmark.includes("BRAND_MARK_LIGHT_SRC"));
});

test("shell brand — um arquivo de marca por tema", () => {
  assert.equal(brandMarkSrcForColorScheme(false), "icons/marca-vox-preto.png");
  assert.equal(brandMarkSrcForColorScheme(true), "icons/marca-vox-cores.png");
  assert.ok(shellSrc.includes("export const BRAND_MARK_SRC"));
  assert.ok(shellSrc.includes('BRAND_MARK_FALLBACK_SRC = "icons/logo-mark.png"'), "a antiga fica só de reserva, sem internet");
  assert.ok(!shellSrc.includes("attachBrandMarkTheme"));
  assert.ok(!shellSrc.includes("icons/icon-512.png"));
});

test("shell brand — a marca é só o símbolo, sem o nome escrito ao lado", () => {
  assert.ok(shellSrc.includes("function renderAgoraWordmark()"));
  assert.ok(!shellSrc.includes("agora-wordmark-text"));
  assert.ok(!shellSrc.includes("agora-wordmark-sub"));
  assert.ok(!/class="sidebar-brand/.test(shellSrc), "sem o legado sidebar-brand");
});

test("shell sidebar — IA estável (nav, postar, feed slot, footer)", () => {
  assert.ok(shellSrc.includes("sidebar-compose-slot"));
  assert.ok(shellSrc.includes("sidebar-feed-slot"));
  assert.ok(shellSrc.includes("sidebar-sync-slot"));
  assert.ok(shellSrc.includes("sidebar-network-slot"));
  assert.ok(shellSrc.includes("sidebar-account-slot"));
  assert.ok(shellSrc.includes("ICONS.people"));
  assert.ok(shellSrc.includes('href="#/?feed=civic"'));
  assert.ok(shellSrc.includes("ICONS.following"));
  const sidebarBlock = shellSrc.match(/function renderSidebar\([\s\S]*?^}/m)?.[0] ?? "";
  const navIdx = sidebarBlock.indexOf('aria-label="Seções"');
  const composeIdx = sidebarBlock.indexOf("sidebar-compose-slot");
  const feedIdx = sidebarBlock.indexOf("${feedSlot}");
  const footerIdx = sidebarBlock.indexOf("renderSidebarFooter");
  assert.ok(navIdx >= 0 && navIdx < composeIdx && composeIdx < feedIdx && feedIdx < footerIdx);
  assert.ok(!sidebarBlock.includes("${feedNav}"));
  assert.ok(shellSrc.includes("classList.add(\"is-active\")"));
});

test("shell layout — Sovereign Agora: topbar com busca e identidade (malha fica nas configurações)", () => {
  assert.ok(shellSrc.includes('<header class="agora-topbar'));
  assert.ok(shellSrc.includes('id="agora-search-form"'));
  const topBar = shellSrc.slice(shellSrc.indexOf("function renderTopBar"), shellSrc.indexOf("function renderDrawerKeyRow"));
  assert.ok(topBar.length > 0 && !topBar.includes("agora-mesh-chip"), "selo de malha saiu da barra do topo");
  assert.ok(shellSrc.includes('class="agora-drawer-link" href="#/status"'), "Saúde da rede fica na gaveta");
  assert.ok(shellSrc.includes('class="agora-drawer-link" href="#/settings/network"'));
  assert.ok(!shellSrc.includes("agora-protocol-strip"), "sem faixa decorativa de protocolo");
  assert.ok(!shellSrc.includes("agora-identity-key"), "chip de identidade mostra só o nome");
  assert.ok(!shellSrc.includes("agora-topbar-vote"), "Vote fica na navegação primária, não na topbar");
  assert.ok(shellSrc.includes('id="agora-identity-toggle"'));
  assert.ok(shellSrc.includes('id="agora-identity-drawer"'));
  assert.ok(!styleCss.includes(".top-bar"), "o legado .top-bar continua fora do style.css");
  assert.ok(shellSrc.includes("<main id=\"app-main\"></main>"));
});
