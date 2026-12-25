/**
 * @file Aviso da Ficha visível em qualquer rolagem. O aviso das operações (`campaignNotice`: item adicionado, removido,
 * "Mochila atualizada.", erros) era o primeiro filho da Ficha, centenas de pixels acima da tela de quem agiu no fim da
 * mochila (a 390 px: 1298 px acima). Agora o aviso NOVO (o que a região viva fixa do F54 ainda não anunciou,
 * `noticePending`) sai flutuante e fixo na viewport, acima da barra de baixo e da faixa de conta local, e não captura
 * toque. O aviso informativo flutua por 8 s (ou até o redesenho seguinte sem aviso novo) e volta ao lugar normal, como
 * `<p>` no fluxo (WCAG 2.2.1); o erro de operação flutua sem prazo, com botão Fechar. Só na Ficha, e sem `role` (quem
 * anuncia é a região fixa, então a operação anuncia uma vez só).
 */
import "./setup.js";
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { renderDungeonView, wireDungeonView } from "../client/js/dungeon/dungeon-controller.js";
import { ACTION_HANDLERS, runVoxcharLinkCopy } from "../client/js/dungeon/dungeon-controller-actions.js";
import { renderSheetScreen } from "../client/js/dungeon/screen-sheet.js";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";
import { drainMicrotasks } from "./helpers/wait-until.js";
import { installFakeDom } from "./helpers/cov-t6-dom.mjs";
import { assertMinTarget, assertNoImportant, assertVarsDefined, contrastRatio, readCss, readSaTokens, resolveVar, ruleBody } from "./helpers/css-contrato.js";

const doc = installFakeDom();
const FLUTUANTE = "dungeon-notice-float";
const aviso = (html) => /<p class="dungeon-inline-status[^"]*"[^>]*>([\s\S]*?)<\/p>/.exec(html);
const novoEstado = () => createDungeonSessionState({ viewerRole: "gm", campaignId: "", syncPeer: null });

/**
 * Ficha real num contêiner falso (strings), com a mochila ligada. O contêiner entrega `querySelector` do aviso flutuante e dos
 * controles que recebem o foco, e registra o que foi tirado de classe, as rolagens e o que recebeu foco. A geometria é do
 * teste: `registro.altura` é a altura do documento, `registro.insere` o quanto o aviso soma ao sair do modo flutuante e
 * `registro.avisoBottom` onde fica a base dele na janela; `registro.ativo` é o controle focado e `registro.focaveis` a ordem
 * de Tab; `registro.presentes` mapeia seletor → controle que existe na tela redesenhada.
 */
async function fichaMontada({ store = createVttStore(createMemoryVttBackend()) } = {}) {
  const state = novoEstado();
  const handlers = {};
  const registro = { classesTiradas: [], focos: [], rolagens: [], altura: 1000, insere: 0, avisoBottom: 900, ativo: null, focaveis: [], presentes: new Map(), lancam: new Set() };
  const container = {
    dataset: {}, innerHTML: "",
    ownerDocument: {
      get activeElement() { return registro.ativo; },
      documentElement: { get scrollHeight() { return registro.altura; } },
      defaultView: { scrollBy: (o) => registro.rolagens.push(o) },
    },
    contains: () => true,
    addEventListener: (type, fn) => { handlers[type] = fn; },
    querySelector(sel) {
      if (registro.lancam.has(sel)) throw new SyntaxError(`seletor inválido: ${sel}`);
      if (sel === `.${FLUTUANTE}`) {
        if (!this.innerHTML.includes(FLUTUANTE)) return null;
        return { classList: { remove: (c) => { registro.classesTiradas.push(c); registro.altura += registro.insere; } }, getBoundingClientRect: () => ({ bottom: registro.avisoBottom }) };
      }
      return registro.presentes.get(sel) ?? null;
    },
    // A lista de focáveis (Tab) vem de `registro.focaveis`; um seletor guardado devolve o que `presentes` tem para ele: um
    // controle ou, quando o seletor não é único, a lista deles na ordem do DOM.
    querySelectorAll(sel) {
      if (registro.lancam.has(sel)) throw new SyntaxError(`seletor inválido: ${sel}`);
      return sel.includes("a[href]") ? registro.focaveis : [].concat(registro.presentes.get(sel) ?? []);
    },
  };
  wireDungeonView(container, { screen: "ficha", state, store });
  await drainMicrotasks(300);
  return { container, state, handlers, registro };
}

