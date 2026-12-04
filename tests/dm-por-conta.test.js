/**
 * @file As DMs têm conta dona. Com duas contas no mesmo aparelho, a conta B não vê nem responde as conversas da A, o backup
 * da B não leva as DMs da A, a boas-vindas e o "lido até" são de cada conta, e as DMs antigas (sem dono) são atribuídas sem
 * mostrar a conversa de uma pessoa a outra: com uma só conta são dela; com várias, só as que citam exatamente uma conta; o
 * resto fica guardado e oculto para todas.
 */
import "./setup.js";
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { mockStores } from "./setup.js";
import * as cacheNode from "../client/js/cache-node.js";
import * as cryptoDm from "../client/js/crypto-dm.js";
import * as dmMsg from "../client/js/dm-messenger.js";
import * as keyLock from "../client/js/identity/key-lock.js";
import * as localAccount from "../client/js/identity/local-account.js";
import * as backup from "../client/js/identity/inbox-backup.js";
import * as welcome from "../client/js/vox-welcome-profile.js";
import { decryptVaultRecord } from "../client/js/vault/envelope.js";
import { ingestVerified as ingestDecryptedEnvelope } from "./helpers/dm-auth.js";

// Liga a conta ao dono das DMs. Módulo novo: na base ele não existe, e o teste cai por asserção, não por erro de importação.
await import("../client/js/identity/dm-owner-source.js").catch(() => null);

const SENHA = "senha soberana de teste 2026";
const X = "vx_amigo_externo_x";
const WALLET = "carteira_do_aparelho_abcdefghijklmnopqrstuvwxyz0123456";

/** Aparelho zerado (contas, DMs e chaves travadas). */
function wipeDevice() {
  localStorage.clear();
  for (const store of mockStores.values()) store.map?.clear();
  keyLock.__resetKeyLockForTests?.();
}

/** Duas contas no aparelho; a B fica ativa. */
async function duasContas() {
  wipeDevice();
  const a = (await localAccount.ensureLocalAccount()).routeId;
  const b = (await localAccount.createAdditionalAccount({ displayName: "B" })).routeId;
  return { a, b };
}

/** Guarda uma DM da conversa com X na conta ativa. */
const guarda = (id, de, para, text, extra = {}) =>
  cacheNode.saveDmMessage({ id, peerAddress: X, from: de, to: para, text, ts: Date.now(), status: de === X ? "received" : "delivered", ...extra });

/** Todas as DMs do aparelho (de todas as contas); na base essa leitura não existe, e o teste cai aqui por asserção. */
const noAparelho = async () => {
  assert.equal(typeof cacheNode.getAllDmMessagesOnDevice, "function", "existe a leitura do aparelho inteiro, só para conferir id");
  return cacheNode.getAllDmMessagesOnDevice();
};

/** Textos das mensagens da conversa com X que a conta ativa lê. */
const textosDeX = async () => (await cacheNode.getDmMessages(X)).map((m) => m.text);

beforeEach(() => wipeDevice());

test("a conta B não vê as conversas da conta A, e a A as vê de volta ao trocar", async () => {
  const { a, b } = await duasContas();
  await localAccount.switchActiveAccount(a);
  await guarda("dm-a-1", a, X, "SEGREDO DA A: envio");
  await guarda("dm-a-2", X, a, "SEGREDO DA A: resposta de X");
  await localAccount.switchActiveAccount(b);
  assert.deepEqual(await cacheNode.getDmConversations(), [], "a lista da B não tem a conversa da A");
  assert.deepEqual(await textosDeX(), [], "o fio com X na B não tem as mensagens da A");
  assert.deepEqual(await cacheNode.getAllDmMessages(), []);
  await localAccount.switchActiveAccount(a);
  assert.equal((await cacheNode.getDmConversations()).length, 1);
  assert.deepEqual(await textosDeX(), ["SEGREDO DA A: envio", "SEGREDO DA A: resposta de X"]);
});

test("a resposta da B a X fica no fio da B: a A não a lê, e a B não herda as palavras da A", async () => {
  const { a, b } = await duasContas();
  await localAccount.switchActiveAccount(a);
  await guarda("dm-a-1", a, X, "oi, sou a A");
  await localAccount.switchActiveAccount(b);
  await guarda("dm-b-1", b, X, "oi, sou a B");
  assert.deepEqual(await textosDeX(), ["oi, sou a B"]);
  await localAccount.switchActiveAccount(a);
  assert.deepEqual(await textosDeX(), ["oi, sou a A"]);
});

