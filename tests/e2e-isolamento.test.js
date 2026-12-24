/**
 * @file Guarda de rede dos roteiros que abrem navegador em `e2e/`, `scripts/` e `tests/`: nenhum pode falar com servidor
 * real. O navegador só abre pelos ajudantes isolados, o `client/` só é servido pelo servidor comum (que entrega a
 * sinalização vazia) e quem cria contexto próprio usa esse servidor. Regra e motivo: docs/TESTES.md §3.1.0.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { DEFAULT_SIGNALING_CONFIG } from "../scripts/e2e-lib.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const ESTE = "tests/e2e-isolamento.test.js";
/** Únicos que podem abrir o navegador. */
const ABREM = new Set(["e2e/navegador.py", "scripts/e2e-lib.mjs"]);
/** Únicos que podem servir `client/` e criar contexto sem outro ajudante. */
const SERVEM = new Set(["e2e/test_vox_e2e.py", "scripts/e2e-lib.mjs"]);
/** Abrem página estática própria, sem o app: não precisam da sinalização vazia. */
const SEM_APP = new Set(["e2e/test_sinais_helper.py", "e2e/test_touch_targets_helper.py"]);

const ABRE_NAVEGADOR = /\.launch\w*\s*\(|\.connect(?:_over_cdp|OverCDP)?\s*\(\s*["'`]?(?:wss?|http):|connect_over_cdp|connectOverCDP|--headless|--remote-debugging|\b(?:puppeteer|selenium|webbrowser)\b/;
const USA_AJUDANTE = /\b(?:abrir_navegador|launchIsolatedBrowser|_new_isolated_page|createIsolatedPage|PlaywrightE2EHarness)\b/;
const SERVIDOR_PROPRIO = /\bcreateServer\s*\(|\b(?:Simple|Base)HTTPRequestHandler\b|-m["', ]+http\.server/;
const CONTEXTO_PROPRIO = /\.(?:new_context|newContext)\s*\(|browser\.(?:new_page|newPage)\s*\(/;
const SERVIDOR_COMUM = /\b(?:_QuietHandler|_start_static_server|startStaticClientServer|PlaywrightE2EHarness)\b/;

/**
 * Motivos pelos quais um roteiro não está isolado.
 * @param {string} arquivo Caminho relativo à raiz, com `/`.
 * @param {string} texto Conteúdo do arquivo.
 * @returns {string[]} Um motivo por regra violada; vazio quando está isolado.
 */
function falhasDeIsolamento(arquivo, texto) {
  const falhas = [];
  if (ABRE_NAVEGADOR.test(texto) && !ABREM.has(arquivo)) falhas.push("abre o navegador sem `abrir_navegador` (Python) ou `launchIsolatedBrowser` (Node)");
  if (USA_AJUDANTE.test(texto) && SERVIDOR_PROPRIO.test(texto) && !SERVEM.has(arquivo)) falhas.push("serve o app por conta própria, sem a sinalização vazia");
  if (CONTEXTO_PROPRIO.test(texto) && !SERVIDOR_COMUM.test(texto) && !SEM_APP.has(arquivo)) falhas.push("cria contexto sem o servidor comum");
  return falhas;
}

test("isolamento: nenhum roteiro de e2e/, scripts/ e tests/ abre o app com saída para a rede", () => {
  const saida = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", "e2e", "scripts", "tests"], { cwd: ROOT, encoding: "utf8" });
  const arquivos = saida.split("\0").filter((f) => /\.(?:py|mjs|cjs|js|sh|ps1)$/.test(f) && f !== ESTE && fs.existsSync(path.join(ROOT, f)));
  const lidos = arquivos.map((f) => [f, fs.readFileSync(path.join(ROOT, f), "utf8")]);
  assert.ok(lidos.filter(([, t]) => USA_AJUDANTE.test(t)).length > 20, "a varredura tem de achar os roteiros que abrem o navegador");
  const achados = lidos.flatMap(([f, t]) => falhasDeIsolamento(f, t).map((motivo) => `${f}: ${motivo}`));
  assert.deepEqual(achados, []);
});

test("isolamento: a guarda reprova cada jeito de escapar e aceita o caminho certo", () => {
  const reprova = {
    "launch em Python": "b = pw.chromium.launch(headless=True)",
    "perfil persistente": "pw.chromium.launch_persistent_context(pasta)",
    "launch em Node": "const b = await chromium.launch(opts);",
    "Chrome pela linha de comando": 'spawn(chrome, ["--headless=new", url])',
    "navegador já aberto": "pw.chromium.connect_over_cdp(alvo)",
    "servidor próprio": "const b = await launchIsolatedBrowser(); http.createServer(serve);",
    "contexto sem o servidor comum": "b = abrir_navegador(pw); ctx = b.new_context()",
  };
  for (const [nome, texto] of Object.entries(reprova)) assert.equal(falhasDeIsolamento("e2e/novo.py", texto).length, 1, nome);
  const certo = "httpd, url = _start_static_server(); b = abrir_navegador(pw); ctx = b.new_context()";
  assert.deepEqual(falhasDeIsolamento("e2e/novo.py", certo), []);
});

test("isolamento: a configuração comum desliga o Nostr e só deixa resolver 127.0.0.1", () => {
  const { regrasDeNome, sinalizacao } = JSON.parse(fs.readFileSync(path.join(ROOT, "e2e/isolamento.json"), "utf8"));
  assert.deepEqual(DEFAULT_SIGNALING_CONFIG, sinalizacao);
  assert.equal(sinalizacao.nostrSignaling.enabled, false, "lista vazia não basta: o app completa com relays embutidos");
  for (const lista of ["signalingUrls", "nostrRelays", "webtorrentTrackers", "stun", "turn"]) assert.deepEqual(sinalizacao[lista], [], lista);
  const regras = regrasDeNome.split(", ");
  assert.equal(regras.at(-1), "MAP * ~NOTFOUND", "a última regra barra todo o resto");
  assert.deepEqual(regras.slice(0, -1), ["MAP 127.0.0.1:3920 ~NOTFOUND", "MAP 127.0.0.1:3921 ~NOTFOUND", "MAP 127.0.0.1 127.0.0.1"]);
});
