/**
 * @file Sem internet, o app diz só o que fez: o aviso de publicação não promete rede, a falha de carga de um módulo sai em
 * português, e a comunidade abre com o que há no aparelho enquanto o servidor não responde. Telas: `offline-honesto-telas.test.js`.
 */
import "./setup.js";
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { installFakeDom, mount } from "./helpers/cov-t6-dom.mjs";
import { installFakeDocument, captureToasts } from "./helpers/cov-t4-dom.mjs";
import { ligaAparelho } from "./helpers/aparelho-ligado.mjs";
import { drainMicrotasks, waitUntil } from "./helpers/wait-until.js";

const pub = await import("../client/js/app/inline-composer-publish.js");
const compartilhado = await import("../client/js/app/compose-shared.js");
const shell = await import("../client/js/render/shell.js");
const permanence = await import("../client/js/permanence-notice.js");
const { friendlyErrorText } = await import("../client/js/honest-errors.js");
const { wireDungeonView } = await import("../client/js/dungeon/dungeon-controller.js");
const { ACTION_HANDLERS } = await import("../client/js/dungeon/dungeon-controller-actions.js");
const { createDungeonSessionState } = await import("../client/js/dungeon/dungeon-state.js");
const { createMemoryVttBackend, createVttStore } = await import("../client/js/dungeon/vtt-store.js");

/** Troca `navigator.onLine` durante o teste. */
function conexao(t, onLine) {
  const antes = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { onLine } });
  t.after(() => { Object.defineProperty(globalThis, "navigator", antes); });
}

/** Textos dos avisos que `fn` mostra. */
function avisos(t, fn) {
  const dom = installFakeDocument();
  const toasts = captureToasts(dom);
  t.after(() => { toasts.stop(); dom.restore(); });
  fn();
  return toasts.list().map((item) => item.text);
}

test("publicar sem internet: diz que o post está no aparelho e que segue quando a conexão voltar", (t) => {
  conexao(t, false);
  const textos = avisos(t, () => {
    pub.showPublishToast({ success: false, skipped: "arweave-disabled" });
    pub.showPublishToast({ success: false, skipped: permanence.CHOICE_MESH });
    pub.showPublishToast(null);
  });
  assert.equal(textos.length, 3);
  for (const texto of textos) {
    assert.match(texto, /guardado neste aparelho/);
    assert.match(texto, /quando a conexão voltar, com a Vox aberta/);
    assert.doesNotMatch(texto, /publicado/i);
  }
});

test("publicar sem internet e com a troca entre aparelhos desligada: não promete envio", (t) => {
  conexao(t, false);
  localStorage.setItem("vox-peer-settings", JSON.stringify({ webrtcEnabled: false }));
  t.after(() => localStorage.removeItem("vox-peer-settings"));
  const [texto] = avisos(t, () => pub.showPublishToast({ success: false, skipped: "arweave-disabled" }));
  assert.match(texto, /guardado neste aparelho/);
  assert.doesNotMatch(texto, /voltar|vai para/);
});

/** Liga um aparelho até o fim do teste. */
function comAparelho(t) {
  const { desliga } = ligaAparelho();
  t.after(desliga);
}

test("publicar com internet e nenhum aparelho ligado: ficou no aparelho, e segue quando algum se conectar", (t) => {
  conexao(t, true);
  const [post, comunidade] = avisos(t, () => {
    pub.showPublishToast({ success: false, skipped: "arweave-disabled" });
    compartilhado.leaveComposeAfterPublish("Comunidade criada na rede!", "A comunidade ficou guardada", "#/");
  });
  assert.equal(post, "O post ficou guardado neste aparelho e vai para outros aparelhos quando algum se conectar, com a Vox aberta.");
  assert.equal(comunidade, "A comunidade ficou guardada neste aparelho e vai para outros aparelhos quando algum se conectar, com a Vox aberta.");
});

test("publicar com internet e a troca desligada: diz só que ficou guardado", (t) => {
  conexao(t, true);
  localStorage.setItem("vox-peer-settings", JSON.stringify({ webrtcEnabled: false }));
  t.after(() => localStorage.removeItem("vox-peer-settings"));
  assert.deepEqual(avisos(t, () => pub.showPublishToast(null)), ["O post ficou guardado neste aparelho."]);
});

