/**
 * @file O subVersus é sempre escuro e o skip-link funciona nas duas áreas.
 * Tema: com o tema claro ligado (pelo atributo, pelo modo automático ou pelo atributo contra o sistema escuro), as
 * variáveis computadas na moldura `.dungeon-sanctum` são as do tema escuro, token a token, e o texto da mesa passa de
 * 4,5:1. Medido na cascata real (`helpers/css-cascata.js`): as folhas na ordem do `index.html`, a `dungeon-layout.css`
 * e as `sv-*.css` que a mesa injeta, com os `var()` resolvidos no nível em que foram declarados (o que a raiz declara
 * chega à mesa já resolvido com os valores da raiz). O atributo da moldura vem do HTML que `renderDungeonChrome` monta.
 * Nós fora da moldura: o modal de denúncia da mesa é anexado ao `<body>`, fora de `.dungeon-sanctum`; o host dele
 * também leva o escopo escuro (atributo lido do nó que `openMesaReport` cria), e o texto e os botões passam de 4,5:1.
 * Skip-link: o `index.html` aponta para `#app-main`, que só existe na Praça; ao montar cada área, o link passa a
 * apontar para o conteúdo principal dela, e o clique leva o foco até ele sem trocar o hash (o roteador leria a âncora
 * como rota).
 */
import "./setup.js";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildChain, cascade, computedTokens, sheetsInIndexOrder, substituteVars } from "./helpers/css-cascata.js";
import { assertRatio, hexOf, SV_SHEETS } from "./helpers/css-tema.js";
import { renderDungeonChrome } from "../client/js/dungeon/dungeon-chrome.js";
import { openMesaReport } from "../client/js/dungeon/mesa-report.js";
import { showDungeonScreen } from "../client/js/app/screens-labs.js";
import { renderShell } from "../client/js/render/shell.js";

const INDEX_SHEETS = sheetsInIndexOrder(undefined, []);
/** Ordem de carga com a mesa aberta: o `index.html`, depois `dungeon-layout.css` e as `sv-*.css` que a mesa linka. */
const FILES = [...INDEX_SHEETS, "dungeon-layout.css", ...SV_SHEETS.filter((f) => !INDEX_SHEETS.includes(f))];
const LIGHT = [
  [{ scheme: "light", mode: "light" }, "tema claro pelo atributo"],
  [{ scheme: "light" }, "tema claro pelo modo automático"],
  [{ scheme: "dark", mode: "light" }, "tema claro pelo atributo com o sistema escuro"],
];

/** Pedaço do caminho da moldura como o app o monta: classes e `data-realm` lidos do HTML de `renderDungeonChrome`. */
function sanctumPiece() {
  const tag = renderDungeonChrome({ activeTab: "acampamento", bodyHtml: "" }).match(/<div class="dungeon-sanctum[^>]*>/)[0];
  const classes = tag.match(/class="([^"]*)"/)[1].trim().split(/\s+/).map((c) => `.${c}`).join("");
  const realm = tag.match(/data-realm="([^"]*)"/)?.[1];
  return `div${classes}${realm ? `[data-realm="${realm}"]` : ""}`;
}

const htmlOf = ({ mode }) => (mode ? `html[data-color-mode="${mode}"]` : "html");
const sanctumPath = (env) => `${htmlOf(env)} > body > div#app-root > div#dungeon-host > ${sanctumPiece()}`;

/** Cor `#rrggbb` que vence para `props` no elemento (ou no ancestral mais próximo, para `color`), com os tokens dele. */
function colorAt(path, props, env) {
  const pieces = path.split(" > ");
  for (let n = pieces.length; n > 0; n -= 1) {
    const sub = pieces.slice(0, n).join(" > ");
    const win = cascade(buildChain(sub), props, FILES, env);
    if (win) return hexOf(new Map(), substituteVars(win.value, (k) => computedTokens(sub, env, FILES).get(k)) ?? "");
    if (!props.includes("color")) return null;
  }
  return null;
}