/** Controle falso da tela: `id` para o seletor e `focus` que registra as chamadas. */
const controle = (id, registro, { oculto = false, semVisibilidade = false } = {}) => ({
  id,
  dataset: {},
  getBoundingClientRect: () => (oculto ? { width: 0, height: 0 } : { width: 40, height: 20 }),
  ...(semVisibilidade ? { checkVisibility: () => false } : {}),
  focus(o) {
    registro.focos.push([`#${id}`, o]);
    if (!oculto && !semVisibilidade) registro.ativo = this;
  },
});

const incluirItem = (handlers, nome) => handlers.submit({
  target: { dataset: { dungeon: "add-item-form" }, querySelector: (sel) => (sel === "[name=itemLabel]" ? { value: nome } : null) },
  preventDefault() {},
});

test("a) aviso novo sai flutuante; no redesenho seguinte sem aviso novo o mesmo <p> volta ao lugar normal; nunca vira região viva", () => {
  const state = novoEstado();
  state.campaignNotice = 'Item "Lanterna Zeta" adicionado à mochila.';
  const novo = renderDungeonView({ screen: "ficha", state });
  assert.match(novo, new RegExp(`<p class="dungeon-inline-status ${FLUTUANTE}">Item &quot;Lanterna Zeta&quot; adicionado à mochila\\.</p>`), "aviso novo: flutuante");
  assert.equal((novo.match(/Lanterna Zeta/g) ?? []).length, 1, "o aviso aparece em um só lugar");
  state.noticePending = "";
  const velho = renderDungeonView({ screen: "ficha", state });
  assert.match(velho, /<p class="dungeon-inline-status">Item &quot;Lanterna Zeta&quot; adicionado à mochila\.<\/p>/, "aviso já anunciado: no lugar normal, sem a classe flutuante");
  assert.equal(velho.includes(FLUTUANTE), false);
  assert.equal(/<p class="dungeon-inline-status[^"]*"[^>]*role=/.test(novo + velho), false, "o <p> do aviso nunca é região viva");
});

test("b) incluir item na mochila: o aviso novo sai flutuante, é anunciado uma vez na região fixa e sai do estado pendente", async () => {
  const { container, state, handlers } = await fichaMontada();
  await incluirItem(handlers, "Lanterna Zeta");
  const m = aviso(container.innerHTML);
  assert.ok(m, "há um aviso desenhado");
  assert.match(container.innerHTML, new RegExp(`<p class="dungeon-inline-status ${FLUTUANTE}">Item &quot;Lanterna Zeta&quot; adicionado à mochila\\. Vale só nesta tela: para guardar, crie uma campanha no Acampamento\\.</p>`));
  const regiao = doc.getElementById("dungeon-notice-live");
  assert.ok(regiao, "a região fixa dos avisos existe");
  assert.equal(regiao.textContent, 'Item "Lanterna Zeta" adicionado à mochila. Vale só nesta tela: para guardar, crie uma campanha no Acampamento.', "anunciado na região fixa");
  assert.equal(m[0].includes("role="), false, "o aviso desenhado não é região viva: quem anuncia é a região fixa, uma vez só");
  assert.equal(state.noticePending, "", "o pendente foi consumido depois do anúncio");
  const depois = renderDungeonView({ screen: "ficha", state });
  assert.equal(depois.includes(FLUTUANTE), false, "o redesenho seguinte, sem aviso novo, não o repete flutuando");
  assert.match(depois, /<p class="dungeon-inline-status">Item &quot;Lanterna Zeta&quot; adicionado à mochila\. Vale só nesta tela: para guardar, crie uma campanha no Acampamento\.<\/p>/, "o texto continua visível, no lugar normal");
});

