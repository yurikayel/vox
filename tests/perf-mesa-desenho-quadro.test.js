/**
 * @file Orçamento de desempenho da Mesa (PERF-01): o `<canvas>` desenha no máximo uma vez por quadro mesmo com vários
 * eventos de ponteiro, e o bitmap do mapa grande é decodificado reduzido (teto de 4096 px no maior lado).
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import * as scene from "../client/js/dungeon/dungeon-scene-actions.js";
import { decodeBitmapCapped } from "../client/js/dungeon/map-image-size.js";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";

/** Cabeçalho PNG mínimo (assinatura + IHDR) com o tamanho dado: o bastante para `readImageSize`. */
function pngHeader(width, height) {
  const b = new Uint8Array(33);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(b.buffer).setUint32(16, width);
  new DataView(b.buffer).setUint32(20, height);
  return b;
}

function mountFakeCanvas(draws) {
  const listeners = {};
  const ctx = new Proxy({}, { get: () => () => {} });
  const canvas = {
    width: 768, height: 576, clientWidth: 768, clientHeight: 576, style: {},
    getContext: () => { draws.count += 1; return ctx; },
    getBoundingClientRect: () => ({ left: 0, top: 0 }),
    addEventListener: (k, fn) => { listeners[k] = fn; },
    removeEventListener: (k) => { delete listeners[k]; },
  };
  const container = { querySelector: (sel) => (sel === "#dungeon-vtt-canvas" ? canvas : null) };
  const state = createDungeonSessionState({ viewerRole: "gm", campaignId: "", syncPeer: null });
  const detach = scene.mountSceneCanvas(container, state, { store: createVttStore(createMemoryVttBackend()) });
  return { listeners, detach };
}

test("PERF-01: dez eventos de zoom no mesmo quadro geram um desenho só", () => {
  const frames = [];
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCancel = globalThis.cancelAnimationFrame;
  globalThis.requestAnimationFrame = (fn) => frames.push(fn);
  globalThis.cancelAnimationFrame = (id) => { frames[id - 1] = () => {}; };
  try {
    const draws = { count: 0 };
    const { listeners, detach } = mountFakeCanvas(draws);
    const inicial = draws.count;
    for (let i = 0; i < 10; i += 1) listeners.wheel({ ctrlKey: true, deltaY: -1, clientX: 10, clientY: 10, preventDefault() {} });
    assert.equal(draws.count, inicial, "nenhum desenho síncrono durante os eventos");
    assert.equal(frames.length, 1, "um único quadro agendado para os dez eventos");
    frames.shift()();
    assert.equal(draws.count, inicial + 1, "um desenho por quadro");
    listeners.wheel({ ctrlKey: true, deltaY: -1, clientX: 10, clientY: 10, preventDefault() {} });
    assert.equal(frames.length, 1, "depois do quadro, um novo evento agenda outro");
    detach();
    frames.forEach((fn) => fn());
    assert.equal(draws.count, inicial + 1, "o desenho agendado antes de desmontar não roda");
  } finally {
    globalThis.requestAnimationFrame = prevRaf;
    globalThis.cancelAnimationFrame = prevCancel;
  }
});

test("PERF-01: mapa maior que 4096 px é decodificado reduzido; menor segue inteiro", async () => {
  const calls = [];
  const prev = globalThis.createImageBitmap;
  globalThis.createImageBitmap = async (_blob, opts) => { calls.push(opts || null); return { close() {} }; };
  try {
    await decodeBitmapCapped(pngHeader(8192, 4096), 4096);
    assert.deepEqual(calls[0], { resizeWidth: 4096, resizeHeight: 2048, resizeQuality: "medium" });
    await decodeBitmapCapped(pngHeader(2048, 8192), 4096);
    assert.deepEqual(calls[1], { resizeWidth: 1024, resizeHeight: 4096, resizeQuality: "medium" });
    await decodeBitmapCapped(pngHeader(4096, 4096), 4096);
    assert.equal(calls[2], null, "no limite não reduz");
    await decodeBitmapCapped(new Uint8Array([1, 2, 3]), 4096);
    assert.equal(calls[3], null, "formato desconhecido não reduz");
  } finally {
    globalThis.createImageBitmap = prev;
  }
});