/** Pares texto/fundo da mesa: caminho do texto (relativo à moldura) e do fundo. */
const PARES = [
  ["texto da mesa", "", ""],
  ["texto secundário do painel", " > main.dungeon-main > section.dungeon-panel > p.dungeon-muted", " > main.dungeon-main > section.dungeon-panel"],
  ["carga acima do limite", " > main.dungeon-main > section.dungeon-panel > p.dungeon-load.is-over", " > main.dungeon-main > section.dungeon-panel"],
  ["botão principal", " > main.dungeon-main > section.dungeon-panel > button.dungeon-btn.dungeon-btn-primary", " > main.dungeon-main > section.dungeon-panel > button.dungeon-btn.dungeon-btn-primary"],
  ["link de saída na faixa", " > div.dungeon-segregation-strip > a.dungeon-exit-link", " > div.dungeon-segregation-strip"],
];

describe("subVersus sempre escuro com o tema claro ligado", () => {
  const dark = computedTokens(htmlOf({ mode: "dark" }), { scheme: "dark" }, FILES);
  for (const [env, nome] of LIGHT) {
    it(`as variáveis na moldura são as do tema escuro (${nome})`, () => {
      const inRealm = computedTokens(sanctumPath(env), env, FILES);
      const diff = [...dark].filter(([k, v]) => inRealm.get(k) !== v).map(([k, v]) => `${k}: ${inRealm.get(k)} (escuro: ${v})`);
      assert.deepEqual(diff, []);
    });
    it(`o texto da mesa passa de 4,5:1 (${nome})`, () => {
      for (const [label, fg, bg] of PARES) {
        const base = sanctumPath(env);
        assertRatio(`${nome}: ${label}`, colorAt(`${base}${fg}`, ["color"], env), colorAt(`${base}${bg}`, ["background", "background-color"], env), 4.5);
      }
    });
  }
});

/** Abre a denúncia da mesa num documento falso e devolve o pedaço do caminho do host, com id e `data-realm` do nó criado. */
function mesaReportHostPiece() {
  const nodes = [];
  const el = () => ({ attrs: {}, innerHTML: "", setAttribute(n, v) { this.attrs[n] = String(v); }, getAttribute(n) { return this.attrs[n] ?? null; }, querySelector: () => null });
  const doc = {
    body: { appendChild: (n) => (nodes.push(n), n) },
    createElement: () => el(),
    getElementById: () => null,
  };
  openMesaReport({ tableId: "t1" }, { doc, returnFocus: null });
  const host = nodes[0];
  const realm = host.getAttribute("data-realm");
  return `div#${host.id}${realm ? `[data-realm="${realm}"]` : ""}`;
}

const reportPath = (env) => `${htmlOf(env)} > body > ${mesaReportHostPiece()}`;
const FORM = " > div.modal-overlay.modal-sheet > form.modal-dialog.modal-card.report-modal";
const ACTIONS = `${FORM} > div.sv-safety-actions.sv-report-actions`;
/** Pares texto/fundo do modal de denúncia (caminhos relativos ao host). */
const PARES_DENUNCIA = [
  ["título da denúncia", `${FORM} > h2`, FORM],
  ["rótulo dos detalhes", `${FORM} > label.desc`, FORM],
  ["motivo", `${FORM} > fieldset > label.report-reason.sv-report-reason > span`, FORM],
  ["botão Guardar denúncia", `${ACTIONS} > button.dungeon-btn.dungeon-btn-primary.sv-safety-btn`, `${ACTIONS} > button.dungeon-btn.dungeon-btn-primary.sv-safety-btn`],
  ["botão Cancelar", `${ACTIONS} > button.dungeon-btn.dungeon-btn-ghost.sv-safety-btn`, FORM],
];

