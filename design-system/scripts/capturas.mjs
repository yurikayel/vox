#!/usr/bin/env node
/**
 * @file Capturas por SHA da galeria estática: cada story nos dois temas e em 375×667 e 390×844.
 * Uso: `npm run build && node scripts/capturas.mjs <pasta-de-saida> [caminho-do-chrome]`.
 * A saída vai para `<pasta>/<sha>/<tema>-<largura>/<story>.png`; o SHA é o HEAD do repositório.
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const ESTATICO = path.join(AQUI, "..", "storybook-static");
const [saida, chrome] = process.argv.slice(2);
if (!saida) {
  console.error("Informe a pasta de saída.");
  process.exit(2);
}
const TIPOS = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".woff2": "font/woff2" };
const TELAS = [[375, 667], [390, 844]];
const TEMAS = ["claro", "escuro"];

/**
 * Sobe um servidor estático para a pasta do build.
 * @returns {Promise<http.Server>} Servidor ouvindo em porta livre.
 */
function servir() {
  const servidor = http.createServer((req, res) => {
    const arquivo = path.join(ESTATICO, decodeURIComponent(new URL(req.url, "http://x").pathname));
    if (!arquivo.startsWith(ESTATICO) || !fs.existsSync(arquivo) || fs.statSync(arquivo).isDirectory()) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { "content-type": TIPOS[path.extname(arquivo)] ?? "application/octet-stream" });
    fs.createReadStream(arquivo).pipe(res);
  });
  return new Promise((ok) => servidor.listen(0, "127.0.0.1", () => ok(servidor)));
}

const sha = execFileSync("git", ["rev-parse", "--short=10", "HEAD"], { cwd: AQUI }).toString().trim();
const ids = Object.values(JSON.parse(fs.readFileSync(path.join(ESTATICO, "index.json"), "utf8")).entries)
  .filter((e) => e.type === "story" && !e.id.includes("claro-e-escuro"))
  .map((e) => e.id);
const servidor = await servir();
const base = `http://127.0.0.1:${servidor.address().port}`;
const navegador = await chromium.launch({ executablePath: chrome, headless: true });
for (const tema of TEMAS) {
  for (const [largura, altura] of TELAS) {
    const pasta = path.join(saida, sha, `${tema}-${largura}`);
    fs.mkdirSync(pasta, { recursive: true });
    const pagina = await navegador.newPage({ viewport: { width: largura, height: altura } });
    for (const id of ids) {
      await pagina.goto(`${base}/iframe.html?id=${encodeURIComponent(id)}&viewMode=story&globals=tema:${tema}`);
      await pagina.waitForTimeout(700);
      await pagina.screenshot({ path: path.join(pasta, `${id}.png`), fullPage: true });
    }
    await pagina.close();
  }
}
await navegador.close();
servidor.close();
console.log(`Capturas em ${path.join(saida, sha)} (${ids.length} stories × ${TEMAS.length} temas × ${TELAS.length} telas)`);