test("c) erro de operação sai flutuante com o botão Fechar, sem região viva, e persiste nos redesenhos até a próxima operação", () => {
  const state = novoEstado();
  state.campaignNotice = "Erro na operação local.";
  state.noticeError = true;
  const html = renderDungeonView({ screen: "ficha", state });
  assert.match(html, new RegExp(`<p class="dungeon-inline-status ${FLUTUANTE} dungeon-notice-erro">Erro na operação local\\. <button type="button" class="dungeon-notice-close" data-dungeon="notice-close" aria-label="Fechar aviso">Fechar</button></p>`));
  state.noticePending = "";
  assert.match(renderDungeonView({ screen: "ficha", state }), new RegExp(`${FLUTUANTE} dungeon-notice-erro`), "o erro já anunciado segue flutuando num redesenho sem aviso novo");
  state.campaignNotice = "Item adicionado.";
  assert.equal(state.noticeError, false, "o aviso seguinte nasce informativo");
  assert.doesNotMatch(renderDungeonView({ screen: "ficha", state }), /dungeon-notice-erro|notice-close/);
});

test("d) só na Ficha: acampamento, Mesa e Mestre desenham o aviso como antes", () => {
  for (const screen of ["acampamento", "mesa", "mestre"]) {
    const state = novoEstado();
    state.campaignNotice = "Campanha salva neste aparelho.";
    const html = renderDungeonView({ screen, state });
    assert.match(html, /Campanha salva neste aparelho\./, screen);
    assert.equal(html.includes(FLUTUANTE), false, `${screen}: sem a classe flutuante`);
  }
});

test("e) sem aviso, nada flutua; o estado do erro do campo de item (#813) segue sob o campo, não no aviso", () => {
  const state = novoEstado();
  state.itemFormError = "Digite o nome do item.";
  const html = renderDungeonView({ screen: "ficha", state });
  assert.equal(html.includes(FLUTUANTE), false, "sem campaignNotice não há aviso flutuante");
  assert.equal(/<p class="dungeon-inline-status[^"]*"[^>]*><\/p>/.test(html), false, "sem aviso não sobra um <p> vazio");
  assert.match(html, /id="dungeon-item-label-error"[^>]*>Digite o nome do item\.<\/p>/, "o erro do campo continua sob o campo");
});

test("i) o aviso informativo flutua por 8 s e então deixa de flutuar (volta ao fluxo); um aviso novo reinicia a contagem", async () => {
  const { handlers, registro } = await fichaMontada();
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    await incluirItem(handlers, "Lanterna Zeta");
    mock.timers.tick(7999);
    assert.deepEqual(registro.classesTiradas, [], "antes dos 8 s ainda flutua");
    mock.timers.tick(1);
    assert.deepEqual(registro.classesTiradas, [FLUTUANTE], "aos 8 s a classe sai: o <p> fica no fluxo");
    await incluirItem(handlers, "Corda Eta");
    mock.timers.tick(5000);
    await incluirItem(handlers, "Pedra Teta");
    mock.timers.tick(5000);
    assert.equal(registro.classesTiradas.length, 1, "o aviso novo, 5 s depois, reiniciou os 8 s (o prazo do anterior não vale)");
    mock.timers.tick(3000);
    assert.equal(registro.classesTiradas.length, 2, "8 s depois do último aviso a classe sai");
  } finally {
    mock.timers.reset();
  }
});

test("j) o erro de operação flutua sem prazo: passam-se minutos e a classe fica, com o botão Fechar", async () => {
  const { container, state, handlers, registro } = await fichaMontada();
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    await handlers.click({ target: { closest: () => ({ dataset: { dungeon: "export-voxrpg-enc" } }) } });
    assert.equal(state.noticeError, true, "a falha da operação (backup cifrado sem senha) é marcada como erro");
    assert.match(container.innerHTML, /dungeon-notice-erro">[^<]+ <button[^>]*data-dungeon="notice-close"/, "o erro flutua com o botão Fechar");
    mock.timers.tick(10 * 60 * 1000);
    assert.deepEqual(registro.classesTiradas, [], "dez minutos depois o erro segue flutuando");
  } finally {
    mock.timers.reset();
  }
});

test("j2) uma operação que rejeita cai no catch do redesenho: a mensagem vira erro flutuante e o aviso seguinte volta a ser informativo", async () => {
  const { container, state, handlers } = await fichaMontada();
  ACTION_HANDLERS["teste-falha"] = () => Promise.reject(new Error("falha forçada pelo teste"));
  try {
    await handlers.click({ target: { closest: () => ({ dataset: { dungeon: "teste-falha" } }) } });
  } finally {
    delete ACTION_HANDLERS["teste-falha"];
  }
  assert.equal(state.campaignNotice, "falha forçada pelo teste");
  assert.equal(state.noticeError, true);
  assert.match(container.innerHTML, new RegExp(`${FLUTUANTE} dungeon-notice-erro">falha forçada pelo teste `));
  await incluirItem(handlers, "Lanterna Zeta");
  assert.equal(state.noticeError, false, "a operação seguinte, bem-sucedida, tira a marca de erro");
  assert.doesNotMatch(container.innerHTML, /dungeon-notice-erro/);
});

