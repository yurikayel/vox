/**
 * @file Guarda de modal sem Esc (PM-111): todo arquivo de `client/js` que monta um modal (`aria-modal="true"` ou a
 * classe `modal-overlay`) tem de tratar o Esc de fato: passar `onEscape` ao `createFocusTrap` ou ao `engageModalHost`, ou
 * comparar a tecla com `"Escape"`. Abrir pelo `modalHost` não basta: o hospedeiro só fecha com o `onEscape` que o diálogo
 * entrega. A leitura é pela árvore sintática, então a palavra num comentário ou num texto de HTML não vale.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as espree from "espree";

const JS_ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "client", "js");

/** Os modais da entrada congelada ficam fora desta guarda, até a entrada voltar a ser mexida. */
const FORA = new Map([
  ["render/welcome-pact.js", "pacto de boas-vindas da entrada congelada: sem saída por Esc de propósito, a pessoa precisa responder"],
  ["render/oauth-modals.js", "modais de entrada por conta externa, na entrada congelada"],
]);

/**
 * Dívida conhecida: modais reais que ainda não tratam o Esc. A lista só diminui: quando o arquivo passar a tratar o
 * Esc, o teste manda tirá-lo daqui; arquivo novo não entra.
 */
const PENDENTES = new Map([
  ["app/feedback-flow.js", "\"Algo errado aqui?\": abre pelo modalHost sem passar onEscape ao engageModalHost, então o Esc não fecha; sai daqui no F88"],
]);

/** Modais cujo Esc é tratado por outro arquivo (o ouvinte do documento): modal -> arquivo que o trata. */
const ESC_EM_OUTRO = new Map([["explode-ui.js", "explode-events.js"]]);

/** Abridores cujo modal tem o HTML em outro arquivo (o do Pix está em oauth-modals.js, da entrada congelada). */
const ABRIDORES = new Set(["app/zap-modal.js"]);

/**
 * Lista recursivamente os módulos `.js` de um diretório.
 * @param {string} dir Diretório raiz da busca.
 * @returns {string[]}
 */
function listModules(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return listModules(full);
    return e.name.endsWith(".js") ? [full] : [];
  });
}

/**
 * Percorre a árvore e diz se algum nó satisfaz o predicado.
 * @param {unknown} node Nó da árvore.
 * @param {(n: any, parent: any) => boolean} pred Condição (recebe o nó e o pai).
 * @returns {boolean}
 */
function anyNode(node, pred, parent = null) {
  if (!node || typeof node !== "object") return false;
  if (Array.isArray(node)) return node.some((n) => anyNode(n, pred, parent));
  if (typeof node.type === "string" && pred(node, parent)) return true;
  return Object.values(node).some((v) => v && typeof v === "object" && anyNode(v, pred, typeof node.type === "string" ? node : parent));
}

/**
 * O código monta um modal? (`aria-modal="true"` ou `modal-overlay` em texto de HTML.)
 * @param {string} source Código-fonte.
 * @returns {boolean}
 */
