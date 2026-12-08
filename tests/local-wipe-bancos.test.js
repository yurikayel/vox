/**
 * @file P0: "Apagar chaves deste navegador" apaga todo banco IndexedDB do cliente, inclusive o da Mesa
 * (`vox-vtt-db-v1`: campanhas, notas e rolagens do Mestre, fichas). Teste de classe: todo banco aberto no `client/js` está em
 * `DEVICE_DATABASES` (ou numa lista explícita de "fica"), então um banco novo esquecido reprova aqui. E a conexão da Mesa se
 * solta quando o navegador pede para apagar o banco, para a limpeza não ficar presa na própria Mesa.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DEVICE_DATABASES, LOCAL_WIPE_NOTICE, dropDatabases } from "../client/js/identity/local-wipe.js";
import { createIdbVttBackend } from "../client/js/dungeon/vtt-store.js";
import * as nomes from "../client/js/shared/device-databases.js";

const clientJs = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "client", "js");

/** Bancos que o app abre e que de propósito NÃO saem na limpeza (vazio: nada fica). */
const BANCOS_QUE_FICAM = [];

/** Lista os `.js` de `dir`, recursivamente. */
function arquivosJs(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return arquivosJs(full);
    return e.name.endsWith(".js") ? [full] : [];
  });
}

/** Nomes de banco IndexedDB declarados no cliente: `*DB_NAME = "..."` e `indexedDB.open("...")`. */
function bancosAbertosNoCliente() {
  const achados = new Map();
  const padroes = [/\b[A-Z_]*DB_NAME\s*=\s*["']([^"']+)["']/g, /\b(?:indexedDB|idb)\.open\(\s*["']([^"']+)["']/g];
  for (const file of arquivosJs(clientJs)) {
    const fonte = fs.readFileSync(file, "utf8");
    for (const re of padroes) for (const m of fonte.matchAll(re)) achados.set(m[1], path.relative(clientJs, file).replace(/\\/g, "/"));
  }
  return achados;
}

test("todo banco IndexedDB aberto no cliente sai na limpeza (ou está na lista explícita de 'fica')", () => {
  const abertos = bancosAbertosNoCliente();
  assert.ok(abertos.size >= 3, `a varredura achou os bancos do cliente (${[...abertos.keys()].join(", ")})`);
  for (const [nome, onde] of abertos) {
    assert.ok(DEVICE_DATABASES.includes(nome) || BANCOS_QUE_FICAM.includes(nome), `o banco "${nome}" (aberto em ${onde}) não sai na limpeza: ponha em DEVICE_DATABASES`);
  }
});

test("o banco da Mesa (vox-vtt-db-v1) sai na limpeza, pelo nome compartilhado e sem string duplicada", () => {
  assert.equal(nomes.VTT_DB_NAME, "vox-vtt-db-v1");
  assert.ok(DEVICE_DATABASES.includes("vox-vtt-db-v1"));
});

test("o aviso da limpeza diz que a Mesa também some (quem confirma sabe o que perde)", () => {
  assert.match(LOCAL_WIPE_NOTICE, /campanhas, notas e rolagens da Mesa/);
  assert.match(LOCAL_WIPE_NOTICE, /^Apaga as chaves da sua conta DESTE navegador/);
});

test("dropDatabases pede a remoção de cada banco do aparelho, o da Mesa incluído", async () => {
  const pedidos = [];
  const original = Object.getOwnPropertyDescriptor(globalThis, "indexedDB");
  Object.defineProperty(globalThis, "indexedDB", {
    configurable: true,
    value: { deleteDatabase(nome) { pedidos.push(nome); const req = {}; queueMicrotask(() => req.onsuccess?.()); return req; } },
  });
  try {
    const falhas = await dropDatabases();
    assert.deepEqual(falhas, [], "todos apagados");
    assert.ok(pedidos.includes("vox-vtt-db-v1"), `a Mesa foi pedida (${pedidos.join(", ")})`);
    assert.deepEqual([...pedidos].sort(), [...DEVICE_DATABASES].sort());
  } finally {
    if (original) Object.defineProperty(globalThis, "indexedDB", original);
    else delete globalThis.indexedDB;
  }
});

/** IndexedDB falso mínimo: `open` entrega um banco que lê `[]` e guarda quantos foram abertos e se foram fechados. */
function idbFalso() {
  const abertos = [];
  const abre = () => {
    const req = {};
    queueMicrotask(() => {
      const db = {
        fechado: false,
        close() { db.fechado = true; },
        transaction() {
          const tx = {};
          tx.objectStore = () => ({
            getAll() {
              const r = { result: [] };
              queueMicrotask(() => { r.onsuccess?.(); queueMicrotask(() => tx.oncomplete?.()); });
              return r;
            },
          });
          return tx;
        },
      };
      abertos.push(db);
      req.result = db;
      req.onsuccess();
    });
    return req;
  };
  return { open: abre, abertos };
}

test("a conexão da Mesa se solta quando o navegador pede para apagar o banco, e a próxima leitura reabre", async () => {
  const idb = idbFalso();
  const backend = createIdbVttBackend(idb);
  await backend.getAll("campaigns");
  assert.equal(idb.abertos.length, 1);
  assert.equal(typeof idb.abertos[0].onversionchange, "function", "a Mesa trata o pedido de apagar/atualizar o banco");
  idb.abertos[0].onversionchange();
  assert.equal(idb.abertos[0].fechado, true, "a conexão foi fechada: o apagamento não fica bloqueado pela própria Mesa");
  await backend.getAll("campaigns");
  assert.equal(idb.abertos.length, 2, "a leitura seguinte abre uma conexão nova");
});
