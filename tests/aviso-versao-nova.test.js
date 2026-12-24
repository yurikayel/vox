/**
 * @file Aviso de versão nova: `boot-sw.js` percebe a troca do service worker que controla a página (sem confundir com a
 * primeira instalação), mostra "Há uma versão nova da Vox." e só recarrega quando a pessoa pede. O script roda num
 * contexto `vm` com DOM mínimo; os módulos que consultam `globalThis.voxUpdate` rodam com um objeto de mentira.
 */
import "./setup.js";
import test, { afterEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { readCss } from "./helpers/css-contrato.js";
import { makeEl, installDom, settle, unrefLongTimers } from "./helpers/cov-t5-dom.mjs";
import { lazyModule, setFailureShell, explodeDispatch, attachExplodeLazyTrigger } from "../client/js/app/lazy-module.js";
import { getDmDraft, setDmDraft } from "../client/js/app/screens-dm-draft.js";
import { runWizardOp } from "../client/js/dungeon/sheet-wizard-actions.js";
import { chooseVttTransport, renderVttConnection } from "../client/js/dungeon/vtt-rede-escolha.js";

unrefLongTimers();
afterEach(() => { delete globalThis.voxUpdate; });

const fonte = fs.readFileSync(new URL("../client/js/boot-sw.js", import.meta.url), "utf8");
const FALHA_DE_CARGA = new TypeError("Failed to fetch dynamically imported module: http://x/js/app/screens-labs.js");
const FALHA_DE_MISTURA = new SyntaxError("The requested module './a.js' does not provide an export named 'b'");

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
function elemento(tag) {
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
function pagina({ controlada = true, campos = [], aPerder = null, sinal = "", barra = null } = {}) {
  const sw = alvo({ controller: controlada ? {} : null, register: async () => ({}) });
  const corpo = elemento("body");
  const raiz = Object.assign(elemento("div"), {
    before: (f) => { f.pai = corpo; f.isConnected = true; if (!corpo.filhos.includes(f)) corpo.filhos.push(f); },
  });
  corpo.style = { setProperty() {}, removeProperty() {} };
  const documento = alvo({
    body: corpo,
    createElement: elemento,
    getElementById: (id) => (id === "app-root" ? raiz : null),
    querySelectorAll: () => campos,
    querySelector: (sel) => {
      if (sel === ".agora-topbar") return pag.barra;
      return aPerder && sel.split(", ").includes(sinal) ? aPerder : null;
    },
  });
  const pag = { barra };
  const estado = { recargas: 0, redesenha: () => {} };
  class MutationObserver {
    constructor(fn) { estado.redesenha = fn; }
    observe() {}
    disconnect() { estado.redesenha = () => {}; }
  }
  const janela = alvo({ location: { hash: "#/", reload: () => { estado.recargas += 1; } } });
  vm.runInNewContext(fonte, { console, navigator: { serviceWorker: sw }, window: janela, document: documento, MutationObserver, setTimeout: (fn) => fn() });
  const aviso = () => corpo.filhos[0];
  const texto = () => aviso()?.filhos.find((f) => f.tag === "p").textContent;
  const botao = (nome) => aviso()?.filhos.flatMap((f) => [f, ...f.filhos]).find((f) => f.tag === "button" && (f.textContent === nome || f.attrs["aria-label"] === nome));
  return { pag, estado, janela, documento, aviso, texto, botao, troca: () => sw.dispara("controllerchange"), toca: (nome) => botao(nome).dispara("click") };
}

/** Campo de texto como o navegador o mostra. */
const campo = (props) => Object.assign(elemento("textarea"), { tagName: "TEXTAREA", id: "corpo", type: "textarea", value: "", defaultValue: "", ...props });

test("a troca de versão mostra o aviso e não recarrega sozinha; 'Atualizar' recarrega", () => {
  const p = pagina();
  assert.equal(p.aviso(), undefined, "sem troca não há aviso");
  p.troca();
  assert.equal(p.texto(), "Há uma versão nova da Vox.");
  assert.equal(p.estado.recargas, 0);
  p.toca("Atualizar");
  assert.equal(p.estado.recargas, 1);
});

test("a primeira instalação não é versão nova; a troca seguinte é", () => {
  const p = pagina({ controlada: false });
  p.troca();
  assert.equal(p.aviso(), undefined);
  assert.equal(p.janela.voxUpdate.ready, false);
  p.troca();
  assert.equal(p.texto(), "Há uma versão nova da Vox.");
});

test("fechar tira o aviso sem recarregar, e duas trocas não o duplicam", () => {
  const p = pagina();
  p.troca();
  p.troca();
  assert.equal(p.documento.body.filhos.length, 1);
  p.toca("Fechar aviso");
  assert.equal(p.aviso(), undefined);
  assert.equal(p.estado.recargas, 0);
});

test("com texto em edição, 'Atualizar' avisa antes e só recarrega na confirmação", () => {
  const p = pagina({ campos: [campo({ value: "meu post" })] });
  p.troca();
  p.toca("Atualizar");
  assert.equal(p.estado.recargas, 0);
  assert.match(p.texto(), /você perde o que escreveu ou anexou nesta tela\. Isso ainda não foi enviado nem salvo/);
  p.toca("Atualizar mesmo assim");
  assert.equal(p.estado.recargas, 1);
});

test("'Continuar escrevendo' devolve o foco ao campo e mantém o aviso à mão", () => {
  const texto = campo({ value: "meu post" });
  const p = pagina({ campos: [texto] });
  p.troca();
  p.toca("Atualizar");
  p.toca("Continuar escrevendo");
  assert.equal(texto.focos, 1);
  assert.equal(p.estado.recargas, 0);
  assert.equal(p.texto(), "Há uma versão nova da Vox.");
});

test("campo vazio, busca, somente leitura e valor que a tela já trouxe não contam como texto em edição", () => {
  const p = pagina({ campos: [
    campo({ value: "  " }),
    campo({ tagName: "INPUT", type: "search", value: "ana" }),
    campo({ value: "https://link", readOnly: true }),
    campo({ value: "Ana", defaultValue: "Ana" }),
  ] });
  p.troca();
  p.toca("Atualizar");
  assert.equal(p.estado.recargas, 1);
});

test("texto digitado que a tela redesenhou conta", () => {
  const redesenhado = campo({ value: "Lia", defaultValue: "Lia" });
  const p = pagina({ campos: [redesenhado] });
  p.janela.dispara("input", { target: { ...redesenhado } });
  p.troca();
  p.toca("Atualizar");
  assert.equal(p.estado.recargas, 0);
});

test("assistente de ficha aberto (também em 'Descartar o rascunho?') e foto anexada contam como algo a perder", () => {
  for (const sinal of ["[data-dungeon-wizard]", "#inline-topic-preview-wrap:not([hidden])", "#dm-media-draft-bar:not([hidden])", "#comm-photo-preview img"]) {
    const [alvoDoFoco, descartar] = [elemento("button"), elemento("button")];
    const assistente = sinal === "[data-dungeon-wizard]";
    const aPerder = Object.assign(elemento("section"), {
      matches: () => true,
      querySelector: (sel) => (sel.includes("button") ? descartar : assistente && sel === "[data-wizard-focus]" ? alvoDoFoco : null),
      closest: () => ({ querySelector: (sel) => (sel.startsWith("textarea") ? alvoDoFoco : null) }),
    });
    const p = pagina({ sinal, aPerder });
    p.troca();
    p.toca("Atualizar");
    assert.equal(p.estado.recargas, 0, sinal);
    p.toca("Continuar escrevendo");
    assert.deepEqual([alvoDoFoco.focos, descartar.focos], [1, 0], "o foco volta à escrita, nunca a um botão que descarta");
  }
});

test("trocar de página desfaz a pergunta, e 'Continuar escrevendo' não foca um campo que saiu da tela", () => {
  const campos = [campo({ value: "meu post" })];
  const antigo = campos[0];
  const p = pagina({ campos });
  p.troca();
  p.toca("Atualizar");
  p.janela.dispara("hashchange");
  assert.equal(p.texto(), "Há uma versão nova da Vox.");
  assert.ok(p.botao("Fechar aviso"), "o aviso simples volta com o fechar");
  p.toca("Atualizar");
  campos.length = 0;
  p.toca("Continuar escrevendo");
  assert.equal(antigo.focos, 0);
});

/** Liga os módulos do app ao `voxUpdate` de verdade da página de teste, com a rota dada. */
function ligaApp(p, hash) {
  globalThis.voxUpdate = p.janela.voxUpdate;
  installDom();
  globalThis.location.hash = hash;
}

test("ficha em criação que ficou na outra página: 'Atualizar' diz o que se perde e 'Continuar escrevendo' volta a ela", async () => {
  const p = pagina();
  ligaApp(p, "#/dungeon/ficha");
  const state = {};
  await runWizardOp("wizard-open", state, null, {});
  p.troca();
  await runWizardOp("wizard-mode", state, { dataset: { mode: "guided" } }, {});
  await runWizardOp("wizard-step", state, { dataset: { dir: "next" } }, { sheetName: "Lia", className: "", ancestry: "" });
  p.toca("Atualizar");
  assert.equal(p.estado.recargas, 0, "não recarrega sem perguntar");
  assert.equal(p.texto(), "Ao atualizar, você perde a ficha que estava criando. Isso ainda não foi enviado nem salvo.");
  p.toca("Continuar escrevendo");
  assert.equal(p.janela.location.hash, "#/dungeon/ficha");
  await runWizardOp("wizard-discard", state, null, {});
  p.toca("Atualizar");
  assert.equal(p.estado.recargas, 1, "descartada a ficha, não há o que perguntar");
});

test("assistente de ficha aberto e intocado, já em outra página, não pede confirmação", async () => {
  const p = pagina();
  ligaApp(p, "#/dungeon/ficha");
  await runWizardOp("wizard-open", {}, null, {});
  p.troca();
  p.toca("Atualizar");
  assert.equal(p.estado.recargas, 1);
});

test("foto anexada em outra conversa: a pergunta a nomeia, volta à conversa e some quando a foto é enviada ou tirada", () => {
  const p = pagina();
  ligaApp(p, "#/");
  setDmDraft("par a", { mediaDataUrl: "data:image/png;base64,QUE=" });
  p.troca();
  p.toca("Atualizar");
  assert.equal(p.estado.recargas, 0);
  assert.match(p.texto(), /você perde a foto que anexou numa conversa\./);
  p.toca("Continuar escrevendo");
  assert.equal(p.janela.location.hash, "#/dm/par%20a");
  setDmDraft("par b", { mediaDataUrl: "data:image/png;base64,QkI=" });
  p.toca("Atualizar");
  assert.match(p.texto(), /as fotos que anexou em 2 conversas/);
  p.toca("Continuar escrevendo");
  for (const par of ["par a", "par b"]) setDmDraft(par, { mediaDataUrl: "" });
  assert.equal(getDmDraft("par a").mediaDataUrl, "");
  p.toca("Atualizar");
  assert.equal(p.estado.recargas, 1);
});

test("a pergunta soma o que está na tela e o que ficou na outra página, sem contar duas vezes a conversa aberta", () => {
  const texto = campo({ value: "oi" });
  const p = pagina({ campos: [texto] });
  ligaApp(p, "#/");
  setDmDraft("a", { mediaDataUrl: "data:image/png;base64,QUE=" });
  p.troca();
  p.toca("Atualizar");
  assert.match(p.texto(), /perde o que escreveu ou anexou nesta tela e a foto que anexou numa conversa\./);
  p.toca("Continuar escrevendo");
  assert.deepEqual([texto.focos, p.janela.location.hash], [1, "#/"], "com algo na tela, fica nela");
  p.janela.location.hash = "#/dm/a";
  p.toca("Atualizar");
  assert.match(p.texto(), /perde o que escreveu ou anexou nesta tela\./);
  setDmDraft("a", { mediaDataUrl: "" });
});

test("o aviso mora logo abaixo da barra do topo e volta para lá quando a tela é redesenhada", () => {
  const p = pagina({ barra: elemento("header") });
  p.troca();
  const caixa = p.pag.barra.vizinho;
  assert.equal(caixa?.className, "update-notice");
  p.pag.barra = elemento("header");
  p.estado.redesenha();
  assert.equal(p.pag.barra.vizinho, caixa);
});

test("import() que falha sem ninguém tratar (abrir a Mesa) traz o aviso de volta, só depois da troca", () => {
  const p = pagina();
  p.janela.dispara("unhandledrejection", { reason: FALHA_DE_CARGA });
  assert.equal(p.aviso(), undefined, "sem versão nova, a falha é de rede");
  p.troca();
  for (const reason of [FALHA_DE_CARGA, FALHA_DE_MISTURA]) {
    p.toca("Fechar aviso");
    p.janela.dispara("unhandledrejection", { reason });
    assert.equal(p.texto(), "Há uma versão nova da Vox. Atualize para abrir esta parte.");
  }
  p.toca("Fechar aviso");
  p.janela.dispara("unhandledrejection", { reason: new Error("outro erro") });
  assert.equal(p.aviso(), undefined, "erro que não é de carga não vira aviso de versão");
});

/** `voxUpdate` de mentira para os módulos: já há versão nova. */
function versaoNova() {
  const chamadas = [];
  globalThis.voxUpdate = {
    ready: true, blocked: false,
    request: () => chamadas.push("request"),
    showBlocked: () => chamadas.push("showBlocked"),
    explain() { this.blocked = true; chamadas.push("explain"); return "Há uma versão nova da Vox."; },
  };
  return chamadas;
}

test("tela sob demanda que falha depois da troca oferece 'Atualizar' e não fala de internet", async () => {
  const atualizar = makeEl({ tagName: "BUTTON" });
  const main = makeEl({ tagName: "MAIN", id: "app-main", kids: { "[data-lazy-update]": atualizar } });
  installDom({ ids: { "app-main": main } });
  const chamadas = versaoNova();
  await lazyModule(async () => { throw FALHA_DE_CARGA; }).open(() => {});
  assert.match(main.innerHTML, /Há uma versão nova da Vox/);
  assert.match(main.innerHTML, />Atualizar</);
  assert.doesNotMatch(main.innerHTML, /internet|conexão/i);
  await atualizar.fire("click");
  assert.deepEqual(chamadas, ["request"]);
});

test("saindo da Mesa depois da troca, a tela que falha desenha a casca e põe nela o cartão de versão nova", async () => {
  const dom = installDom();
  dom.getElementById = () => null;
  const main = makeEl({ tagName: "MAIN", id: "app-main" });
  const chamadas = versaoNova();
  let saiu = false;
  try {
    setFailureShell(async () => main);
    await lazyModule(async () => { throw FALHA_DE_CARGA; }).open(() => {});
    assert.match(main.innerHTML, /Há uma versão nova da Vox\. Atualize para abrir esta tela/);
    assert.deepEqual(chamadas, [], "com miolo, o aviso da página não precisa entrar");
    main.innerHTML = "tela nova";
    setFailureShell(async () => { saiu = true; return main; });
    await lazyModule(async () => { throw FALHA_DE_CARGA; }).open(() => {}, () => saiu);
    assert.equal(main.innerHTML, "tela nova", "quem saiu enquanto a casca era desenhada não vê o cartão");
  } finally {
    setFailureShell(async () => null);
  }
});

test("na Mesa em tela larga, com o aviso de versão aberto, o toast desce para baixo dele sem esticar até a base", () => {
  const regra = readCss("style.css").match(/@media \(min-width: 48em\) \{[^@]*body:has\(\.update-notice\):has\(\.dungeon-sanctum\) \.vox-toast \{([^}]*)\}/)?.[1] ?? "";
  assert.match(regra, /top: calc\(7\.75rem \+ var\(--update-notice-h, 62px\) \+ 0\.5rem\);/);
  assert.match(regra, /bottom: auto;/);
});

test("em tela larga, o cartão de versão nova desce para baixo do aviso, que cobriria o botão dele", () => {
  assert.match(readCss("style.css"), /@media \(min-width: 48em\) \{[^@]*body:has\(\.update-notice\) #app-main:has\(\[data-lazy-update\]\) \{ padding-top: calc\(var\(--update-notice-h, 62px\) \+ 1\.5rem\); \}/);
});

test("com o aviso na tela, as abas presas da comunidade ficam logo abaixo dele", () => {
  const css = readCss("style.css");
  assert.match(css, /@media \(max-width: 47\.99em\) and \(min-height: 30\.01em\) \{\s*body:has\(\.update-notice\) \.community-vox-nav \{ top: calc\(var\(--agora-topbar-h\) \+ var\(--update-notice-h, 0px\)\); \}/);
  assert.match(css, /@media \(min-width: 48em\) \{[^@]*body:has\(\.update-notice\) \.community-vox-nav \{ top: calc\(4\.5rem \+ var\(--update-notice-h, 0px\)\); \}/);
});

test("sem o miolo da tela (saindo da Mesa), a falha depois da troca mostra o aviso em vez de estourar", async () => {
  const dom = installDom();
  dom.getElementById = () => null;
  const chamadas = versaoNova();
  await lazyModule(async () => { throw FALHA_DE_CARGA; }).open(() => {});
  assert.deepEqual(chamadas, ["showBlocked"]);
});

test("a folha de compartilhar que falha depois da troca mostra o aviso, não o texto de internet", async () => {
  const dom = installDom();
  const chamadas = versaoNova();
  const textos = [];
  const restore = explodeDispatch.useLoaderForTests(async () => { throw FALHA_DE_CARGA; });
  try {
    attachExplodeLazyTrigger(dom, (t) => textos.push(t));
    dom.docListeners.click[0]({ target: { closest: () => ({}) }, preventDefault() {}, stopImmediatePropagation() {} });
    await settle();
    assert.deepEqual([chamadas, textos], [["showBlocked"], []]);
  } finally {
    restore();
  }
});

test("a rede da Mesa que não carrega depois da troca fala da versão, não da internet", async () => {
  versaoNova();
  let conn = null;
  await chooseVttTransport({
    tableId: "t", peerId: "p", initiate: true, rede: true, keypair: {}, createBroadcast: () => ({}),
    storage: { getItem: (k) => (k === "vox.lab.mesa-rede.url" ? "wss://no.exemplo" : null) },
    loadRtc: async () => { throw FALHA_DE_CARGA; }, loadSignaling: async () => ({}),
    onConnection: (c) => { conn = c; },
  });
  assert.equal(conn.status, "error");
  const html = renderVttConnection({ vttConnection: conn });
  assert.match(html, /Há uma versão nova da Vox\. Atualize/);
  assert.doesNotMatch(html, /Confira a conexão/);
});