const fechar = (handlers) => handlers.click({ target: { closest: () => ({ dataset: { dungeon: "notice-close" } }) } });
const erroDeBackup = async (handlers) => handlers.click({ target: { closest: () => ({ dataset: { dungeon: "export-voxrpg-enc" } }) } });

test("k) Fechar tira o erro, zera o pendente e devolve o foco ao controle em que a pessoa agiu, sem rolar a página", async () => {
  const { container, state, handlers, registro } = await fichaMontada();
  const exportar = controle("btn-exportar", registro);
  registro.ativo = exportar;
  registro.focaveis = [controle("btn-antes", registro), exportar, controle("btn-depois", registro)];
  await erroDeBackup(handlers);
  assert.deepEqual(state.noticeReturnFocus, ["#btn-exportar", "#btn-antes", "#btn-depois"], "guardou o controle e os vizinhos, antes do redesenho");
  registro.presentes.set("#btn-exportar", exportar);
  registro.ativo = null;
  fechar(handlers);
  assert.equal(state.campaignNotice, "", "o aviso saiu");
  assert.equal(state.noticePending, "");
  assert.equal(state.noticeError, false);
  assert.equal(aviso(container.innerHTML), null, "nenhum <p> de aviso depois de fechar");
  assert.deepEqual(registro.focos, [["#btn-exportar", { preventScroll: true }]], "o foco volta a quem agiu, com preventScroll");
});

test("k2) se o controle de quem agiu sumiu, o foco vai ao vizinho mais próximo (o anterior primeiro), nunca a um controle sem relação", async () => {
  const { state, handlers, registro } = await fichaMontada();
  const exportar = controle("btn-exportar", registro);
  registro.ativo = exportar;
  registro.focaveis = [controle("btn-antes", registro), exportar, controle("btn-depois", registro)];
  await erroDeBackup(handlers);
  registro.presentes.set("#btn-antes", controle("btn-antes", registro));
  registro.presentes.set("#btn-depois", controle("btn-depois", registro));
  registro.presentes.set('[data-dungeon="wizard-open"]', { focus: () => registro.focos.push("NOVA-FICHA") });
  fechar(handlers);
  assert.deepEqual(registro.focos.map((f) => f[0]), ["#btn-antes"], "o vizinho anterior");
  assert.deepEqual(state.noticeReturnFocus, [], "o guardado sai depois de fechar");
  registro.focos.length = 0;
  registro.ativo = exportar;
  await erroDeBackup(handlers);
  registro.presentes.delete("#btn-antes");
  fechar(handlers);
  assert.deepEqual(registro.focos.map((f) => f[0]), ["#btn-depois"], "sem o anterior, o seguinte");
  assert.equal(registro.focos.some((f) => f === "NOVA-FICHA"), false, "nunca o botão Nova ficha");
});

test("k5) controle oculto (0×0 ou sem visibilidade) não é guardado como vizinho, e o que o focus() não alcança não encerra a lista", async () => {
  const { state, handlers, registro } = await fichaMontada();
  const exportar = controle("btn-exportar", registro);
  registro.ativo = exportar;
  registro.focaveis = [controle("btn-oculto", registro, { oculto: true }), controle("btn-invisivel", registro, { semVisibilidade: true }), exportar, controle("btn-depois", registro)];
  await erroDeBackup(handlers);
  assert.deepEqual(state.noticeReturnFocus, ["#btn-exportar", "#btn-depois"], "nenhum oculto é guardado (nem o 0×0 nem o sem visibilidade)");
  fechar(handlers);
  registro.focos.length = 0;
  registro.ativo = exportar;
  await erroDeBackup(handlers);
  state.noticeReturnFocus = ["#btn-oculto", "#btn-invisivel", "#btn-depois"];
  registro.presentes.set("#btn-oculto", controle("btn-oculto", registro, { oculto: true }));
  registro.presentes.set("#btn-invisivel", controle("btn-invisivel", registro, { semVisibilidade: true }));
  const depois = controle("btn-depois", registro);
  registro.presentes.set("#btn-depois", depois);
  registro.ativo = null;
  fechar(handlers);
  assert.deepEqual(registro.focos.map((f) => f[0]), ["#btn-oculto", "#btn-invisivel", "#btn-depois"], "tentou cada um até o foco pousar");
  assert.equal(registro.ativo, depois, "o foco terminou num controle de verdade, não no body");
});

