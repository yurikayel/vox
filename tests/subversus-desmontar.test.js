/**
 * @file Sair do subVersus desmonta a Mesa: entrar pela rota `#/dungeon/mesa/...`, abrir a lente 3D e voltar à Praça
 * pelo roteador real (`routeImpl`) tem de cancelar os quadros pendentes, devolver o contexto WebGL2, fechar os bitmaps
 * decodificados e a sincronia da mesa. Trocar de tela dentro do subVersus desmonta a tela, mas mantém a sincronia.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { waitUntil } from "./helpers/wait-until.js";

/** Quadros pedidos e ainda não cancelados (o relógio falso nunca os dispara sozinho). */
const frames = { next: 0, pending: new Set() };
globalThis.requestAnimationFrame = () => { frames.next += 1; frames.pending.add(frames.next); return frames.next; };
globalThis.cancelAnimationFrame = (id) => { frames.pending.delete(id); };
/** `ResizeObserver` que avisa na hora: o canvas da Mesa pede um quadro ao ser observado. */
globalThis.ResizeObserver = class { constructor(cb) { this.cb = cb; } observe() { this.cb([]); } disconnect() {} };

/** GL falso: conta quem pediu a extensão de perder o contexto e quantas vezes ela foi usada. */
function fakeGl() {
  const lost = { count: 0 };
  const gl = new Proxy({}, {
    get: (_t, k) => (k === "getExtension" ? (name) => (name === "WEBGL_lose_context" ? { loseContext: () => { lost.count += 1; } } : null) : () => true),
  });
  return { gl, lost };
}

/** Contêiner `#dungeon-host` falso com o canvas 2D do mapa e um canvas GL para a lente. */
function fakeDungeonHost(gl) {
  const handlers = {};
  const glCanvas = { dataset: {}, style: {}, width: 800, height: 500, parentNode: null, removed: false, listeners: {}, getContext: () => gl, setAttribute() {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 500 }), addEventListener(k, fn) { this.listeners[k] = fn; }, removeEventListener() {}, remove() { this.removed = true; } };
  const createElement = (tag) => (tag === "div" ? { dataset: {}, style: {}, setAttribute() {}, remove() {} } : glCanvas);
  const parent = { style: {}, appendChild: (el) => { el.parentNode = parent; }, querySelector: () => null };
  const base = { id: "dungeon-vtt-canvas", width: 800, height: 500, style: {}, getContext: () => null, addEventListener() {}, removeEventListener() {}, setAttribute() {}, parentNode: parent, ownerDocument: { createElement } };
  const container = { dataset: {}, innerHTML: "", ownerDocument: base.ownerDocument, addEventListener: (t, fn) => { handlers[t] = fn; },
    querySelector: (sel) => (sel === "#dungeon-vtt-canvas" ? base : null), querySelectorAll: () => [] };
  return { container, handlers, glCanvas };
}

function plainEl(tag) {
  return { tagName: tag.toUpperCase(), id: "", innerHTML: "", style: {}, dataset: {}, children: [], setAttribute() {}, getAttribute: () => null, hasAttribute: () => false,
    appendChild(c) { this.children.push(c); return c; }, querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, removeEventListener() {}, remove() {}, focus() {} };
}

/** Documento falso: cada `innerHTML` no `#app-root` monta um `#dungeon-host` novo (com o seu GL). */
function installDocument() {
  const mounts = [];
  const appRoot = plainEl("div");
  let html = "";
  Object.defineProperty(appRoot, "innerHTML", { get: () => html, set: (v) => { html = v; mounts.push(fakeDungeonHost(fakeGl().gl)); } });
  appRoot.querySelector = (sel) => (sel === "#dungeon-host" ? mounts.at(-1)?.container ?? null : null);
  const appMain = plainEl("main");
  globalThis.document = { body: plainEl("body"), head: null, createElement: plainEl, getElementById: (id) => ({ "app-root": appRoot, "app-main": appMain })[id] ?? null,
    querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, removeEventListener() {} };
  return mounts;
}

