/**
 * @file P1-10 — `loadOrCreateDeviceKey` não pode criar duas chaves de aparelho em abas concorrentes.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mockStores } from "./setup.js";
import * as keystore from "../client/js/identity/keystore.js";

const DEVICE_KEY_ID = "device-key-v1";
const storeMap = () => mockStores.get("vox-keystore")?.map;

test.beforeEach(() => {
  keystore.closeKeystore();
  storeMap()?.clear();
});

test("duas abas sem trava de teste: uma só chave de aparelho, as duas usam a mesma", async () => {
  const tabA = keystore.getDeviceKey();
  keystore.closeKeystore(); // esquece o cache em memória: a "segunda aba" começa do zero
  const tabB = keystore.getDeviceKey();
  const [a, b] = await Promise.all([tabA, tabB]);
  assert.ok(a && b);
  assert.equal(a, b, "as duas abas leem a mesma chave");
  assert.equal(storeMap().get(DEVICE_KEY_ID).key, a, "e é a que ficou gravada");
});

test("outra aba grava a chave durante a geração: a vencedora é relida, sem sobrescrever", async () => {
  const winner = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  const realGenerate = crypto.subtle.generateKey.bind(crypto.subtle);
  crypto.subtle.generateKey = async (...args) => {
    const own = await realGenerate(...args);
    storeMap().set(DEVICE_KEY_ID, { id: DEVICE_KEY_ID, key: winner, createdAt: 1 });
    return own;
  };
  try {
    const got = await keystore.getDeviceKey();
    assert.equal(got, winner);
    assert.equal(storeMap().get(DEVICE_KEY_ID).key, winner);
  } finally {
    crypto.subtle.generateKey = realGenerate;
  }
});

test("a criação pede Web Lock exclusivo", async () => {
  const seen = [];
  const orig = navigator.locks.request.bind(navigator.locks);
  navigator.locks.request = (name, opts, cb) => {
    seen.push([name, opts?.mode]);
    return orig(name, opts, cb);
  };
  try {
    await keystore.getDeviceKey();
    assert.deepEqual(seen.find(([n]) => n === keystore.DEVICE_KEY_LOCK), [keystore.DEVICE_KEY_LOCK, "exclusive"]);
  } finally {
    navigator.locks.request = orig;
  }
});

test("guarda de classe: só `storeKey` usa `store.put` no keystore (chave do aparelho nunca sobrescreve)", () => {
  const src = readFileSync(new URL("../client/js/identity/keystore.js", import.meta.url), "utf8");
  const puts = src.match(/store\.put\(/g) || [];
  assert.equal(puts.length, 1, "um único `store.put`, dentro de storeKey");
  const body = src.slice(src.indexOf("async function loadOrCreateDeviceKey"));
  const fn = body.slice(0, body.indexOf("\n}\n"));
  assert.match(fn, /withWebLock/);
  assert.doesNotMatch(fn, /storeKey|\.put\(/);
});
