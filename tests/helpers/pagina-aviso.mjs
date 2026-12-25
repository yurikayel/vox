/**
 * @file Página mínima que roda `boot-sw.js` e `update-notice.js` num contexto `vm`, para os testes do aviso de versão nova.
 */
import fs from "node:fs";
import vm from "node:vm";
import { settle } from "./cov-t5-dom.mjs";

const ler = (rel) => fs.readFileSync(new URL(`../../client/${rel}`, import.meta.url), "utf8");
/** O `import()` do script clássico não resolve dentro do `vm`: o teste o troca por `carrega`. */
const fonte = ler("js/boot-sw.js").replace('import("./update-notice.js")', "carrega()");
const aviso = `(() => { ${ler("js/update-notice.js").replace(/^export /gm, "")}; return { createUpdateNotice }; })()`;
export const FALHA_DE_CARGA = new TypeError("Failed to fetch dynamically imported module: http://x/js/app/screens-labs.js");
export const FALHA_DE_MISTURA = new SyntaxError("The requested module './a.js' does not provide an export named 'b'");

/** Alvo de eventos mínimo: guarda ouvintes e os dispara. */
function alvo(props = {}) {
  const ouvintes = {};
  return {
    ...props,
    addEventListener: (tipo, fn) => (ouvintes[tipo] ||= []).push(fn),
    dispara: (tipo, ev = {}) => (ouvintes[tipo] || []).forEach((fn) => fn(ev)),
  };
}

/** Elemento mínimo, com filhos de verdade para achar o aviso, o texto e os botões. */
export function elemento(tag) {
  const el = alvo({ tag, filhos: [], attrs: {}, textContent: "", focos: 0 });
  return Object.assign(el, {
    append: (...f) => el.filhos.push(...f),
    replaceChildren: (...f) => { el.filhos = f; },
    setAttribute: (k, v) => { el.attrs[k] = v; },
    remove: () => { el.pai.filhos = el.pai.filhos.filter((f) => f !== el); },
    focus: () => { el.focos += 1; },
    matches: () => false,
    after: (f) => { el.vizinho = f; f.isConnected = true; f.pai = el.pai || el; },
  });
}

/**
 * Página com o `boot-sw.js` rodando; `controlada` diz se já havia um service worker no comando, `barra` é a barra do topo e
 * `aPerder` é o que está à mostra além dos campos de texto, com o seletor que o acha (`sinal`).
 */
export function pagina({ controlada = true, campos = [], aPerder = null, sinal = "", barra = null, guardado = {}, falhaAviso = () => false } = {}) {
  const registro = alvo({ installing: null });
  const sw = alvo({ controller: controlada ? {} : null, register: async () => registro });
  const corpo = elemento("body");
  const raiz = Object.assign(elemento("div"), {
    before: (f) => { f.pai = corpo; f.isConnected = true; if (!corpo.filhos.includes(f)) corpo.filhos.push(f); },
  });
  corpo.style = { setProperty() {}, removeProperty() {} };
  const documento = alvo({
    body: corpo,
    head: { append: (link) => { estado.folha = link.href; link.dispara("load"); } },
    createElement: elemento,
    getElementById: (id) => (id === "app-root" ? raiz : null),
    querySelectorAll: () => campos,
    querySelector: (sel) => {
      if (sel === ".agora-topbar") return pag.barra;
      return aPerder && sel.split(", ").includes(sinal) ? aPerder : null;
    },
  });
  const pag = { barra };
  const estado = { recargas: 0, cargas: 0, perguntas: [], resposta: false, redesenha: () => {} };
  class MutationObserver {
    constructor(fn) { estado.redesenha = fn; }
    observe() {}
    disconnect() { estado.redesenha = () => {}; }
  }
  const janela = alvo({ confirm: (t) => { estado.perguntas.push(t); return estado.resposta; }, location: { hash: "#/", reload: () => { estado.recargas += 1; } } });
  const contexto = vm.createContext({ console, navigator: { serviceWorker: sw }, window: janela, document: documento, MutationObserver, localStorage: { getItem: (k) => guardado[k] ?? null }, setTimeout: (fn) => fn() });
  contexto.carrega = async () => {
    estado.cargas += 1;
    if (falhaAviso()) throw FALHA_DE_CARGA;
    return vm.runInContext(aviso, contexto);
  };
  vm.runInContext(fonte, contexto);
  const caixa = () => corpo.filhos[0];
  const texto = () => caixa()?.filhos.find((f) => f.tag === "p").textContent;
  const botao = (nome) => caixa()?.filhos.flatMap((f) => [f, ...f.filhos]).find((f) => f.tag === "button" && (f.textContent === nome || f.attrs["aria-label"] === nome));
  return { pag, estado, janela, documento, aviso: caixa, texto, botao, registro, troca: () => { sw.dispara("controllerchange"); return settle(); }, toca: (nome) => botao(nome).dispara("click") };
}

/** Campo de texto como o navegador o mostra. */
export const campo = (props) => Object.assign(elemento("textarea"), { tagName: "TEXTAREA", id: "corpo", type: "textarea", value: "", defaultValue: "", ...props });