const mounts = installDocument();
const { CANTINA_STORAGE_KEY } = await import("../client/js/app/cantina-gate.js");
const { routeImpl } = await import("../client/js/app/route.js");
const { getDungeonSession } = await import("../client/js/dungeon/dungeon-state.js");
const { sharedAvatarCache } = await import("../client/js/dungeon/canvas-token-layers.js");
const { createCampaign } = await import("../client/js/dungeon/vtt-schema.js");
const { createDefaultScene } = await import("../client/js/dungeon/vtt-scene-schema.js");
const { resolveMapBitmap } = await import("../client/js/dungeon/map-image-size.js");
const { createDungeonSessionState } = await import("../client/js/dungeon/dungeon-state.js");
const { wireDungeonView } = await import("../client/js/dungeon/dungeon-controller.js");
const { createMemoryVttBackend, createVttStore } = await import("../client/js/dungeon/vtt-store.js");
const { generateRoomKey, generateVttKeypair } = await import("../client/js/dungeon/vtt-sync-codec.js");

async function go(hash) {
  globalThis.location.hash = hash;
  await routeImpl();
}

/** Abre a lente 3D na Mesa montada (com uma cena de um andar), com o GL espião, e espera a lente se ligar. */
async function openDiorama(mount, gl, session) {
  assert.ok(await waitUntil(() => session.persistenceReady), "a Mesa leu o que estava gravado");
  const scene = createDefaultScene("local");
  session.campaignDoc = createCampaign({ title: "T", scenesById: { [scene.sceneId]: scene }, activeSceneId: scene.sceneId });
  mount.glCanvas.getContext = () => gl;
  const btn = { dataset: { dungeon: "diorama-mode", mode: "3d" } };
  btn.closest = () => btn;
  await mount.handlers.click({ target: btn });
  assert.ok(await waitUntil(() => mount.glCanvas.listeners.click), "a lente 3D ligou o canvas GL");
}

/** Sincronia falsa da mesa: conta os fechamentos. */
function fakePeer() {
  const peer = { closed: 0, close() { peer.closed += 1; }, dispatchOp: async () => ({}) };
  return peer;
}

/** Põe no cache o bitmap do mapa ativo, com `createImageBitmap` espião; devolve o contador de fechamentos. */
async function cacheMapBitmap() {
  const prev = globalThis.createImageBitmap;
  const map = { closed: 0 };
  globalThis.createImageBitmap = async () => ({ close: () => { map.closed += 1; } });
  try {
    assert.ok(await resolveMapBitmap({ activeFloorZ: 0, floors: [{ z: 0, mapBlobHash: "mapa-da-mesa" }] }, { getBlob: async () => new Uint8Array([1, 2, 3]) }));
  } finally {
    globalThis.createImageBitmap = prev;
  }
  return map;
}

/** Store em memória cujas leituras esperam `open()`: a tarefa de abrir a mesa fica pendente até o teste soltar. */
function gatedStore() {
  const real = createVttStore(createMemoryVttBackend());
  let open;
  const gate = new Promise((resolve) => { open = resolve; });
  const store = new Proxy(real, { get: (t, k) => (typeof t[k] === "function" ? async (...args) => { await gate; return t[k](...args); } : t[k]) });
  return { store, open };
}

/** A Praça cria a conta local na 1ª visita; entrar por ela antes evita que a troca de conta feche a sessão da Mesa. */
test.before(async () => {
  localStorage.setItem(CANTINA_STORAGE_KEY, "true");
  await go("#/");
});

test("sair do subVersus para a Praça cancela os quadros, devolve o WebGL2, fecha os bitmaps e a sincronia", async () => {
  await go("#/dungeon/mesa/vila-nova");
  const mesa = mounts.at(-1);
  assert.ok(await waitUntil(() => mesa.container.dataset.dungeonWired), "a Mesa montou");
  const session = getDungeonSession();
  const { gl, lost } = fakeGl();
  await openDiorama(mesa, gl, session);
  const peer = fakePeer();
  session.syncPeer = peer;
  let avatarClosed = false;
  sharedAvatarCache().set("retrato-teste", { close: () => { avatarClosed = true; } });
  const map = await cacheMapBitmap();
  let fairplayClosed = 0;
  session.fairplayDriver = { close: () => { fairplayClosed += 1; } };
  const mesaFrames = [...frames.pending];
  assert.ok(mesaFrames.length > 0, "a Mesa tem quadro pedido (o canvas foi observado)");

  await go("#/");

  assert.ok(await waitUntil(() => map.closed === 1), "o bitmap do mapa é fechado");
  assert.equal(fairplayClosed, 1, "o condutor Fairplay fecha");
  assert.equal(session.fairplayDriver, null);

  assert.deepEqual(mesaFrames.filter((id) => frames.pending.has(id)), [], "nenhum quadro da Mesa fica pendente");
  assert.equal(lost.count, 1, "o contexto WebGL2 da lente volta ao navegador");
  assert.equal(mesa.glCanvas.removed, true, "o canvas GL sai do DOM");
  assert.equal(avatarClosed, true, "os retratos decodificados são fechados");
  assert.equal(peer.closed, 1, "a sincronia da mesa fecha");
  assert.equal(session.syncPeer, null, "a sessão não segura o par fechado");
});

