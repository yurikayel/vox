/**
 * Restauração de backup da caixa de e-mail: a marca `ownerVia` (da carteira) não viaja nem volta pelo arquivo, e a lápide do
 * arquivo só volta se for desta conta e a assinatura conferir. O arquivo vem de fora; o que não passa fica de fora.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { mockStores } from "./setup.js";
import * as backup from "../client/js/identity/inbox-backup.js";
import * as cacheNode from "../client/js/cache-node.js";
import * as cryptoDm from "../client/js/crypto-dm.js";
import * as localAccount from "../client/js/identity/local-account.js";
import * as keyLock from "../client/js/identity/key-lock.js";
import { decryptVaultRecord } from "../client/js/vault/envelope.js";
import { createPostTombstone } from "../client/js/post-ownership.js";

const SENHA = "senha soberana de teste 2026";
const PAR = "vx_contatodaana001";

/** Apaga o aparelho. */
function wipeDevice() {
  localStorage.clear();
  for (const store of mockStores.values()) store.map?.clear();
  keyLock.__resetKeyLockForTests?.();
}

/**
 * Reescreve o conteúdo de um backup (como um arquivo adulterado ou de outra origem) e o sela de novo.
 * @param {string} text Backup original.
 * @param {(content: object) => void} change Altera o conteúdo.
 * @returns {Promise<string>} Backup novo.
 */
async function forge(text, change) {
  const file = JSON.parse(text);
  const keys = await decryptVaultRecord(file.secrets, SENHA);
  const content = JSON.parse(await cryptoDm.open(file.sealed, keys.privateJwk));
  change(content);
  const { kty, crv, x, y } = keys.privateJwk;
  return JSON.stringify({ ...file, sealed: await cryptoDm.seal({ kty, crv, x, y }, JSON.stringify(content)) });
}

/** Conta com uma conversa e um backup completo ligado. */
async function contaComBackup() {
  wipeDevice();
  const acc = await localAccount.ensureLocalAccount();
  await cacheNode.saveDmMessage({ id: "dm_1", owner: acc.routeId, peerAddress: PAR, from: PAR, to: "carteira-x", text: "oi", ts: Date.now() });
  await backup.enableInboxBackup(SENHA);
  return acc;
}

const dm1 = async () => (await cacheNode.getAllDmMessages()).find((m) => m.id === "dm_1");

test("a conversa readotada pela carteira sai do backup sem a marca e volta sem ela", async () => {
  const acc = await contaComBackup();
  await cacheNode.saveDmMessage({ ...(await dm1()), ownerVia: "carteira" });
  assert.equal((await dm1()).ownerVia, "carteira", "a marca está no aparelho");
  const built = await backup.buildInboxBackup("completo");
  const marcado = await forge(built.text, (c) => assert.equal(c.dms[0].ownerVia, undefined, "o arquivo não leva a marca"));
  wipeDevice();
  await backup.restoreInboxBackup(marcado, SENHA);
  const m = await dm1();
  assert.equal(m.owner, acc.routeId);
  assert.equal(m.ownerVia, undefined);
});

test("arquivo que traz a marca (de outra origem): a conversa volta sem ela", async () => {
  const acc = await contaComBackup();
  const built = await backup.buildInboxBackup("completo");
  const trazendo = await forge(built.text, (c) => { c.dms[0].ownerVia = "carteira"; });
  wipeDevice();
  await backup.restoreInboxBackup(trazendo, SENHA);
  const m = await dm1();
  assert.equal(m.owner, acc.routeId);
  assert.equal(m.ownerVia, undefined, "a marca do arquivo não vale");
});

test("lápide do arquivo: a assinada por esta conta volta", async () => {
  const acc = await contaComBackup();
  const built = await backup.buildInboxBackup("completo");
  const lapide = await createPostTombstone({ id: "t_alvo", author: acc.routeId, ts: 5 });
  const comLapide = await forge(built.text, (c) => { c.tombstones = [lapide]; });
  wipeDevice();
  await backup.restoreInboxBackup(comLapide, SENHA);
  assert.ok(await cacheNode.getTombstone("t_alvo"), "a lápide confere e volta");
});

test("lápide do arquivo: sem assinatura, adulterada ou de outro autor fica de fora", async () => {
  const acc = await contaComBackup();
  const built = await backup.buildInboxBackup("completo");
  const boa = await createPostTombstone({ id: "t_boa", author: acc.routeId, ts: 5 });
  const { sig: _sig, ...semSig } = await createPostTombstone({ id: "t_sem_sig", author: acc.routeId, ts: 5 });
  const adulterada = { ...(await createPostTombstone({ id: "t_adulterada", author: acc.routeId, ts: 5 })), ts: 6 };
  const deOutro = { ...(await createPostTombstone({ id: "t_de_outro", author: acc.routeId, ts: 5 })), author: "vx_outraconta00000000000" };
  const forjado = await forge(built.text, (c) => { c.tombstones = [boa, semSig, adulterada, deOutro, null]; });
  wipeDevice();
  await backup.restoreInboxBackup(forjado, SENHA);
  assert.ok(await cacheNode.getTombstone("t_boa"), "a boa volta");
  for (const id of ["t_sem_sig", "t_adulterada", "t_de_outro"]) {
    assert.equal(await cacheNode.getTombstone(id), null, `${id} fica de fora`);
  }
});

test("lápide de outra conta com assinatura válida (dela) não volta na restauração desta", async () => {
  const acc = await contaComBackup();
  const built = await backup.buildInboxBackup("completo");
  const outra = await localAccount.createAdditionalAccount({ displayName: "Outra" });
  const dela = await createPostTombstone({ id: "t_da_outra", author: outra.routeId, ts: 5 });
  assert.equal(await localAccount.verifyPayload(dela), true, "a assinatura da outra é válida");
  await localAccount.switchActiveAccount(acc.routeId);
  const forjado = await forge(built.text, (c) => { c.tombstones = [dela]; });
  wipeDevice();
  await backup.restoreInboxBackup(forjado, SENHA);
  assert.equal(await cacheNode.getTombstone("t_da_outra"), null);
});

test("guarda de classe: a restauração só grava lápide por `restoreTombstone`, que confere a assinatura", async () => {
  const { readFile } = await import("node:fs/promises");
  const src = await readFile(new URL("../client/js/identity/inbox-backup.js", import.meta.url), "utf8");
  const chamadas = src.match(/saveTombstone\(/g) || [];
  assert.equal(chamadas.length, 1, "uma única gravação de lápide na restauração");
  const corpo = src.slice(src.indexOf("async function restoreTombstone"));
  assert.match(corpo.slice(0, corpo.indexOf("\n}\n")), /verifyPayload\(t\)[\s\S]*saveTombstone\(t\)/, "confere antes de gravar");
});