test("com a carteira conectada, from e to são o endereço dela (do aparelho): a DM é da conta que a guardou mesmo assim", async () => {
  const { a, b } = await duasContas();
  await localAccount.switchActiveAccount(a);
  await guarda("dm-carteira", WALLET, X, "enviada pela A com a carteira");
  assert.deepEqual(await textosDeX(), ["enviada pela A com a carteira"], "a A a lê");
  await localAccount.switchActiveAccount(b);
  assert.deepEqual(await textosDeX(), [], "a B não");
  assert.equal((await noAparelho()).find((m) => m.id === "dm-carteira").owner, a, "o dono é a conta, não a carteira");
});

test("apagar a conversa na B não apaga a da A", async () => {
  const { a, b } = await duasContas();
  await localAccount.switchActiveAccount(a);
  await guarda("dm-a-1", a, X, "da A");
  await localAccount.switchActiveAccount(b);
  await guarda("dm-b-1", b, X, "da B");
  await cacheNode.deleteDmThread(X);
  assert.deepEqual(await textosDeX(), []);
  await localAccount.switchActiveAccount(a);
  assert.deepEqual(await textosDeX(), ["da A"]);
});

test("o id é único no aparelho: uma mensagem da B com o id de uma da A é duplicata e não a reescreve", async () => {
  const { a, b } = await duasContas();
  await localAccount.switchActiveAccount(a);
  await guarda("dm-repetido", a, X, "original da A");
  await localAccount.switchActiveAccount(b);
  assert.equal(typeof cacheNode.getAllDmMessagesOnDevice, "function", "existe a leitura do aparelho inteiro, só para conferir id");
  assert.equal((await noAparelho()).length, 1, "ela vê o aparelho todo");
  const raw = dmMsg.serializeDmPayload({ text: "tentativa da B" });
  assert.equal(await ingestDecryptedEnvelope({ id: "dm-repetido", from: X, to: b, ts: Date.now() }, raw), "duplicate");
  assert.deepEqual(await textosDeX(), [], "a B não ganhou a mensagem");
  await localAccount.switchActiveAccount(a);
  assert.deepEqual(await textosDeX(), ["original da A"], "e a da A não foi reescrita");
});

test("o backup da B não leva as DMs da A", async () => {
  const { a, b } = await duasContas();
  await localAccount.switchActiveAccount(a);
  await guarda("dm-a-1", a, X, "SEGREDO DA A");
  await localAccount.switchActiveAccount(b);
  await guarda("dm-b-1", b, X, "texto da B");
  await backup.enableInboxBackup(SENHA);
  const file = JSON.parse((await backup.buildInboxBackup("completo")).text);
  const keys = await decryptVaultRecord(file.secrets, SENHA);
  const conteudo = JSON.parse(await cryptoDm.open(file.sealed, keys.privateJwk));
  assert.deepEqual(conteudo.dms.map((m) => m.id), ["dm-b-1"], "só as DMs da B");
  assert.equal(JSON.stringify(conteudo).includes("SEGREDO DA A"), false);
});

test("restaurar o backup guarda as DMs na conta que restaura, com dono", async () => {
  wipeDevice();
  const acc = await localAccount.ensureLocalAccount();
  await guarda("dm-1", acc.routeId, X, "oi X");
  await backup.enableInboxBackup(SENHA);
  const built = await backup.buildInboxBackup("completo");
  wipeDevice();
  const restored = await backup.restoreInboxBackup(built.text, SENHA);
  assert.deepEqual(await textosDeX(), ["oi X"], "a conta restaurada lê as DMs");
  const doAparelho = await noAparelho();
  assert.deepEqual(doAparelho.map((m) => m.owner), [restored.routeId], "e elas têm a conta dona");
});

test("restaurar um arquivo cujas DMs trazem outro dono guarda-as na conta que restaura, não na que o arquivo cita", async () => {
  wipeDevice();
  const acc = await localAccount.ensureLocalAccount();
  await guarda("dm-1", acc.routeId, X, "oi X");
  await backup.enableInboxBackup(SENHA);
  const file = JSON.parse((await backup.buildInboxBackup("completo")).text);
  const keys = await decryptVaultRecord(file.secrets, SENHA);
  const conteudo = JSON.parse(await cryptoDm.open(file.sealed, keys.privateJwk));
  conteudo.dms = conteudo.dms.map((m) => ({ ...m, owner: "vx_outra_conta_qualquer" }));
  const { kty, crv, x, y } = keys.privateJwk;
  file.sealed = await cryptoDm.seal({ kty, crv, x, y }, JSON.stringify(conteudo));
  wipeDevice();
  const restored = await backup.restoreInboxBackup(JSON.stringify(file), SENHA);
  assert.deepEqual(await textosDeX(), ["oi X"], "a conta restaurada lê as DMs do arquivo");
  assert.deepEqual((await noAparelho()).map((m) => m.owner), [restored.routeId]);
});

