/**
 * @file Sair do subVersus desmonta a tela da Mesa: entrar pela rota `#/dungeon/mesa/...`, abrir a lente 3D e voltar à
 * Praça pelo roteador real (`routeImpl`) tem de cancelar os quadros pendentes, devolver o contexto WebGL2 e fechar os
 * bitmaps decodificados. Trocar de tela dentro do subVersus desmonta a tela e guarda os bitmaps; voltar redesenha a
 * mesa. O par que não é o do Mestre (aqui, um par falso) segue aberto na Praça, e o redesenho pela sincronia não toca a
 * tela que saiu; o par do Mestre fecha com o aviso de saída (`tests/mesa-presenca-mestre.test.js`).
 * Sair no meio do carregamento dos retratos para o laço: nada volta ao cache compartilhado e o bitmap que terminava de
 * decodificar é fechado.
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

/** GL falso: conta quantas vezes a extensão de perder o contexto foi usada. */
function fakeGl() {
  const lost = { count: 0 };
  const gl = new Proxy({}, {
    get: (_t, k) => (k === "getExtension" ? (name) => (name === "WEBGL_lose_context" ? { loseContext: () => { lost.count += 1; } } : null) : () => true),
  });
  return { gl, lost };
}

/** Contêiner `#dungeon-host` falso com o canvas 2D do mapa e um canvas GL para a lente; `html` conta os redesenhos. */
function fakeDungeonHost(gl) {
  const handlers = {};
  const glCanvas = { dataset: {}, style: {}, width: 800, height: 500, parentNode: null, removed: false, listeners: {}, getContext: () => gl, setAttribute() {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 500 }), addEventListener(k, fn) { this.listeners[k] = fn; }, removeEventListener() {}, remove() { this.removed = true; } };
  const createElement = (tag) => (tag === "div" ? { dataset: {}, style: {}, setAttribute() {}, remove() {} } : glCanvas);
  const parent = { style: {}, appendChild: (el) => { el.parentNode = parent; }, querySelector: () => null };
  const base = { id: "dungeon-vtt-canvas", width: 800, height: 500, style: {}, getContext: () => null, addEventListener() {}, removeEventListener() {}, setAttribute() {}, parentNode: parent, ownerDocument: { createElement } };
  const host = { handlers, glCanvas, redraws: 0 };
  let html = "";
  host.container = { dataset: {}, ownerDocument: base.ownerDocument, addEventListener: (t, fn) => { handlers[t] = fn; },
    get innerHTML() { return html; }, set innerHTML(v) { html = v; host.redraws += 1; },
    querySelector: (sel) => (sel === "#dungeon-vtt-canvas" ? base : null), querySelectorAll: () => [] };
  return host;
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
const { getDungeonSession, createDungeonSessionState } = await import("../client/js/dungeon/dungeon-state.js");
const { loadTokenAvatars, sharedAvatarCache } = await import("../client/js/dungeon/canvas-token-layers.js");
const { leaveDungeonArea, mountSceneCanvas } = await import("../client/js/dungeon/dungeon-scene-actions.js");
const { createCampaign } = await import("../client/js/dungeon/vtt-schema.js");
const { createDefaultScene } = await import("../client/js/dungeon/vtt-scene-schema.js");
const { wireDungeonView } = await import("../client/js/dungeon/dungeon-controller.js");
const { createMemoryVttBackend, createVttStore } = await import("../client/js/dungeon/vtt-store.js");

async function go(hash) {
  globalThis.location.hash = hash;
  await routeImpl();
}

/** Entra na Mesa pela rota e espera a tela montar e ler o que estava gravado. */
async function enterMesa() {
  await go("#/dungeon/mesa/vila-nova");
  const mesa = mounts.at(-1);
  assert.ok(await waitUntil(() => mesa.container.dataset.dungeonWired === "1"), "a Mesa montou");
  assert.ok(await waitUntil(() => getDungeonSession().persistenceReady), "a Mesa leu o que estava gravado");
  return mesa;
}