test("publicar com outro aparelho ligado: o texto de publicado", (t) => {
  conexao(t, true);
  comAparelho(t);
  assert.deepEqual(avisos(t, () => pub.showPublishToast({ success: false, skipped: "arweave-disabled" })), ["Post publicado na rede de seguidores!"]);
});

test("comunidade, proposta, oferta e resposta sem internet: guardadas no aparelho, sem falso sucesso de rede", (t) => {
  conexao(t, false);
  const textos = avisos(t, () => {
    for (const [feito, guardado] of [
      ["Comunidade criada na rede!", "A comunidade ficou guardada"],
      ["Proposta publicada na governança!", "A proposta ficou guardada"],
    ]) compartilhado.leaveComposeAfterPublish(feito, guardado, "#/");
  });
  assert.deepEqual(textos.map((texto) => texto.replace(/ e vai para.*/, "")), [
    "Sem conexão agora. A comunidade ficou guardada neste aparelho",
    "Sem conexão agora. A proposta ficou guardada neste aparelho",
  ]);
  for (const nome of ["community", "proposal", "listing", "reply"]) {
    const fonte = fs.readFileSync(new URL(`../client/js/app/compose-${nome}.js`, import.meta.url), "utf8");
    assert.match(fonte, /leaveComposeAfterPublish\([^;]*"A \w+ ficou guardada"/, `compose-${nome}.js diz o que ficou guardado`);
  }
});

test("selo da rede: sinalização caída e nenhum aparelho ligado não é 'Rede ativa'", () => {
  const caida = shell.renderNetworkChip(null, { signalingDown: true, remotePeersConnected: 0 }, {});
  assert.match(caida, /network-chip offline/);
  assert.doesNotMatch(caida, /Rede ativa/);
  assert.match(shell.renderNetworkChip(null, { signalingDown: true, remotePeersConnected: 2 }, {}), /active[\s\S]*2 aparelhos/, "com aparelho ligado, a rede funciona");
});

test("selo da rede: com internet e nenhum aparelho ligado também não é 'Rede ativa'", () => {
  const sozinho = shell.renderNetworkChip(null, { signalingDown: false, remotePeersConnected: 0 }, {});
  assert.match(sozinho, /network-chip waiting[\s\S]*Sem aparelhos/);
  assert.match(shell.renderMeshStatusChip(sozinho), /is-waiting[\s\S]*Sem aparelhos/);
});

test("selo da rede já na tela muda quando a conexão cai e quando volta, sem trocar o elemento", (t) => {
  const antes = globalThis.document;
  t.after(() => { globalThis.document = antes; });
  const doc = installFakeDom();
  const ativa = shell.renderNetworkChip(null, { remotePeersConnected: 1 }, {});
  mount(doc, ativa + shell.renderMeshStatusChip(ativa));
  const selo = doc.querySelector(".network-chip");
  shell.refreshNetworkChips(shell.renderNetworkChip(null, { signalingDown: true }, {}));
  assert.ok(doc.querySelector(".network-chip") === selo, "o selo não é trocado");
  assert.equal(selo.getAttribute("class"), "network-chip offline");
  assert.match(selo.textContent, /Offline/);
  assert.match(doc.querySelector(".agora-mesh-chip").getAttribute("class"), /is-offline/);
  shell.refreshNetworkChips(ativa);
  assert.match(selo.textContent, /1 aparelho/);
});

const FALHAS_DE_MODULO = [
  "Failed to fetch dynamically imported module: https://vox.example/js/dungeon/sheet-wizard-actions.js",
  "error loading dynamically imported module: https://vox.example/js/dungeon/sheet-wizard-actions.js",
  "Importing a module script failed.",
];

test("falha de carga de módulo (três famílias de navegador): português, com o que fazer", () => {
  for (const crua of FALHAS_DE_MODULO) {
    const texto = friendlyErrorText(crua);
    assert.match(texto, /precisa de conexão na primeira vez.*internet/);
    assert.doesNotMatch(texto, /module|import|fetch|https|não foi enviado/i);
  }
  assert.match(friendlyErrorText("Failed to fetch"), /Sem conexão com a internet/, "falha de envio segue com o texto dela");
});

test("subVersus: ação cujo módulo não carrega avisa em português; o texto já escrito para pessoas fica como está", async (t) => {
  t.after(() => { delete ACTION_HANDLERS["acao-sem-rede"]; });
  const state = createDungeonSessionState({ viewerRole: "gm", campaignId: "", syncPeer: null });
  const handlers = {};
  const container = { dataset: {}, innerHTML: "", addEventListener: (type, fn) => { handlers[type] = fn; }, querySelector: () => null, querySelectorAll: () => [] };
  wireDungeonView(container, { screen: "mesa", state, store: createVttStore(createMemoryVttBackend()) });
  await drainMicrotasks(300);
  const alvo = { dataset: { dungeon: "acao-sem-rede" } };
  alvo.closest = () => alvo;
  const falhar = async (mensagem) => {
    ACTION_HANDLERS["acao-sem-rede"] = async () => { throw new TypeError(mensagem); };
    await handlers.click({ target: alvo });
    return state.campaignNotice;
  };
  assert.match(await falhar(FALHAS_DE_MODULO[0]), /precisa de conexão na primeira vez/);
  assert.equal(state.noticeError, true);
  assert.equal(await falhar("Escolha um nome para a ficha."), "Escolha um nome para a ficha.");
});

test("convocar assembleia: sem ninguém ligado diz que ficou no aparelho; com um aparelho ligado, que foi publicada", async (t) => {
  conexao(t, true);
  const dom = installFakeDocument();
  const toasts = captureToasts(dom);
  t.after(() => { toasts.stop(); dom.restore(); });
  mock.timers.reset(); // `captureToasts` para o relógio, e aqui a espera é pela assinatura de verdade
  const { bindAssemblyPanelHost } = await import("../client/js/app/assembly-ui.js");
  const contas = await import("../client/js/identity/index.js");
  await contas.ensureLocalAccount();
  const ouvintes = {};
  const slot = { innerHTML: "", dataset: {}, querySelectorAll: () => [], querySelector: () => null };
  const painel = { dataset: {}, addEventListener: (tipo, fn) => { ouvintes[tipo] = fn; }, querySelector: () => slot };
  bindAssemblyPanelHost(painel, { communityId: "praca", meta: { owner: await contas.getRouteId() } });
  const form = { querySelector: () => null, querySelectorAll: () => [] };
  form.closest = (sel) => (sel === '[data-assembly-form="publish"]' ? form : sel === "[data-assembly-slot]" ? slot : null);
  const FormDataReal = globalThis.FormData;
  t.after(() => { globalThis.FormData = FormDataReal; });
  const campos = { title: "Assembleia da praça", assemblyAgenda: "1. Quadra", eventAt: "2126-12-01T10:00" };
  globalThis.FormData = class { get(nome) { return campos[nome] ?? ""; } };
  const convoca = async () => {
    const antes = toasts.list().length;
    ouvintes.submit({ target: form, preventDefault() {} });
    await waitUntil(() => toasts.list().length > antes);
    return toasts.list().at(-1).text;
  };
  assert.match(await convoca(), /A convocação ficou guardada neste aparelho e vai para outros aparelhos quando algum se conectar/);
  comAparelho(t);
  assert.equal(await convoca(), "Convocação e pauta assinadas e publicadas.");
});

test("com servidor de memória escolhido: o aviso conta que uma cópia também vai para ele; sem internet, não", async (t) => {
  const { chooseMemoryServer } = await import("../client/js/memory-server-choice.js");
  const antes = { ...localStorage };
  t.after(() => { for (const chave of Object.keys(localStorage)) if (!(chave in antes)) localStorage.removeItem(chave); });
  assert.ok(chooseMemoryServer("https://memoria.example"));
  const publica = () => pub.showPublishToast({ success: false, skipped: "arweave-disabled" });
  conexao(t, true);
  const [ligado, semInternet] = avisos(t, () => {
    publica();
    globalThis.navigator.onLine = false;
    publica();
  });
  assert.match(ligado, /guardado neste aparelho.*O app também tenta mandar uma cópia ao servidor de memória que você escolheu\.$/);
  assert.doesNotMatch(semInternet, /servidor/);
});
