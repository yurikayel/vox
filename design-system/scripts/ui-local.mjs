#!/usr/bin/env node
/**
 * @file Ciclo local de UI: sobe o cliente PWA em localhost sem Service Worker e com recarga automática ao salvar,
 * e imprime as URLs (celular 375 px, desktop, galeria). Uso, dentro de `design-system/`:
 * `npm run ui:local [-- --porta 4173] [--abrir] [--galeria]`.
 * `--abrir` abre duas janelas do Chrome com perfil descartável (375×812 e 1280×800); `--galeria` sobe também o Storybook (6006).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { iniciarServidor } from "./ui-servidor.mjs";

const args = process.argv.slice(2);
const porta = Number(args[args.indexOf("--porta") + 1]) || 4173;
const CHROMES = ["C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe", "/usr/bin/google-chrome", "/usr/bin/chromium"];

/**
 * Abre uma janela do Chrome com perfil novo (sem Service Worker nem cache de execuções anteriores).
 * @param {string} url Endereço a abrir.
 * @param {string} tamanho Largura,altura da janela.
 * @returns {void}
 */
function abrirJanela(url, tamanho) {
  const chrome = CHROMES.find((c) => fs.existsSync(c));
  if (!chrome) return void console.warn("Chrome não encontrado: abra as URLs à mão.");
  const perfil = fs.mkdtempSync(path.join(os.tmpdir(), "vox-ui-"));
  spawn(chrome, [`--user-data-dir=${perfil}`, `--window-size=${tamanho}`, "--no-first-run", "--no-default-browser-check", url], { detached: true, stdio: "ignore" }).unref();
}

const servidor = await iniciarServidor({ porta }).catch((e) => {
  console.error(e.code === "EADDRINUSE" ? `Porta ${porta} ocupada: use --porta <outra>.` : e.message);
  process.exit(1);
});
const url = `${servidor.url}/?fresh=1`;
console.log(`\nVox local (sem Service Worker, recarrega ao salvar em client/)\n  celular 375 px : ${url}   (janela 375×812 com --abrir; ou DevTools > modo dispositivo)\n  desktop        : ${url}`);
if (args.includes("--galeria")) {
  console.log("  galeria        : http://localhost:6006 (Storybook, sobe em seguida)");
  spawn("npx", ["storybook", "dev", "-p", "6006", "--no-open"], { stdio: "inherit", shell: true });
} else console.log("  galeria        : adicione --galeria (ou npm run storybook na raiz) para http://localhost:6006");
if (args.includes("--abrir")) {
  abrirJanela(url, "375,812");
  abrirJanela(url, "1280,800");
}
console.log("Ctrl+C encerra.\n");
process.on("SIGINT", () => servidor.fechar().then(() => process.exit(0)));
