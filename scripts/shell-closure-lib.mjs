/**
 * @file Fechamento offline do shell (F95): o que o Service Worker precisa ter no precache para o app abrir sem rede.
 * Lê o `client/index.html` (scripts e folhas de estilo) e segue os imports ESTÁTICOS a partir deles, mais o fechamento
 * estático das telas essenciais carregadas por `import()` (`OFFLINE_LAZY_ROOTS`). Qualquer módulo estático fora do
 * `SHELL_ASSETS` aborta a avaliação de `app.js` inteira offline e deixa o `#app-root` vazio. Serve ao teste
 * `tests/shell-offline-closure.test.js` e ao gerador `scripts/sync-shell-assets.mjs`.
 * @module scripts/shell-closure-lib
 */

import fs from "node:fs";
import path from "node:path";
import { isReleaseBranch } from "./check-sw-release.mjs";
import { staticModules } from "./shell-graph.mjs";

/**
 * Telas carregadas por `import()` que abrem offline já na 1ª vez, cada uma com o fechamento estático dela: backup
 * (assistente guiado), guardiões, voltar (devolução pelos guardiões), frase (destino de "Criar minha saída") e status
 * (diagnóstico de quando a rede cai). Seguem sob demanda (`import()`, fora do boot); só ficam guardadas no precache. Voxpédia e ajuda/teste ficam FORA (regra PM-01, `tests/depurple-paper.test.js`) e mostram o
 * aviso com "Tentar de novo" sem rede. Os caminhos são dos módulos `*-view` que as fachadas importam.
 */
export const OFFLINE_LAZY_ROOTS = Object.freeze([
  "./js/app/screens-guided-view.js",
  "./js/app/screens-guardians-view.js",
  "./js/app/screens-guardian-return-view.js",
  "./js/app/screens-phrase-view.js",
  "./js/app/screens-status-view.js",
  "./js/app/screens-guardian-link.js",
  "./js/app/home-vitrine.js", // a vitrine de entrada da Praça abre sem rede (cartão de boas-vindas)
  "./js/app/deliberation-export.js", // exportar a deliberação (botão da Votação) abre sem rede
  "./js/app/screens-compose.js", // publicar, criar comunidade, proposta e oferta abrem sem rede (saíram do boot)
  "./js/app/screens-network-view.js", // a tela Rede abre sem rede (o desenho dela saiu do boot)
  "./js/app/screens-profile.js", // perfil, arroba, carteira e Pix abrem sem rede (saíram do boot)
  "./js/app/screens-vote.js", // ver a pauta e votar sem rede (saiu do boot)
  "./js/app/screens-community.js", // a página da comunidade abre sem rede (saiu do boot)
  "./js/app/home-agora.js", // o painel "Agora" da primeira tela da Praça abre sem rede
  "./js/app/assembly-ui.js", // o painel da assembleia abre sem rede (saiu do boot)
  "./js/vote-locked-rules.js", // sem ele, um aparelho sem rede recusa toda proposta e convocação que chega (`post-supersede.js`)
]);

/**
 * Mesa subVersus (`#/dungeon`): a rota carrega `screens-labs.js` por `import()` e a mesa linka folhas de estilo em
 * tempo de execução; sem eles no precache a mesa não reabre sem rede. Além da fachada da rota entram os módulos locais
 * que a mesa carrega sob demanda no uso comum (dado 3D, ações do HUD, medida da imagem do mapa) e o backup da mesa
 * (`vtt-portable.js`, que leva a ponte Markdown/Canvas): saem do grafo da rota, mas exportar e restaurar seguem sem rede. Ficam FORA, por decisão
 * já travada em testes (dieta PM-01): o diorama 3D, o assistente de ficha e o `.voxchar` (importar/exportar/link);
 * e, por exigirem rede, o transporte WebRTC e a sinalização. Esses seguem sob demanda e só funcionam com rede na 1ª vez.
 */
export const OFFLINE_MESA_ROOTS = Object.freeze([
  "./js/app/screens-labs.js",
  "./js/dungeon/dice-3d.js",
  "./js/dungeon/dungeon-hud-actions.js",
  "./js/dungeon/dungeon-safety-actions.js",
  "./js/dungeon/map-image-size.js",
  "./js/dungeon/vtt-portable.js",
]);

/**
 * Caminho `./…` de um arquivo dentro de `client/`.
 * @param {string} root Pasta `client/` (absoluta).
 * @param {string} abs Caminho absoluto.
 * @returns {string}
 */