test("k6) o seletor com zona que sumiu da zona volta ao mesmo controle sem a zona; um seletor guardado que lança é engolido e o próximo vale", async () => {
  const { state, handlers, registro } = await fichaMontada();
  const alvo = controle("alvo", registro);
  await erroDeBackup(handlers);
  state.noticeReturnFocus = ['[data-dungeon="inv-equip"][data-focus-zone="grade"]'];
  registro.presentes.set('[data-dungeon="inv-equip"]', alvo);
  fechar(handlers);
  assert.equal(registro.ativo, alvo, "achou o mesmo controle sem a zona");
  registro.focos.length = 0;
  registro.ativo = null;
  await erroDeBackup(handlers);
  state.noticeReturnFocus = ["#sel-quebrado", "#depois"];
  registro.lancam.add("#sel-quebrado");
  registro.presentes.set("#depois", controle("depois", registro));
  assert.doesNotThrow(() => fechar(handlers), "o seletor que lança não derruba o Fechar");
  assert.deepEqual(registro.focos.map((f) => f[0]), ["#depois"], "e o próximo seletor valeu");
});

test("k7) seletor que não é único (o 1º resultado é oculto, o 2º é visível): o foco pousa no visível, e não no body", async () => {
  const { state, handlers, registro } = await fichaMontada();
  await erroDeBackup(handlers);
  const ocultos = [1, 2, 3, 4].map((n) => controle(`favoritar-${n}`, registro, { oculto: true }));
  const campo = controle("hud-op-campo", registro);
  state.noticeReturnFocus = ['[data-dungeon="hud-op"]', "#nao-existe-mais"];
  registro.presentes.set('[data-dungeon="hud-op"]', [...ocultos, campo]);
  registro.ativo = null;
  fechar(handlers);
  assert.equal(registro.ativo, campo, "o foco terminou no campo visível, o 5º resultado do seletor");
  assert.deepEqual(registro.focos.map((f) => f[0]), ["#favoritar-1", "#favoritar-2", "#favoritar-3", "#favoritar-4", "#hud-op-campo"], "tentou cada resultado, em ordem, até o foco pousar");
});

test("k8) o seletor com zona vale antes do sem zona: o mesmo item na zona certa ganha de um igual em outra zona", async () => {
  const { state, handlers, registro } = await fichaMontada();
  await erroDeBackup(handlers);
  const naZona = controle("na-zona", registro);
  const emOutraZona = controle("em-outra-zona", registro);
  state.noticeReturnFocus = ['[data-dungeon="inv-equip"][data-focus-zone="grade"]'];
  registro.presentes.set('[data-dungeon="inv-equip"][data-focus-zone="grade"]', naZona);
  registro.presentes.set('[data-dungeon="inv-equip"]', [emOutraZona, naZona]);
  fechar(handlers);
  assert.equal(registro.ativo, naZona, "o da zona guardada, não o primeiro sem zona");
});

test("k3) sem controle guardado (o foco estava fora da tela), Fechar não leva o foco a lugar nenhum", async () => {
  const { handlers, registro } = await fichaMontada();
  registro.ativo = null;
  registro.presentes.set('[data-dungeon="wizard-open"]', { focus: () => registro.focos.push("NOVA-FICHA") });
  await erroDeBackup(handlers);
  fechar(handlers);
  assert.deepEqual(registro.focos, [], "nada recebeu foco, nem a Nova ficha");
});

