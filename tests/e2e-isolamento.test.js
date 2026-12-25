/**
 * @file Guarda de rede dos roteiros que abrem navegador em `e2e/`, `scripts/` e `tests/`: nenhum pode falar com servidor
 * real. Citar o Playwright, um motor (`chromium`, `firefox`, `webkit`) ou um navegador num subprocesso reprova, salvo nos
 * ajudantes e na lista curta de exceções; o `client/` só é servido pelo servidor comum (que entrega a sinalização vazia)
 * e quem cria contexto próprio usa esse servidor. O que a guarda cobre e o que não vê: docs/TESTES.md §3.1.0.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { DEFAULT_SIGNALING_CONFIG } from "../scripts/e2e-lib.mjs";

/** Pastas varridas inteiras. */
const DENTRO = /^(?:e2e|scripts|tests)\//;
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const ESTE = "tests/e2e-isolamento.test.js";
/** Únicos que podem abrir o navegador. */
const ABREM = new Set(["e2e/navegador.py", "scripts/e2e-lib.mjs"]);
/** Importam o Playwright só para entregar `pw` a `abrir_navegador`, ou para saber se ele está instalado. Não podem citar motor. */
const IMPORTAM = new Set([
  "e2e/auditoria_a11y_rotas.py", "e2e/capture_dungeon_ui.py", "e2e/relatorio_alvos_de_toque.py", "e2e/test_offline_boot_e2e.py",
  "e2e/test_sinais_helper.py", "e2e/test_touch_targets_helper.py", "e2e/test_vox_e2e.py", "tests/e2e-touch-targets-helper.test.js",
]);
/** Únicos que podem servir `client/` e criar contexto sem outro ajudante. */
const SERVEM = new Set(["e2e/test_vox_e2e.py", "scripts/e2e-lib.mjs"]);
/** Abrem página estática própria, sem o app: não precisam da sinalização vazia. */
const SEM_APP = new Set(["e2e/test_sinais_helper.py", "e2e/test_touch_targets_helper.py"]);

