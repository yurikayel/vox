/**
 * @file Sem internet, o app diz só o que fez: o aviso de publicação não promete rede, a falha de carga de um módulo sai em
 * português, e a comunidade abre com o que há no aparelho enquanto o servidor não responde. Telas: `offline-honesto-telas.test.js`.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { installFakeDocument, captureToasts } from "./helpers/cov-t4-dom.mjs";
import { drainMicrotasks } from "./helpers/wait-until.js";

const pub = await import("../client/js/app/inline-composer-publish.js");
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

test("publicar com internet: o texto de sempre", (t) => {
  conexao(t, true);
  assert.deepEqual(avisos(t, () => pub.showPublishToast({ success: false, skipped: "arweave-disabled" })), ["Post publicado na rede de seguidores!"]);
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