test("DMs antigas, sem dono, com uma só conta no aparelho: são dela e passam a ter dono", async () => {
  wipeDevice();
  const a = (await localAccount.ensureLocalAccount()).routeId;
  await guarda("velha-1", WALLET, X, "enviada com a carteira", { owner: "" });
  await guarda("velha-2", X, WALLET, "recebida na carteira", { owner: "" });
  assert.deepEqual(await textosDeX(), ["enviada com a carteira", "recebida na carteira"], "a única conta as lê");
  assert.deepEqual((await noAparelho()).map((m) => m.owner), [a, a], "e o dono foi gravado");
});

test("DMs antigas com duas contas: a que cita uma só conta vai para ela; as outras ficam guardadas e ocultas para todas", async () => {
  const { a, b } = await duasContas();
  await localAccount.switchActiveAccount(a);
  await guarda("velha-da-a", a, X, "cita só a A", { owner: "" });
  await guarda("velha-da-b", X, b, "cita só a B", { owner: "" });
  await guarda("velha-carteira", WALLET, X, "cita só a carteira", { owner: "" });
  await guarda("velha-das-duas", a, b, "cita as duas", { owner: "" });
  assert.deepEqual(await textosDeX(), ["cita só a A"], "no fio com X a A lê só a que a cita");
  const daA = (await cacheNode.getAllDmMessages()).map((m) => m.id).sort();
  assert.deepEqual(daA, ["velha-da-a"], "a A lê só a que cita só ela");
  await localAccount.switchActiveAccount(b);
  assert.deepEqual((await cacheNode.getAllDmMessages()).map((m) => m.id), ["velha-da-b"], "a B lê só a que cita só ela");
  const todas = await noAparelho();
  assert.equal(todas.length, 4, "nenhuma foi apagada");
  const ocultas = todas.filter((m) => m.owner === "?").map((m) => m.id).sort();
  assert.deepEqual(ocultas, ["velha-carteira", "velha-das-duas"], "a da carteira e a que cita as duas ficam ocultas");
});

test("uma conta nova depois da migração não herda as DMs antigas da única conta que existia", async () => {
  wipeDevice();
  const a = (await localAccount.ensureLocalAccount()).routeId;
  await guarda("velha-1", WALLET, X, "da A", { owner: "" });
  assert.deepEqual(await textosDeX(), ["da A"]);
  await localAccount.createAdditionalAccount({ displayName: "B" });
  assert.deepEqual(await textosDeX(), [], "a B não vê a DM antiga da A");
  await localAccount.switchActiveAccount(a);
  assert.deepEqual(await textosDeX(), ["da A"]);
});

test("o 'lido até' é de cada conta: abrir a conversa na A não a marca como lida na B", async () => {
  const { a, b } = await duasContas();
  await localAccount.switchActiveAccount(a);
  dmMsg.markThreadRead(X, Date.now() + 5000);
  await localAccount.switchActiveAccount(b);
  await guarda("dm-b-recebida", X, b, "para a B", { status: "received" });
  assert.equal(dmMsg.getLastReadTs(X), 0, "a B não leu nada de X");
  const [conversa] = await cacheNode.getDmConversations();
  assert.equal(conversa.unreadCount, 1, "a mensagem da B continua não lida");
  await localAccount.switchActiveAccount(a);
  assert.ok(dmMsg.getLastReadTs(X) > 0, "e a A segue com o seu");
});

test("o 'lido até' antigo, do aparelho, passa para a única conta; com duas contas não passa de uma para outra", async () => {
  wipeDevice();
  await localAccount.ensureLocalAccount();
  localStorage.setItem(dmMsg.DM_READ_STORAGE_KEY, JSON.stringify({ [X]: 1234 }));
  assert.equal(dmMsg.getLastReadTs(X), 1234, "com uma só conta, ela herda o mapa do aparelho");
  await localAccount.createAdditionalAccount({ displayName: "B" });
  assert.equal(dmMsg.getLastReadTs(X), 0, "com duas, a conta nova não herda o de outra");
});

test("a boas-vindas é de cada conta: a B ganha a sua, e a da A não é reescrita", async () => {
  const { a, b } = await duasContas();
  await localAccount.switchActiveAccount(a);
  assert.equal(await welcome.ensureWelcomeDmSeed(a), true);
  assert.equal(await welcome.ensureWelcomeDmSeed(a), false, "a mesma conta não a ganha duas vezes");
  await localAccount.switchActiveAccount(b);
  assert.equal(await welcome.ensureWelcomeDmSeed(b), true, "a B ainda não tinha a sua");
  const doAparelho = await noAparelho();
  const boasVindas = doAparelho.filter((m) => m.peerAddress === welcome.WELCOME_ROUTE_ID);
  assert.equal(boasVindas.length, 2, "uma por conta, em vez de uma que se reescreve");
  assert.deepEqual(boasVindas.map((m) => m.owner).sort(), [a, b].sort());
  assert.equal(new Set(boasVindas.map((m) => m.id)).size, 2, "com ids diferentes");
});