test("k4) a memória do foco só muda com aviso novo e não é sobrescrita pelo foco no próprio Fechar nem por redesenho sem aviso", async () => {
  const { handlers, state, registro } = await fichaMontada();
  const exportar = controle("btn-exportar", registro);
  registro.ativo = exportar;
  registro.focaveis = [exportar];
  await erroDeBackup(handlers);
  assert.deepEqual(state.noticeReturnFocus, ["#btn-exportar"]);
  registro.ativo = { id: "btn-fechar", dataset: { dungeon: "notice-close" } };
  await erroDeBackup(handlers);
  assert.deepEqual(state.noticeReturnFocus, ["#btn-exportar"], "com o foco no próprio Fechar o guardado fica");
  registro.ativo = controle("outro", registro);
  await handlers.submit({ target: { dataset: { dungeon: "add-item-form" }, querySelector: () => ({ value: "" }) }, preventDefault() {} });
  assert.deepEqual(state.noticeReturnFocus, ["#btn-exportar"], "um redesenho sem aviso novo não troca o guardado");
});

test("m) o aviso fica no FIM da Ficha (é fixed: o lugar no HTML não muda onde aparece), então o Fechar está a um Tab de quem agiu", () => {
  const state = novoEstado();
  state.campaignNotice = "Falha de teste.";
  state.noticeError = true;
  const corpo = renderSheetScreen(state).trim();
  assert.match(corpo, /<p class="dungeon-inline-status dungeon-notice-float dungeon-notice-erro">Falha de teste\. <button[^>]*notice-close[^>]*>Fechar<\/button><\/p>$/, "o <p> é a última coisa da Ficha");
  assert.ok(corpo.indexOf("dungeon-sheet-layout") < corpo.indexOf("dungeon-inline-status"), "depois do conteúdo da Ficha, não antes");
  assert.equal((corpo.match(/dungeon-notice-close/g) ?? []).length, 1);
  state.noticeError = false;
  state.noticePending = "";
  assert.match(renderSheetScreen(state).trim(), /<p class="dungeon-inline-status">Falha de teste\.<\/p>$/, "o aviso já anunciado também fica no fim");
});

test("n) ao voltar ao fluxo, o aviso que ficaria ACIMA da área visível compensa o scroll pela altura inserida; o que fica à vista ou não soma altura não rola", async () => {
  const { handlers, registro } = await fichaMontada();
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    registro.insere = 52;
    registro.avisoBottom = -10;
    await incluirItem(handlers, "Lanterna Zeta");
    mock.timers.tick(8000);
    assert.deepEqual(registro.rolagens, [{ left: 0, top: 52, behavior: "instant" }], "o conteúdo à vista não pula: o scroll desce os 52 px inseridos acima");
    registro.rolagens.length = 0;
    registro.avisoBottom = 900;
    await incluirItem(handlers, "Corda Eta");
    mock.timers.tick(8000);
    assert.deepEqual(registro.rolagens, [], "aviso abaixo da área visível: nada a compensar");
    registro.avisoBottom = -10;
    registro.insere = 0;
    await incluirItem(handlers, "Pedra Teta");
    mock.timers.tick(8000);
    assert.deepEqual(registro.rolagens, [], "o aviso não somou altura: nada a compensar");
  } finally {
    mock.timers.reset();
  }
});

test("o) copiar o link da ficha que falha marca o erro (flutua sem prazo, com Fechar); copiar com sucesso é informativo", async () => {
  const antes = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const local = globalThis.location;
  globalThis.location = { origin: "https://vox.test", pathname: "/app/", search: "", hash: "" };
  const usar = (writeText) => Object.defineProperty(globalThis, "navigator", { value: { clipboard: { writeText } }, configurable: true, writable: true });
  try {
    const state = novoEstado();
    usar(() => Promise.reject(new Error("sem permissão")));
    state.voxcharLink = { href: "#/ficha/lyra" };
    await runVoxcharLinkCopy(state);
    assert.equal(state.campaignNotice, "Não foi possível copiar; use o arquivo .voxchar.");
    assert.equal(state.noticeError, true, "a falha ao copiar é erro de operação");
    usar(async () => {});
    state.voxcharLink = { href: "#/ficha/lyra" };
    await runVoxcharLinkCopy(state);
    assert.equal(state.campaignNotice, "Link da ficha copiado.");
    assert.equal(state.noticeError, false, "copiar com sucesso é informativo");
  } finally {
    if (antes) Object.defineProperty(globalThis, "navigator", antes);
    globalThis.location = local;
  }
});