export function toRel(root, abs) {
  return "./" + path.relative(root, abs).split(path.sep).join("/");
}

/**
 * Lê uma lista (`SHELL_ASSETS` ou `UNPLUGGED_MODULES`) do texto do `sw.js`.
 * @param {string} swSource Texto de `client/sw.js`.
 * @param {string} name Nome da constante.
 * @returns {string[]} Entradas na ordem em que aparecem, sem aspas.
 */
export function readSwList(swSource, name) {
  const m = swSource.match(new RegExp(`const ${name} = \\[([\\s\\S]*?)\\];`));
  if (!m) throw new Error(`${name} precisa existir no sw.js`);
  return [...m[1].matchAll(/^\s*["']([^"']+)["']\s*,?\s*$/gm)].map((x) => x[1]);
}

/**
 * Arquivos que o `index.html` pede direto: scripts, folhas de estilo, manifesto e ícones locais.
 * @param {string} root Pasta `client/`.
 * @returns {string[]} Caminhos `./…`.
 */
export function indexHtmlAssets(root) {
  const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
  const refs = [...html.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)].map((m) => m[1]);
  for (const tag of html.matchAll(/<link\b[^>]*>/g)) {
    const rel = /\srel="([^"]+)"/.exec(tag[0])?.[1] ?? "";
    const href = /\shref="([^"]+)"/.exec(tag[0])?.[1];
    if (href && /(^|\s)(stylesheet|manifest|icon|apple-touch-icon)(\s|$)/.test(rel)) refs.push(href);
  }
  return [...new Set(refs.filter((r) => !/^(https?:)?\/\//.test(r)).map((r) => toRel(root, path.resolve(root, r))))];
}

/**
 * Folhas de estilo que os módulos injetam em tempo de execução (`"css/….css"` literal no código, como em
 * `dungeon-layout-style.js`): a varredura evita uma lista paralela que se esqueça de uma folha nova.
 * @param {string} root Pasta `client/`.
 * @param {string[]} modules Módulos `./js/…` a varrer.
 * @returns {string[]} Caminhos `./css/…` que existem em disco.
 */
export function runtimeStyles(root, modules) {
  const found = new Set();
  for (const mod of modules) {
    const code = fs.readFileSync(path.join(root, mod), "utf8");
    for (const m of code.matchAll(/["'](css\/[\w.-]+\.css)["']/g)) found.add(`./${m[1]}`);
  }
  return [...found].filter((css) => fs.existsSync(path.join(root, css)));
}

/**
 * Tudo o que o boot offline exige: o que o `index.html` pede (inclusive o `app.js`), o fechamento estático dos scripts dele,
 * das telas essenciais e da mesa (módulos e folhas de estilo injetadas).
 * @param {string} root Pasta `client/`.
 * @param {{ lazyRoots?: readonly string[], mesaRoots?: readonly string[] }} [opts] Telas essenciais (padrão: `OFFLINE_LAZY_ROOTS`) e raízes da mesa (padrão: `OFFLINE_MESA_ROOTS`).
 * @returns {{ required: string[], html: string[], modules: string[], styles: string[] }} `required` em ordem alfabética.
 */
export function requiredAssets(root, { lazyRoots = OFFLINE_LAZY_ROOTS, mesaRoots = OFFLINE_MESA_ROOTS } = {}) {
  const html = indexHtmlAssets(root);
  const moduleRoots = [...new Set([...html.filter((a) => a.endsWith(".js")), ...lazyRoots, ...mesaRoots])].map((a) => a.slice(2));
  const modules = [...staticModules(root, moduleRoots)].map((rel) => `./${rel}`).sort();
  const styles = runtimeStyles(root, modules);
  const required = [...new Set(["./", "./index.html", ...html, ...modules, ...styles])].sort();
  return { required, html, modules, styles };
}

/**
 * Diz se o ambiente pede o fechamento como erro: branch de corte, PR para `main` ou a variável de controle.
 * @param {{ env?: Record<string, string|undefined>, branch?: string }} [ctx] Ambiente e nome da branch.
 * @returns {boolean}
 */
export function isStrictClosure({ env = process.env, branch = "" } = {}) {
  if (env.VOX_STRICT_OFFLINE_CLOSURE === "1") return true;
  if (env.GITHUB_BASE_REF === "main" || env.GITHUB_REF_NAME === "main") return true;
  return isReleaseBranch(env.GITHUB_HEAD_REF || env.HEAD_REF || env.GITHUB_REF_NAME || branch);
}