/** Abre a lente 3D na Mesa montada (com uma cena de um andar), com o GL espião, e espera a lente se ligar. */
async function openDiorama(mount, gl, session) {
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

/** Retrato decodificado espião no cache compartilhado; devolve o contador de fechamentos. */
function cacheAvatar() {
  const avatar = { closed: 0 };
  sharedAvatarCache().set("retrato-teste", { close: () => { avatar.closed += 1; } });
  return avatar;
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

test("sair do subVersus para a Praça cancela os quadros, devolve o WebGL2 e fecha os retratos; a sincronia segue aberta", async () => {
  const mesa = await enterMesa();
  const session = getDungeonSession();
  const { gl, lost } = fakeGl();
  await openDiorama(mesa, gl, session);
  const peer = fakePeer();
  session.syncPeer = peer;
  const avatar = cacheAvatar();
  const mesaFrames = [...frames.pending];
  assert.ok(mesaFrames.length > 0, "a Mesa tem quadro pedido (o canvas foi observado)");

  await go("#/");

  assert.deepEqual(mesaFrames.filter((id) => frames.pending.has(id)), [], "nenhum quadro da Mesa fica pendente");
  assert.equal(lost.count, 1, "o contexto WebGL2 da lente volta ao navegador");
  assert.equal(mesa.glCanvas.removed, true, "o canvas GL sai do DOM");
  assert.equal(avatar.closed, 1, "os retratos decodificados são fechados");
  assert.equal(sharedAvatarCache().size, 0, "o cache de retratos fica vazio");
  assert.equal(peer.closed, 0, "a sincronia da mesa não fecha (como antes)");
  assert.equal(session.syncPeer, peer, "a sessão segue com o par");
  session.syncPeer = null;
});

test("na Praça, o redesenho pela sincronia não remonta a Mesa que saiu", async () => {
  const mesa = await enterMesa();
  const session = getDungeonSession();
  await go("#/");
  const redraws = mesa.redraws;
  const framesBefore = frames.next;
  session._onSyncUpdate?.();
  assert.equal(session._onSyncUpdate ?? null, null, "a tela que saiu desliga o seu redesenho pela sincronia");
  assert.equal(mesa.redraws, redraws, "o contêiner que saiu não é redesenhado");
  assert.equal(frames.next, framesBefore, "nenhum quadro novo é pedido");
});

test("trocar de tela dentro do subVersus desmonta a tela, mas guarda os retratos e a sincronia", async () => {
  await enterMesa();
  const session = getDungeonSession();
  const peer = fakePeer();
  session.syncPeer = peer;
  const avatar = cacheAvatar();
  const mesaFrames = [...frames.pending];

  await go("#/dungeon/ficha/lyra");

  assert.deepEqual(mesaFrames.filter((id) => frames.pending.has(id)), [], "os quadros da Mesa foram cancelados");
  assert.equal(avatar.closed, 0, "os retratos ficam para a próxima tela do subVersus");
  assert.equal(peer.closed, 0, "a sincronia segue aberta");
  await go("#/");
  assert.equal(avatar.closed, 1, "fecha quando a pessoa sai do subVersus");
  assert.equal(peer.closed, 0, "a sincronia continua como antes");
  session.syncPeer = null;
});

test("sair do subVersus fecha o bitmap do mapa; voltar à mesa redesenha a tela", async () => {
  // Import dentro do teste: o cache do mapa muda de módulo, e os outros testes do arquivo seguem rodando contra a base.
  const { resolveMapBitmap } = await import("../client/js/dungeon/map-image-size.js");
  await enterMesa();
  const prev = globalThis.createImageBitmap;
  const map = { closed: 0 };
  globalThis.createImageBitmap = async () => ({ close: () => { map.closed += 1; } });
  try {
    assert.ok(await resolveMapBitmap({ activeFloorZ: 0, floors: [{ z: 0, mapBlobHash: "mapa-da-mesa" }] }, { getBlob: async () => new Uint8Array([1, 2, 3]) }));
  } finally {
    globalThis.createImageBitmap = prev;
  }
  await go("#/");
  assert.ok(await waitUntil(() => map.closed === 1), "o bitmap do mapa é fechado");

  const framesBefore = frames.next;
  const volta = await enterMesa();
  assert.ok(frames.next > framesBefore, "o canvas da mesa nova pede quadro");
  const redraws = volta.redraws;
  getDungeonSession()._onSyncUpdate();
  assert.equal(volta.redraws, redraws + 1, "a sincronia redesenha a mesa nova");
});

test("tarefa que assenta depois da desmontagem não remonta canvas, lente nem quadro", async () => {
  const { container } = fakeDungeonHost(fakeGl().gl);
  const { store, open } = gatedStore();
  const state = createDungeonSessionState();
  const unmount = wireDungeonView(container, { screen: "mesa", tableId: "mesa-lenta", state, store });
  unmount();
  const html = container.innerHTML;
  const framesBefore = frames.next;
  open(); // a leitura do disco assenta depois da saída
  assert.ok(await waitUntil(() => state.persistenceReady), "a tarefa assentou");
  assert.equal(container.innerHTML, html, "o contêiner que saiu não é redesenhado");
  assert.equal(frames.next, framesBefore, "nenhum quadro novo é pedido");
});

test("ir à mesa e à Praça antes de a mesa carregar não monta a Mesa por cima da Praça", async () => {
  await go("#/");
  const before = mounts.length;
  globalThis.location.hash = "#/dungeon/mesa/vila-nova";
  const mesa = routeImpl();
  globalThis.location.hash = "#/";
  const praca = routeImpl();
  await Promise.all([mesa, praca]);
  const wired = mounts.slice(before).filter((m) => m.container.dataset.dungeonWired);
  assert.deepEqual(wired, [], "a rota deixada não monta a Mesa");
});

/** Store lento: cada `getBlob` fica pendente até o teste soltar aquele hash com `release`; `drain` solta tudo, inclusive o que vier. */
function slowAvatarStore() {
  const reads = [];
  const gates = new Map();
  let open = false;
  const bytes = () => new Uint8Array([1, 2, 3]);
  const getBlob = (hash) => { reads.push(hash); return open ? Promise.resolve(bytes()) : new Promise((resolve) => gates.set(hash, resolve)); };
  const release = (hash) => gates.get(hash)(bytes());
  const drain = () => { open = true; for (const resolve of gates.values()) resolve(bytes()); };
  return { reads, store: { getBlob }, release, drain };
}

/** Cena com três tokens de retratos distintos. */
function sceneWithAvatars() {
  const scene = createDefaultScene("local");
  scene.tokens = ["r1", "r2", "r3"].map((h, i) => ({ tokenId: `t${i}`, floorZ: scene.activeFloorZ, x: i, y: 0, avatarBlobHash: h }));
  return scene;
}

/** Troca `createImageBitmap` por um espião; devolve os bitmaps decodificados e quem desfaz a troca. */
function spyBitmaps() {
  const prev = globalThis.createImageBitmap;
  const made = [];
  globalThis.createImageBitmap = async () => { const bmp = { closed: 0, close() { bmp.closed += 1; } }; made.push(bmp); return bmp; };
  return { made, restore: () => { globalThis.createImageBitmap = prev; } };
}

test("sair do subVersus no meio do carregamento dos retratos para o laço e não deixa bitmap aberto no cache", async () => {
  leaveDungeonArea();
  const { reads, store, release, drain } = slowAvatarStore();
  const bitmaps = spyBitmaps();
  try {
    const stop = new AbortController();
    const job = loadTokenAvatars(sceneWithAvatars(), store, sharedAvatarCache(), stop.signal);
    release("r1");
    assert.ok(await waitUntil(() => reads.length === 2), "o 1º retrato carregou e o 2º está sendo lido");
    stop.abort();
    leaveDungeonArea();
    drain();
    assert.equal(await job, 1, "só o retrato de antes da saída conta");
    assert.deepEqual(reads, ["r1", "r2"], "nada mais é lido depois da saída");
    assert.equal(sharedAvatarCache().size, 0, "o cache compartilhado fica vazio na Praça");
    assert.deepEqual(bitmaps.made.map((b) => b.closed), [1], "todo bitmap decodificado foi fechado");
  } finally { bitmaps.restore(); }
});

test("o retrato que termina de decodificar depois da saída é fechado, não guardado", async () => {
  leaveDungeonArea();
  const store = { getBlob: async () => new Uint8Array([1]) };
  const stop = new AbortController();
  const prev = globalThis.createImageBitmap;
  const late = { closed: 0, close() { late.closed += 1; } };
  globalThis.createImageBitmap = async () => { stop.abort(); return late; }; // a saída chega durante a decodificação
  try {
    assert.equal(await loadTokenAvatars(sceneWithAvatars(), store, sharedAvatarCache(), stop.signal), 0);
  } finally { globalThis.createImageBitmap = prev; }
  assert.equal(late.closed, 1, "o bitmap recém-decodificado é fechado");
  assert.equal(sharedAvatarCache().size, 0, "nada entra no cache");
});

test("desmontar o canvas da Mesa para o carregamento dos retratos em curso", async () => {
  leaveDungeonArea();
  const { container } = fakeDungeonHost(fakeGl().gl);
  const { reads, store, drain } = slowAvatarStore();
  const bitmaps = spyBitmaps();
  const Real = globalThis.AbortController;
  const ctrls = [];
  globalThis.AbortController = class extends Real { constructor() { super(); ctrls.push(this); } };
  try {
    const state = createDungeonSessionState();
    state.scene = sceneWithAvatars();
    const detach = mountSceneCanvas(container, state, { store });
    assert.ok(await waitUntil(() => reads.length === 1), "o carregamento começou");
    detach();
    leaveDungeonArea();
    assert.equal(ctrls.length, 1, "a montagem criou um sinal de parada");
    assert.equal(ctrls[0].signal.aborted, true, "a desmontagem aborta o carregamento");
  } finally {
    drain();
    globalThis.AbortController = Real;
    bitmaps.restore();
  }
});