const CODIGO = /\.(?:pyw?|[cm]?[jt]sx?|sh|ps1|bat|cmd)$/;
/** Texto que cita o Playwright sem abrir nada: a asserção `expect`, o tipo no JSDoc e a instalação. */
const INOFENSIVO = /from playwright\.sync_api import expect[ \t]*$|\{import\("playwright-core"\)\.[A-Z]\w+\}|\bpip install playwright\b|\bplaywright(?:-core)? install(?: chromium)?\b/gm;
const PLAYWRIGHT = /playwright|loadPlaywright|PLAYWRIGHT_CORE_PATH|puppeteer|selenium|webdriver/;
const MOTOR = /\bchromium\b(?!-)|\.(?:firefox|webkit)\b|["'`](?:firefox|webkit)["'`]|\{[^{}]*\b(?:firefox|webkit)\b[^{}]*\}\s*(?:=|from\b)/;
const ABRE_NAVEGADOR = /\.launch\w*\s*\(|["'`]launch\w*["'`]|connect_over_cdp|connectOverCDP|--headless|--remote-debugging|\b(?:webbrowser|startfile|xdg-open)\b|\b(?:start|Start-Process|open)\b[\s"'`,[]*https?:/;
const TROCA_A_REGRA = /--host-(?:resolver-)?rules|--proxy-(?:server|pac-url)/;
const SUBPROCESSO = /\bchild_process\b|\bsubprocess\b|\bos\.(?:system|popen|exec\w*|spawn\w*)\b|processo-filho/;
/** "Chromium" com maiúscula é prosa (rótulo, mensagem); o executável sai em minúscula, como `chrome` ou numa variável `CHROM…`. */
const NAVEGADOR = /(?<![a-z-])(?:chrome(?!\.js)|Chrome|CHROM(?:E|IUM)|chromium)|msedge|microsoft-edge|[Ff]irefox|\bbrave\b|\bopera\b|\b[Ss]afari\b|iexplore/;
const USA_AJUDANTE = /\b(?:abrir_navegador|launchIsolatedBrowser|_new_isolated_page|createIsolatedPage|PlaywrightE2EHarness)\b/;
const SERVIDOR_PROPRIO = /\bcreateServer\s*\(|\b(?:Simple|Base)HTTPRequestHandler\b|-m["', ]+http\.server/;
const CONTEXTO_PROPRIO = /\.(?:new_context|newContext)\s*\(|["'`](?:new_context|newContext)["'`]|browser\.(?:new_page|newPage)\s*\(/;
const SERVIDOR_COMUM = /\b(?:_QuietHandler|_start_static_server|startStaticClientServer|PlaywrightE2EHarness)\b/;

/** Tira as linhas que são só comentário e as citações inofensivas; linha que fecha o comentário e segue com código fica. */
function semComentario(arquivo, texto) {
  const comentario = /\.(?:pyw?|sh|ps1)$/.test(arquivo) ? /^[ \t]*#.*$/gm : /^[ \t]*(?:\/\/.*|\*(?: (?!.*\*\/).*)?)$/gm;
  return texto.replace(/\r/g, "").replace(comentario, "").replace(INOFENSIVO, "");
}

/** `true` se o roteiro é de linha de comando ou chama processo e cita um navegador. */
const chamaNavegador = (arquivo, codigo) => (/\.(?:sh|ps1|bat|cmd)$/.test(arquivo) || SUBPROCESSO.test(codigo)) && NAVEGADOR.test(codigo);

/**
 * Motivos pelos quais um roteiro não está isolado.
 * @param {string} arquivo Caminho relativo à raiz, com `/`.
 * @param {string} texto Conteúdo do arquivo.
 * @returns {string[]} Um motivo por regra violada; vazio quando está isolado.
 */
function falhasDeIsolamento(arquivo, texto) {
  const falhas = [];
  const codigo = semComentario(arquivo, texto);
  const importa = PLAYWRIGHT.test(codigo) && !IMPORTAM.has(arquivo);
  if (!ABREM.has(arquivo) && (importa || MOTOR.test(codigo) || ABRE_NAVEGADOR.test(codigo) || chamaNavegador(arquivo, codigo))) {
    falhas.push("abre o navegador sem `abrir_navegador` (Python) ou `launchIsolatedBrowser` (Node)");
  }
  if (!ABREM.has(arquivo) && TROCA_A_REGRA.test(codigo)) falhas.push("troca a regra de nomes do ajudante");
  if (USA_AJUDANTE.test(codigo) && SERVIDOR_PROPRIO.test(codigo) && !SERVEM.has(arquivo)) falhas.push("serve o app por conta própria, sem a sinalização vazia");
  if (CONTEXTO_PROPRIO.test(codigo) && !SERVIDOR_COMUM.test(codigo) && !SEM_APP.has(arquivo)) falhas.push("cria contexto sem o servidor comum");
  return falhas;
}

/**
 * Arquivos de código do repositório que `texto` importa ou cita entre aspas: por caminho relativo, por caminho desde a raiz
 * ou só pelo nome (`path.join(ROOT, "tools", "x.mjs")`, `import x` em Python). Pelo nome, `client/` fica de fora.
 * @param {string} arquivo Caminho de quem cita.
 * @param {string} texto Conteúdo de quem cita.
 * @param {{ todos: Set<string>, porNome: Map<string, string[]> }} repo Arquivos de código versionados.
 * @returns {string[]}
 */
function citados(arquivo, texto, { todos, porNome }) {
  const codigo = semComentario(arquivo, texto);
  const nomes = [...codigo.matchAll(/["'`]([\w@./\\-]+\.\w+)["'`]/g)].map((m) => m[1].replace(/\\/g, "/")).filter((n) => CODIGO.test(n));
  const py = /\.pyw?$/.test(arquivo) ? [...codigo.matchAll(/^[ \t]*(?:from|import)[ \t]+([\w.]+)/gm)].map((m) => `${m[1].split(".").at(-1)}.py`) : [];
  return [...nomes, ...py].flatMap((n) => {
    const diretos = [path.posix.join(path.posix.dirname(arquivo), n), path.posix.normalize(n)].filter((c) => todos.has(c));
    return diretos.length > 0 ? diretos : (porNome.get(path.posix.basename(n)) ?? []);
  });
}

/**
 * Falhas dos módulos de fora das três pastas a que um roteiro chega, por import ou execução, em qualquer altura.
 * @param {[string, string][]} roteiros Pares caminho e conteúdo.
 * @param {{ todos: Set<string>, porNome: Map<string, string[]> }} repo Arquivos de código versionados.
 * @param {(arquivo: string) => string} ler Lê um arquivo do repositório.
 * @returns {string[]}
 */
function falhasDeFora(roteiros, repo, ler) {
  const origem = new Map();
  const seguir = (de, texto) => {
    for (const alvo of citados(de, texto, repo)) if (!DENTRO.test(alvo) && !origem.has(alvo)) origem.set(alvo, de);
  };
  roteiros.forEach(([arquivo, texto]) => seguir(arquivo, texto));
  const achados = [];
  for (const [alvo, de] of origem) {
    const texto = ler(alvo);
    seguir(alvo, texto);
    achados.push(...falhasDeIsolamento(alvo, texto).map((motivo) => `${de} chega a ${alvo}: ${motivo}`));
  }
  return achados;
}

/** Monta o índice de arquivos de código a partir da lista de caminhos. */
function indexar(caminhos) {
  const porNome = new Map();
  for (const c of caminhos.filter((f) => !f.startsWith("client/"))) porNome.set(path.posix.basename(c), [...(porNome.get(path.posix.basename(c)) ?? []), c]);
  return { todos: new Set(caminhos), porNome };
}

test("isolamento: nenhum roteiro de e2e/, scripts/ e tests/ abre o app com saída para a rede", () => {
  const saida = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const caminhos = saida.split("\0").filter((f) => CODIGO.test(f) && f !== ESTE && fs.existsSync(path.join(ROOT, f)));
  const ler = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
  const lidos = caminhos.filter((f) => DENTRO.test(f)).map((f) => [f, ler(f)]);
  assert.ok(lidos.filter(([, t]) => USA_AJUDANTE.test(t)).length > 20, "a varredura tem de achar os roteiros que abrem o navegador");
  const achados = lidos.flatMap(([f, t]) => falhasDeIsolamento(f, t).map((motivo) => `${f}: ${motivo}`));
  assert.deepEqual([...achados, ...falhasDeFora(lidos, indexar(caminhos), ler)], []);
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
    "import do Playwright em Python": "from playwright.sync_api import sync_playwright",
    "import com expect e mais um nome": "from playwright.sync_api import expect, sync_playwright",
    "sync_playwright reaproveitado": "from test_vox_e2e import sync_playwright",
    "import do Playwright em Node": 'import * as p from "@playwright/test";',
    "caminho do Playwright pelo ambiente": "await import(process.env.PLAYWRIGHT_CORE_PATH)",
    "carregador do ajudante": 'import { loadPlaywright } from "./e2e-lib.mjs";',
    "subprocesso com chrome": 'subprocess.run(["chrome", url])',
    "subprocesso com o caminho do Chrome": 'import { spawn } from "node:child_process"; spawn(CHROME_PATH, [url])',
    "npx playwright screenshot": 'execSync("npx playwright screenshot " + url)',
    "instala e abre na mesma linha": 'os.system("playwright install chromium && playwright open " + url)',
    "launch desestruturado": "const { launch } = chromium;",
    "launch entre colchetes": 'await chromium["launch"]()',
    "launch por getattr": 'getattr(pw.chromium, "launch")()',
    "motor por getattr": 'getattr(pw, "firefox")',
    "motor desestruturado": "const { webkit: w } = motores;",
    "launch guardado em variável": "abre = pw.chromium.launch",
    "connect com endereço em variável": "await chromium.connect(alvo)",
    "navegador padrão do sistema": "import webbrowser",
    "código depois do comentário": "/**\n * nota */ await chromium.launch()",
    "regra trocada nos argumentos": 'abrir_navegador(pw, ["--proxy-server=x:1"])',
    "contexto por getattr": 'b = abrir_navegador(pw); getattr(b, "new_context")()',
  };
  for (const [nome, texto] of Object.entries(reprova)) assert.equal(falhasDeIsolamento("e2e/novo.py", texto).length, 1, nome);
  for (const [arquivo, texto] of [["scripts/abre.bat", 'start "" "https://exemplo.test"'], ["scripts/abre.cmd", "chrome.exe %1"], ["scripts/abre.ps1", "& $chromePath $url"]]) {
    assert.equal(falhasDeIsolamento(arquivo, texto).length, 1, arquivo);
  }
  for (const f of ["a.ts", "a.mts", "a.cts", "a.bat", "a.cmd", "a.ps1", "a.sh", "a.py", "a.mjs"]) assert.match(f, CODIGO);
  assert.equal(falhasDeIsolamento("e2e/test_vox_e2e.py", "sync_playwright().start().chromium").length, 1, "a exceção de import não deixa citar motor");
});

test("isolamento: a guarda aceita o caminho certo e a menção que não abre nada", () => {
  const aceita = {
    "ajudante com o servidor comum": "httpd, url = _start_static_server(); b = abrir_navegador(pw); ctx = b.new_context()",
    "só a asserção": "from playwright.sync_api import expect\n",
    "instrução de instalar": '"""Use `pip install playwright` e `python -m playwright install chromium`."""',
    "comentário": "    # pw.chromium.launch() só no ajudante",
    "arquivo do app com chrome no nome": 'import { spawnSync } from "node:child_process"; import "../client/js/render/feed-chrome.js";',
    "prosa sobre o Chromium": "import subprocess\nprint('sem Chromium')",
  };
  for (const [nome, texto] of Object.entries(aceita)) assert.deepEqual(falhasDeIsolamento("e2e/novo.py", texto), [], nome);
});

test("isolamento: a guarda segue o módulo de fora das três pastas, por import ou execução", () => {
  const abre = 'import { chromium } from "playwright-core";';
  const conteudo = { "tools/abre.mjs": abre, "tools/ponte.mjs": 'export * from "./abre.mjs";', "tools/abre_py.py": "from playwright.sync_api import sync_playwright", "tools/limpo.mjs": "export const x = 1;" };
  const chega = (arquivo, texto) => falhasDeFora([[arquivo, texto]], indexar(Object.keys(conteudo)), (f) => conteudo[f]);
  assert.equal(chega("scripts/a.mjs", 'import "../tools/abre.mjs";').length, 1, "import direto");
  assert.equal(chega("scripts/a.mjs", 'import "../tools/ponte.mjs";').length, 1, "import em dois passos");
  assert.equal(chega("tests/a.test.js", 'spawnSync("node", [path.join(ROOT, "tools", "abre.mjs")]);').length, 1, "execução pelo nome");
  assert.equal(chega("e2e/a.py", "from abre_py import x").length, 1, "import em Python");
  assert.deepEqual(chega("scripts/a.mjs", 'import "../tools/limpo.mjs";'), []);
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