describe("denúncia da mesa (fora da moldura) também é escura", () => {
  const dark = computedTokens(htmlOf({ mode: "dark" }), { scheme: "dark" }, FILES);
  it("o host do modal leva o escopo do subVersus", () => {
    assert.match(mesaReportHostPiece(), /\[data-realm="subversus"\]$/);
  });
  for (const [env, nome] of LIGHT) {
    it(`as variáveis no host do modal são as do tema escuro (${nome})`, () => {
      const inHost = computedTokens(reportPath(env), env, FILES);
      const diff = [...dark].filter(([k, v]) => inHost.get(k) !== v).map(([k, v]) => `${k}: ${inHost.get(k)} (escuro: ${v})`);
      assert.deepEqual(diff, []);
    });
    it(`texto e botões do modal passam de 4,5:1 e usam o fundo escuro (${nome})`, () => {
      const base = reportPath(env);
      const darkBase = `${htmlOf({ mode: "dark" })} > body > ${mesaReportHostPiece()}`;
      assert.equal(colorAt(`${base}${FORM}`, ["background", "background-color"], env), colorAt(`${darkBase}${FORM}`, ["background", "background-color"], { scheme: "dark", mode: "dark" }));
      for (const [label, fg, bg] of PARES_DENUNCIA) {
        assertRatio(`${nome}: ${label}`, colorAt(`${base}${fg}`, ["color"], env), colorAt(`${base}${bg}`, ["background", "background-color"], env), 4.5);
      }
    });
  }
});

/** Documento falso com o skip-link do `index.html` e um `#app-root` que expõe o `<main>` quando o HTML o traz. */
function fakeDocument() {
  const listeners = [];
  const appRoot = { innerHTML: "" };
  const mains = new Map();
  const mainFor = (id) => {
    if (!["app-main", "dungeon-main"].includes(id) || !appRoot.innerHTML.includes(`id="${id}"`)) return null;
    if (!mains.has(id)) mains.set(id, { id, attrs: {}, focused: false, insertAdjacentHTML() {}, hasAttribute(n) { return n in this.attrs; }, setAttribute(n, v) { this.attrs[n] = String(v); }, focus() { this.focused = true; } });
    return mains.get(id);
  };
  const link = { attrs: { href: "#app-main" }, getAttribute(n) { return this.attrs[n]; }, setAttribute(n, v) { this.attrs[n] = String(v); }, closest: (s) => (s === ".skip-link" ? link : null) };
  const host = { dataset: {}, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] };
  appRoot.querySelector = (sel) => (sel === "#dungeon-host" ? host : null);
  const doc = {
    documentElement: { setAttribute() {} },
    getElementById: (id) => (id === "app-root" ? appRoot : mainFor(id)),
    querySelector: (sel) => (sel === ".skip-link" ? link : null),
    querySelectorAll: () => [],
    addEventListener: (type, fn) => listeners.push([type, fn]),
  };
  link.ownerDocument = doc;
  return { doc, link, click: () => clickOn(link, listeners) };
}

function clickOn(link, listeners) {
  const ev = { target: link, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
  for (const [type, fn] of listeners) if (type === "click") fn(ev);
  return ev;
}

/** Monta a área com `mount` num documento falso e confere o alvo do skip-link e o clique. */
async function assertSkipLinkWorks(mount, mainId) {
  const prev = globalThis.document;
  const fake = fakeDocument();
  globalThis.document = fake.doc;
  try {
    await mount();
    const target = fake.doc.getElementById(fake.link.getAttribute("href").replace(/^#/, ""));
    assert.ok(target, `o skip-link aponta para ${fake.link.getAttribute("href")}, que não existe nesta área`);
    assert.equal(target.id, mainId);
    const ev = fake.click();
    assert.equal(ev.defaultPrevented, true, "o clique não pode trocar o hash (o roteador leria a âncora como rota)");
    assert.equal(target.focused, true, "o foco vai ao conteúdo principal");
    assert.equal(target.attrs.tabindex, "-1");
  } finally {
    globalThis.document = prev;
  }
}

describe("skip-link nas duas áreas", () => {
  it("no subVersus aponta para #dungeon-main e leva o foco até ele", async () => {
    await assertSkipLinkWorks(() => showDungeonScreen({ screen: "acampamento" }), "dungeon-main");
  });
  it("na Praça aponta para #app-main e leva o foco até ele", async () => {
    await assertSkipLinkWorks(() => renderShell({ activeTab: "home" }), "app-main");
  });
});
