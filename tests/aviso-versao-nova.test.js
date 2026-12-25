/**
 * @file Aviso de versão nova: `boot-sw.js` percebe a troca do service worker que controla a página (sem confundir com a
 * primeira instalação), mostra "Há uma versão nova da Vox." e só recarrega quando a pessoa pede. O script roda num
 * contexto `vm` com DOM mínimo. Os módulos que o consultam: `aviso-versao-nova-modulos.test.js`.
 */
import "./setup.js";
import test, { afterEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { installDom, settle, unrefLongTimers } from "./helpers/cov-t5-dom.mjs";
import { getDmDraft, setDmDraft } from "../client/js/app/screens-dm-draft.js";
import { runWizardOp } from "../client/js/dungeon/sheet-wizard-actions.js";

unrefLongTimers();
afterEach(() => { delete globalThis.voxUpdate; });

const ler = (rel) => fs.readFileSync(new URL(`../client/${rel}`, import.meta.url), "utf8");
/** O `import()` do script clássico não resolve dentro do `vm`: o teste o troca por `carrega`. */
const fonte = ler("js/boot-sw.js").replace('import("./update-notice.js")', "carrega()");
const aviso = `(() => { ${ler("js/update-notice.js").replace(/^export /gm, "")}; return { createUpdateNotice }; })()`;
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
function pagina({ controlada = true, campos = [], aPerder = null, sinal = "", barra = null, falhaAviso = () => false } = {}) {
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
  const contexto = vm.createContext({ console, navigator: { serviceWorker: sw }, window: janela, document: documento, MutationObserver, setTimeout: (fn) => fn() });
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
const campo = (props) => Object.assign(elemento("textarea"), { tagName: "TEXTAREA", id: "corpo", type: "textarea", value: "", defaultValue: "", ...props });

test("a troca de versão mostra o aviso e não recarrega sozinha; 'Atualizar' recarrega", async () => {
  const p = pagina();
  assert.equal(p.aviso(), undefined, "sem troca não há aviso");
  await p.troca();
  assert.equal(p.texto(), "Há uma versão nova da Vox.");
  assert.equal(p.estado.recargas, 0);
  p.toca("Atualizar");
  assert.equal(p.estado.recargas, 1);
});

test("a primeira instalação não é versão nova; a troca seguinte é", async () => {
  const p = pagina({ controlada: false });
  await p.troca();
  assert.equal(p.aviso(), undefined);
  assert.equal(p.janela.voxUpdate.ready, false);
  await p.troca();
  assert.equal(p.texto(), "Há uma versão nova da Vox.");
});

test("fechar tira o aviso sem recarregar, e duas trocas não o duplicam", async () => {
  const p = pagina();
  await p.troca();
  await p.troca();
  assert.equal(p.documento.body.filhos.length, 1);
  p.toca("Fechar aviso");
  assert.equal(p.aviso(), undefined);
  assert.equal(p.estado.recargas, 0);
});

test("com texto em edição, 'Atualizar' avisa antes e só recarrega na confirmação", async () => {
  const p = pagina({ campos: [campo({ value: "meu post" })] });
  await p.troca();
  p.toca("Atualizar");
  assert.equal(p.estado.recargas, 0);
  assert.match(p.texto(), /você perde o que escreveu ou anexou nesta tela\. Isso ainda não foi enviado nem salvo/);
  p.toca("Atualizar mesmo assim");
  assert.equal(p.estado.recargas, 1);
});

test("'Continuar escrevendo' devolve o foco ao campo e mantém o aviso à mão", async () => {
  const texto = campo({ value: "meu post" });
  const p = pagina({ campos: [texto] });
  await p.troca();
  p.toca("Atualizar");
  p.toca("Continuar escrevendo");
  assert.equal(texto.focos, 1);
  assert.equal(p.estado.recargas, 0);
  assert.equal(p.texto(), "Há uma versão nova da Vox.");
});

test("campo vazio, busca, somente leitura e valor que a tela já trouxe não contam como texto em edição", async () => {
  const p = pagina({ campos: [
    campo({ value: "  " }),
    campo({ tagName: "INPUT", type: "search", value: "ana" }),
    campo({ value: "https://link", readOnly: true }),
    campo({ value: "Ana", defaultValue: "Ana" }),
  ] });
  await p.troca();
  p.toca("Atualizar");
  assert.equal(p.estado.recargas, 1);
});

test("texto já gravado no aparelho não pede confirmação; o que não coube e o que está anexado pedem", async () => {
  const post = campo({ value: "meu post", dataset: { draftSaved: "1" } });
  const p = pagina({ campos: [post] });
  await p.troca();
  p.toca("Atualizar");
  assert.equal(p.estado.recargas, 1, "o texto volta sozinho");
  post.dataset.draftSaved = "";
  p.toca("Atualizar");
  assert.equal(p.estado.recargas, 1, "a gravação falhou: pergunta");
  assert.match(p.texto(), /você perde o que escreveu ou anexou nesta tela\./);

  const previa = Object.assign(elemento("div"), { matches: () => true, querySelector: () => null, closest: () => null });
  const comFoto = pagina({ campos: [campo({ value: "meu post", dataset: { draftSaved: "1" } })], aPerder: previa, sinal: "#inline-topic-preview-wrap:not([hidden])" });
  await comFoto.troca();
  comFoto.toca("Atualizar");
  assert.equal(comFoto.estado.recargas, 0, "foto, voz e vídeo não ficam guardados");
  assert.match(comFoto.texto(), /você perde o que anexou nesta tela\./, "sem dizer que o texto se perde");
});

test("keepsDraft: vale antes de o aviso existir, aceita quem devolve null e a mesma chave troca a anterior", async () => {
  const p = pagina();
  const { keepsDraft } = p.janela.voxUpdate;
  assert.equal(p.estado.cargas, 0, "o arquivo do aviso ainda não veio");
  keepsDraft("nota", () => ({ what: "uma nota velha", href: "#/a" }));
  keepsDraft("nota", () => ({ what: "a nota que estava escrevendo", href: "#/b" }));
  keepsDraft("comentário", () => null);
  await p.troca();
  p.toca("Atualizar");
  assert.equal(p.texto(), "Ao atualizar, você perde a nota que estava escrevendo. Isso ainda não foi enviado nem salvo.");
  p.toca("Continuar escrevendo");
  assert.equal(p.janela.location.hash, "#/b");
  keepsDraft("nota", () => null);
  p.toca("Atualizar");
  assert.equal(p.estado.recargas, 1, "registro feito com o aviso aberto também vale, e só null não pergunta");
});

test("texto digitado que a tela redesenhou conta", async () => {
  const redesenhado = campo({ value: "Lia", defaultValue: "Lia" });
  const p = pagina({ campos: [redesenhado] });
  p.janela.dispara("input", { target: { ...redesenhado } });
  await p.troca();
  p.toca("Atualizar");
  assert.equal(p.estado.recargas, 0);
});

test("assistente de ficha aberto (também em 'Descartar o rascunho?') e foto anexada contam como algo a perder", async () => {
  for (const sinal of ["[data-dungeon-wizard]", "#inline-topic-preview-wrap:not([hidden])", "#dm-media-draft-bar:not([hidden])", "#comm-photo-preview img"]) {
    const [alvoDoFoco, descartar] = [elemento("button"), elemento("button")];
    const assistente = sinal === "[data-dungeon-wizard]";
    const aPerder = Object.assign(elemento("section"), {
      matches: () => true,
      querySelector: (sel) => (sel.includes("button") ? descartar : assistente && sel === "[data-wizard-focus]" ? alvoDoFoco : null),
      closest: () => ({ querySelector: (sel) => (sel.startsWith("textarea") ? alvoDoFoco : null) }),
    });
    const p = pagina({ sinal, aPerder });
    await p.troca();
    p.toca("Atualizar");
    assert.equal(p.estado.recargas, 0, sinal);
    p.toca("Continuar escrevendo");
    assert.deepEqual([alvoDoFoco.focos, descartar.focos], [1, 0], "o foco volta à escrita, nunca a um botão que descarta");
  }
});

test("trocar de página desfaz a pergunta, e 'Continuar escrevendo' não foca um campo que saiu da tela", async () => {
  const campos = [campo({ value: "meu post" })];
  const antigo = campos[0];
  const p = pagina({ campos });
  await p.troca();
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
  await p.troca();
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
  await p.troca();
  p.toca("Atualizar");
  assert.equal(p.estado.recargas, 1);
});

test("foto anexada em outra conversa: a pergunta a nomeia, volta à conversa e some quando a foto é enviada ou tirada", async () => {
  const p = pagina();
  ligaApp(p, "#/");
  setDmDraft("par a", { mediaDataUrl: "data:image/png;base64,QUE=" });
  await p.troca();
  p.toca("Atualizar");
  assert.equal(p.estado.recargas, 0);
  assert.match(p.texto(), /você perde o que anexou numa conversa\./);
  p.toca("Continuar escrevendo");
  assert.equal(p.janela.location.hash, "#/dm/par%20a");
  setDmDraft("par b", { mediaDataUrl: "data:image/png;base64,QkI=" });
  p.toca("Atualizar");
  assert.match(p.texto(), /você perde o que anexou numa conversa\./);
  p.toca("Continuar escrevendo");
  for (const par of ["par a", "par b"]) setDmDraft(par, { mediaDataUrl: "" });
  assert.equal(getDmDraft("par a").mediaDataUrl, "");
  p.toca("Atualizar");
  assert.equal(p.estado.recargas, 1);
});

test("a pergunta soma o que está na tela e o que ficou na outra página, sem contar duas vezes a conversa aberta", async () => {
  const texto = campo({ value: "oi" });
  const p = pagina({ campos: [texto] });
  ligaApp(p, "#/");
  setDmDraft("a", { mediaDataUrl: "data:image/png;base64,QUE=" });
  await p.troca();
  p.toca("Atualizar");
  assert.match(p.texto(), /perde o que escreveu ou anexou nesta tela e o que anexou numa conversa\./);
  p.toca("Continuar escrevendo");
  assert.deepEqual([texto.focos, p.janela.location.hash], [1, "#/"], "com algo na tela, fica nela");
  p.janela.location.hash = "#/dm/a";
  p.toca("Atualizar");
  assert.match(p.texto(), /perde o que escreveu ou anexou nesta tela\./);
  setDmDraft("a", { mediaDataUrl: "" });
});

test("o aviso mora logo abaixo da barra do topo e volta para lá quando a tela é redesenhada", async () => {
  const p = pagina({ barra: elemento("header") });
  await p.troca();
  const caixa = p.pag.barra.vizinho;
  assert.equal(caixa?.className, "update-notice");
  p.pag.barra = elemento("header");
  p.estado.redesenha();
  assert.equal(p.pag.barra.vizinho, caixa);
});

test("import() que falha sem ninguém tratar (abrir a Mesa) traz o aviso de volta, só depois da troca", async () => {
  const p = pagina();
  p.janela.dispara("unhandledrejection", { reason: FALHA_DE_CARGA });
  assert.equal(p.aviso(), undefined, "sem versão nova, a falha é de rede");
  await p.troca();
  for (const reason of [FALHA_DE_CARGA, FALHA_DE_MISTURA]) {
    p.toca("Fechar aviso");
    p.janela.dispara("unhandledrejection", { reason });
    await settle();
    assert.equal(p.texto(), "Há uma versão nova da Vox. Atualize para abrir esta parte.");
  }
  p.toca("Fechar aviso");
  p.janela.dispara("unhandledrejection", { reason: new Error("outro erro") });
  assert.equal(p.aviso(), undefined, "erro que não é de carga não vira aviso de versão");
});

test("o aviso só é buscado quando uma versão nova começa a instalar, ainda antes da troca", async () => {
  const p = pagina();
  p.janela.dispara("load");
  await settle();
  assert.equal(p.estado.cargas, 0, "nada a mais na abertura");
  p.registro.dispara("updatefound");
  await settle();
  assert.deepEqual([p.estado.cargas, p.estado.folha, p.aviso()], [1, "css/update-notice.css", undefined], "pronto, sem aparecer");
  await p.troca();
  assert.deepEqual([p.estado.cargas, p.texto()], [1, "Há uma versão nova da Vox."]);
  const primeira = pagina({ controlada: false });
  primeira.registro.installing = {};
  primeira.janela.dispara("load");
  await settle();
  assert.equal(primeira.estado.cargas, 0, "a primeira instalação não é versão nova");
  const instalando = pagina();
  instalando.registro.installing = {};
  instalando.janela.dispara("load");
  await settle();
  assert.equal(instalando.estado.cargas, 1, "versão nova que já instalava quando a página abriu");
});

test("se o arquivo do aviso não vier, o erro ainda é explicado e a pessoa decide numa pergunta do navegador", async () => {
  let falha = true;
  const p = pagina({ falhaAviso: () => falha });
  await p.troca();
  assert.deepEqual([p.aviso(), p.estado.perguntas.length], [undefined, 0], "a troca sozinha não interrompe ninguém");
  assert.equal(p.janela.voxUpdate.explain(FALHA_DE_MISTURA), "Há uma versão nova da Vox. Atualize para abrir esta parte.");
  await settle();
  assert.match(p.estado.perguntas[0], /versão nova.*não foi enviado ou salvo se perde/);
  assert.equal(p.estado.recargas, 0, "recusou: nada recarrega");
  p.estado.resposta = true;
  p.janela.voxUpdate.request();
  await settle();
  assert.equal(p.estado.recargas, 1);
  falha = false;
  p.janela.voxUpdate.showBlocked();
  await settle();
  assert.match(p.texto(), /Atualize para abrir esta parte/, "a falha não fica guardada");
});