function montaModal(source) {
  return /aria-modal="true"|setAttribute\(\s*"aria-modal"|class(?:Name)?\s*[=:]\s*["'`][^"'`]*modal-overlay/.test(source);
}

/**
 * O valor de `onEscape` entrega um tratador de verdade: função, nome ou chamada; `null`, `undefined`, `false` e números não.
 * @param {any} valor Nó do valor da propriedade.
 * @returns {boolean}
 */
function entregaTratador(valor) {
  if (valor.type === "Literal") return false;
  return !(valor.type === "Identifier" && valor.name === "undefined");
}

/**
 * O código trata o Esc de fato, fora de comentário?
 * @param {string} source Código-fonte.
 * @returns {boolean}
 */
function tratouEsc(source) {
  const ast = espree.parse(source, { ecmaVersion: "latest", sourceType: "module" });
  return anyNode(ast, (n, pai) => {
    // "Escape" só vale comparado com a tecla (`===`/`==`) ou como `case`; um texto solto (`const R = "Escape"`) não trata nada
    if (n.type === "Literal" && n.value === "Escape") return (pai?.type === "BinaryExpression" && /^[=!]==?$/.test(pai.operator)) || pai?.type === "SwitchCase";
    if (n.type === "Property" && ((n.key.type === "Identifier" && n.key.name === "onEscape") || n.key.value === "onEscape")) return entregaTratador(n.value);
    return false;
  });
}

/**
 * Arquivos de modal que não tratam o Esc.
 * @param {Array<[string, string]>} arquivos Pares caminho relativo e código.
 * @returns {string[]}
 */
function semEsc(arquivos) {
  const fonte = new Map(arquivos);
  const trata = (rel, src) => tratouEsc(src) || (ESC_EM_OUTRO.has(rel) && fonte.has(ESC_EM_OUTRO.get(rel)) && tratouEsc(fonte.get(ESC_EM_OUTRO.get(rel))));
  return arquivos.filter(([rel, src]) => !FORA.has(rel) && !PENDENTES.has(rel) && (ABRIDORES.has(rel) || montaModal(src)) && !trata(rel, src)).map(([rel]) => rel);
}

test("todo modal do cliente trata o Esc de fato (PM-111)", () => {
  const arquivos = listModules(JS_ROOT).map((f) => [path.relative(JS_ROOT, f).split(path.sep).join("/"), fs.readFileSync(f, "utf8")]);
  assert.deepEqual(semEsc(arquivos), [], "modal sem Esc: passe onEscape ao createFocusTrap ou ao engageModalHost, ou trate \"Escape\" (só abrir pelo modalHost não fecha no Esc)");
});

test("a lista de fora só tem arquivos que existem, cada um com o motivo", () => {
  for (const [rel, motivo] of FORA) {
    assert.ok(fs.existsSync(path.join(JS_ROOT, rel)), `${rel} não existe mais: tire da lista`);
    assert.ok(montaModal(fs.readFileSync(path.join(JS_ROOT, rel), "utf8")), `${rel} já não monta modal: tire da lista`);
    assert.ok(motivo.length > 20);
    assert.ok(!tratouEsc(fs.readFileSync(path.join(JS_ROOT, rel), "utf8")), `${rel} já trata o Esc: tire-o da lista de fora`);
  }
});

test("a dívida conhecida só diminui: cada pendente existe, monta modal e ainda não trata o Esc", () => {
  for (const [rel, motivo] of PENDENTES) {
    const src = fs.readFileSync(path.join(JS_ROOT, rel), "utf8");
    assert.ok(montaModal(src), `${rel} já não monta modal: tire da lista`);
    assert.ok(!tratouEsc(src), `${rel} já trata o Esc: tire da lista de pendentes (${motivo})`);
  }
});

test("o Esc de um modal tratado por outro arquivo vale só enquanto esse arquivo o trata", () => {
  for (const [rel, outro] of ESC_EM_OUTRO) {
    const src = fs.readFileSync(path.join(JS_ROOT, rel), "utf8");
    const fonteOutro = fs.readFileSync(path.join(JS_ROOT, outro), "utf8");
    assert.ok(montaModal(src) && !tratouEsc(src), `${rel} trata o Esc sozinho: tire de ESC_EM_OUTRO`);
    assert.deepEqual(semEsc([[rel, src], [outro, fonteOutro]]), []);
    const semOuvinte = fonteOutro.replace(/"Escape"/g, '"Enter"');
    assert.notEqual(semOuvinte, fonteOutro, `${outro} tinha o Escape para tirar`);
    assert.deepEqual(semEsc([[rel, src], [outro, semOuvinte]]), [rel], "sem o ouvinte do outro arquivo o modal reprova");
    assert.deepEqual(semEsc([[rel, src]]), [rel], "sem o outro arquivo na varredura o modal reprova");
  }
});

test("a guarda reprova o que deve: Esc tirado, modal novo sem Esc e Escape só em comentário", () => {
  const modal = '<div class="modal-overlay" aria-modal="true"></div>';
  const bom = `const t = createFocusTrap(el, { doc, onEscape: close });\nconst h = \`${modal}\`;`;
  assert.deepEqual(semEsc([["app/ok.js", bom]]), []);
  assert.deepEqual(semEsc([["app/ok2.js", `if (e.key === "Escape") close();\nconst h = \`${modal}\`;`]]), []);
  assert.deepEqual(semEsc([["app/ok3.js", `const el = modalHost("x");\nengageModalHost(el, { onEscape: close });\nconst h = \`${modal}\`;`]]), []);
  assert.deepEqual(semEsc([["app/so-host.js", `const el = modalHost("x");\nengageModalHost(el);\nconst h = \`${modal}\`;`]]), ["app/so-host.js"], "modalHost e engageModalHost sem onEscape não fecham no Esc");
  assert.deepEqual(semEsc([["app/so-modal-host.js", `const el = modalHost("x");\nconst h = \`${modal}\`;`]]), ["app/so-modal-host.js"]);
  assert.deepEqual(semEsc([["app/sem-esc.js", `const t = createFocusTrap(el, { doc });\nconst h = \`${modal}\`;`]]), ["app/sem-esc.js"]);
  assert.deepEqual(semEsc([["app/comentario.js", `// Esc: "Escape" fecha, onEscape também\n/* "Escape" */\nconst h = \`${modal}\`;`]]), ["app/comentario.js"]);
  for (const [nome, corpo] of [["null", "{ onEscape: null }"], ["undefined", "{ onEscape: undefined }"], ["false", "{ onEscape: false }"], ["número", "{ onEscape: 1 }"]]) {
    assert.deepEqual(semEsc([[`app/onescape-${nome}.js`, `engageModalHost(el, ${corpo});\nconst h = \`${modal}\`;`]]), [`app/onescape-${nome}.js`], `onEscape ${nome} não trata o Esc`);
  }
  assert.deepEqual(semEsc([["app/rotulo.js", `const LABEL = "Escape";\nconst h = \`${modal}\`;`]]), ["app/rotulo.js"], "a palavra Escape solta não trata o Esc");
  assert.deepEqual(semEsc([["app/switch.js", `switch (e.key) { case "Escape": close(); }\nconst h = \`${modal}\`;`]]), [], "case \"Escape\" trata");
  assert.deepEqual(semEsc([["app/so-html.js", `const h = '<p>Escape</p>';\nconst x = \`${modal}\`;`]]), ["app/so-html.js"]);
  assert.deepEqual(semEsc([["render/welcome-pact.js", `const h = \`${modal}\`;`]]), [], "a entrada congelada fica fora");
  assert.deepEqual(semEsc([["app/sem-modal.js", "const x = 1;"]]), [], "arquivo sem modal não entra");
});

test("vote-confirm.js sem o Esc reprova", () => {
  const src = fs.readFileSync(path.join(JS_ROOT, "app/vote-confirm.js"), "utf8");
  assert.deepEqual(semEsc([["app/vote-confirm.js", src]]), []);
  const sem = src.replace(/"Escape"/g, '"Enter"').replace(/onEscape/g, "onClose").replace(/\b(modalHost|openModalHost|engageModalHost)\b/g, "outro");
  assert.notEqual(sem, src, "o arquivo tinha o Esc para tirar");
  assert.deepEqual(semEsc([["app/vote-confirm.js", sem]]), ["app/vote-confirm.js"]);
});