test("trocar de tela dentro do subVersus desmonta a tela, mas mantém a sincronia", async () => {
  await go("#/dungeon/mesa/vila-nova");
  const mesa = mounts.at(-1);
  assert.ok(await waitUntil(() => mesa.container.dataset.dungeonWired), "a Mesa montou");
  const peer = fakePeer();
  const session = getDungeonSession();
  session.syncPeer = peer;
  const mesaFrames = [...frames.pending];

  await go("#/dungeon/ficha/lyra");

  assert.deepEqual(mesaFrames.filter((id) => frames.pending.has(id)), [], "os quadros da Mesa foram cancelados");
  assert.equal(peer.closed, 0, "a sincronia segue aberta entre telas do subVersus");
  assert.equal(session.syncPeer, peer);
  await go("#/");
  assert.equal(peer.closed, 1, "fecha quando a pessoa sai do subVersus");
});

test("tarefa que assenta depois da desmontagem não remonta canvas, lente nem quadro", async () => {
  // Import dentro do teste: o módulo é novo, e os outros testes do arquivo seguem rodando contra a base (vermelho na base).
  const { CANVAS_DETACHERS } = await import("../client/js/dungeon/dungeon-lifecycle.js");
  const { container } = fakeDungeonHost(fakeGl().gl);
  let wired = "";
  let reads = 0;
  Object.defineProperty(container.dataset, "dungeonWired", { get: () => { reads += 1; return wired; }, set: (v) => { wired = v; }, enumerable: true });
  const { store, open } = gatedStore();
  const unmount = wireDungeonView(container, { screen: "mesa", tableId: "mesa-lenta", state: createDungeonSessionState(), store });
  assert.ok(CANVAS_DETACHERS.has(container), "a Mesa montou o canvas");
  unmount();
  const html = container.innerHTML;
  const framesBefore = frames.next;
  reads = 0;
  open(); // a leitura do disco assenta depois da saída
  assert.ok(await waitUntil(() => reads > 0 || container.innerHTML !== html), "a tarefa assentou e chegou ao redesenho");
  assert.equal(container.innerHTML, html, "o contêiner que saiu não é redesenhado");
  assert.equal(CANVAS_DETACHERS.has(container), false, "o canvas não volta a ser ligado");
  assert.equal(frames.next, framesBefore, "nenhum quadro novo é pedido");
});

test("ir à mesa e à Praça antes de a mesa carregar não deixa sincronia ligada", async () => {
  await go("#/dungeon/mesa/vila-nova");
  const session = getDungeonSession();
  assert.ok(await waitUntil(() => session.persistenceReady), "a Mesa leu o que estava gravado");
  await go("#/");
  const tableId = "mesa-concorrente"; // mesa do Mestre fechada na saída: a volta a religaria
  Object.assign(session, { campaignId: tableId, vttKeypair: await generateVttKeypair({ extractable: false }), roomKey: generateRoomKey(), syncPausedTable: tableId, syncPeer: null });
  globalThis.location.hash = `#/dungeon/mesa/${tableId}`;
  const mesa = routeImpl();
  globalThis.location.hash = "#/";
  const praca = routeImpl();
  await Promise.all([mesa, praca]);
  // Se a rota velha montasse a Mesa, ela consumiria a pausa e abriria o par: espera essa abertura, se começou.
  assert.ok(await waitUntil(() => session.syncPausedTable || session.syncPeer), "a abertura, se houve, assentou");
  assert.equal(session.syncPeer, null, "nenhum par fica ligado na Praça");
  assert.equal(session._hostLockRelease ?? null, null, "nenhuma trava de anfitrião fica presa");
});
