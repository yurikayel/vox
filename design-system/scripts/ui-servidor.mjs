/**
 * @file Servidor estático local do cliente PWA para validar UI sem deploy: serve `client/` sem cache,
 * troca `/sw.js` por um Service Worker que se desregistra e limpa os caches (o SW do app é a causa de
 * "não vejo a última versão") e injeta nas páginas HTML um script que faz o mesmo e recarrega a aba
 * quando um arquivo de `client/` muda. Não altera nada em `client/`: tudo acontece na resposta.
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const AQUI = path.dirname(fileURLToPath(import.meta.url));

/** axe-core (vem transitivo do addon-a11y): servido em `/__axe.js` para a régua injetar sem violar a CSP. */
const AXE = path.join(AQUI, "..", "node_modules", "axe-core", "axe.min.js");

/** Pasta do cliente PWA servida pelo comando. */
export const CLIENT_DIR = path.join(AQUI, "..", "..", "client");

const TIPOS = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".wasm": "application/wasm",
};

/** Service Worker de limpeza: apaga caches, se desregistra e recarrega as abas controladas. */
const SW_LIMPEZA = `self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) await caches.delete(k);
  await self.registration.unregister();
  for (const c of await self.clients.matchAll({ type: "window" })) c.navigate(c.url);
})()));
`;

/** Script injetado: desregistra SWs, limpa caches e recarrega ao mudar um arquivo (SSE em /__recarregar). */
const SCRIPT_LOCAL = `(async () => {
  try {
    const regs = (await navigator.serviceWorker?.getRegistrations?.()) ?? [];
    for (const r of regs) await r.unregister();
    for (const k of (await globalThis.caches?.keys?.()) ?? []) await caches.delete(k);
    if (regs.length && !sessionStorage.getItem("vox-ui-local")) { sessionStorage.setItem("vox-ui-local", "1"); location.reload(); return; }
  } catch { /* sem SW ou sem cache: nada a limpar */ }
  if (new URLSearchParams(location.search).has("semrecarga")) return;
  new EventSource("/__recarregar").addEventListener("mudou", () => location.reload());
})();
`;

/**
 * Resolve o caminho pedido dentro de `client/` (com fallback para `index.html` em pasta).
 * @param {string} pathname Caminho da URL já decodificado.
 * @returns {string | null} Caminho absoluto de um arquivo, ou null se não existe ou escapa de `client/`.
 */
function resolverArquivo(pathname) {
  let arquivo = path.join(CLIENT_DIR, pathname);
  if (!arquivo.startsWith(CLIENT_DIR)) return null;
  if (fs.existsSync(arquivo) && fs.statSync(arquivo).isDirectory()) arquivo = path.join(arquivo, "index.html");
  return fs.existsSync(arquivo) ? arquivo : null;
}

/**
 * Atende uma requisição estática sem cache.
 * @param {http.IncomingMessage} req Requisição.
 * @param {http.ServerResponse} res Resposta.
 * @param {Set<http.ServerResponse>} ouvintes Conexões SSE abertas.
 * @returns {void}
 */
function atender(req, res, ouvintes) {
  const url = new URL(req.url, "http://x");
  const base = { "cache-control": "no-store" };
  if (url.pathname === "/__recarregar") {
    res.writeHead(200, { ...base, "content-type": "text/event-stream", connection: "keep-alive" });
    res.write(": ok\n\n");
    ouvintes.add(res);
    req.on("close", () => ouvintes.delete(res));
    return;
  }
  if (url.pathname === "/__local.js") return void res.writeHead(200, { ...base, "content-type": TIPOS[".js"] }).end(SCRIPT_LOCAL);
  if (url.pathname === "/__axe.js" && fs.existsSync(AXE)) {
    res.writeHead(200, { ...base, "content-type": TIPOS[".js"] });
    return void fs.createReadStream(AXE).pipe(res);
  }
  if (url.pathname === "/sw.js") return void res.writeHead(200, { ...base, "content-type": TIPOS[".js"] }).end(SW_LIMPEZA);
  const arquivo = resolverArquivo(decodeURIComponent(url.pathname));
  if (!arquivo) return void res.writeHead(404, base).end("não encontrado");
  const tipo = TIPOS[path.extname(arquivo)] ?? "application/octet-stream";
  const cabecalho = url.searchParams.has("fresh") ? { ...base, "clear-site-data": '"cache"' } : base;
  if (path.extname(arquivo) !== ".html") {
    res.writeHead(200, { ...cabecalho, "content-type": tipo });
    return void fs.createReadStream(arquivo).pipe(res);
  }
  const html = fs.readFileSync(arquivo, "utf8").replace("</head>", '<script src="/__local.js"></script></head>');
  res.writeHead(200, { ...cabecalho, "content-type": tipo }).end(html);
}

/**
 * Sobe o servidor do cliente com recarga automática.
 * @param {{ porta?: number }} [opcoes] `porta` 0 escolhe uma livre.
 * @returns {Promise<{ url: string, porta: number, fechar: () => Promise<void> }>} Endereço e função de encerramento.
 */
export async function iniciarServidor({ porta = 0 } = {}) {
  const ouvintes = new Set();
  const servidor = http.createServer((req, res) => atender(req, res, ouvintes));
  let timer = null;
  const vigia = fs.watch(CLIENT_DIR, { recursive: true }, () => {
    clearTimeout(timer);
    timer = setTimeout(() => ouvintes.forEach((r) => r.write("event: mudou\ndata: 1\n\n")), 120);
  });
  await new Promise((ok, erro) => servidor.once("error", erro).listen(porta, "127.0.0.1", ok));
  const real = servidor.address().port;
  return {
    porta: real,
    url: `http://127.0.0.1:${real}`,
    fechar: () => new Promise((ok) => {
      vigia.close();
      ouvintes.forEach((r) => r.end());
      servidor.close(() => ok());
      servidor.closeAllConnections?.();
    }),
  };
}
