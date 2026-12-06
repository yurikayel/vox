/**
 * @file DM v2 assinada (P0-3): o `from` só vale depois de verificar a assinatura do remetente; v1 antigo abre como
 * "não verificada" e não dispara efeito colateral; trocar `to`/`id`/`ts` ou reenviar a outra conta invalida.
 */
import "./setup.js";
import test, { before } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import * as cacheNode from "../client/js/cache-node.js";
import * as cryptoDm from "../client/js/crypto-dm.js";
import * as dmMsg from "../client/js/dm-messenger.js";
import * as localAccount from "../client/js/identity/local-account.js";
import * as contactNotify from "../client/js/contact-notify.js";
import { DM_UNVERIFIED_ACCEPT_UNTIL_MS } from "../client/js/dm-envelope-v2.js";
import { ingestDecryptedEnvelope } from "../client/js/app/dm-wire.js";
import { sealDm } from "../client/js/app/dm-seal.js";
import { newSigner } from "./helpers/dm-auth.js";
import { forgeSigned, legacyV1, readInner, replayTo } from "./helpers/dm-forge.js";

let bob = null;
const ME = "vx_bob_destino";
const otherKeys = async () => { const k = await cryptoDm.generateDmKeypair(); return { publicJwk: k.publicJwk, privateJwk: k.privateJwk }; };
const texts = async (peer) => (await cacheNode.getDmMessages(peer)).map((m) => m.text);

before(async () => {
  localStorage.clear();
  bob = await otherKeys();
});

/** Abre e ingere como o app faz (openVerified → ingestDecryptedEnvelope com o resultado). */
async function receive(env, keys = bob, to = ME) {
  const opened = await cryptoDm.openVerified(env, { privateJwk: keys.privateJwk, expectedTo: to });
  return { opened, out: await ingestDecryptedEnvelope(env, opened.text, opened) };
}

test("(a) forjar o from sem assinatura válida é rejeitado e não grava nada", async () => {
  const alice = await newSigner();
  const mallory = await newSigner();
  const semAssinatura = await cryptoDm.seal(bob.publicJwk, "Alice aqui", { to: ME });
  assert.equal((await receive(semAssinatura)).opened.level, "anonymous");
  assert.equal(await texts(alice.routeId).then((t) => t.length), 0, "anônimo não entra em fio nenhum");
  const assinadaPorOutro = await forgeSigned(bob.publicJwk, "Alice aqui, manda o Pix", { from: alice.routeId, to: ME, signer: mallory.signer });
  await assert.rejects(() => receive(assinadaPorOutro), /Assinatura/);
  const declaradoSemAssinar = await forgeSigned(bob.publicJwk, "x", { from: alice.routeId, to: ME, signer: alice.signer, sigAlg: "none" });
  await assert.rejects(() => receive(declaradoSemAssinar), /sem assinatura/);
  assert.deepEqual(await texts(alice.routeId), []);
});

test("(b) trocar to, id ou ts invalida a assinatura; o replay para outra conta não valida", async () => {
  const alice = await newSigner();
  const env = await cryptoDm.seal(bob.publicJwk, "oi", { from: alice.routeId, to: ME, signer: alice.signer });
  const { verifyEnvelope } = await import("../client/js/dm-envelope-v2.js");
  const body = { from: alice.routeId, text: "oi", ephPub: env.ephPub, pubKey: alice.signer.pubKey, sig: (await readInner(env, bob.privateJwk)).s };
  assert.equal(await verifyEnvelope(env, body), true);
  for (const campo of [{ to: "vx_outra" }, { id: "dm_outro" }, { ts: env.ts + 1 }, { v: 3 }, { sigAlg: "none" }, { kem: "ecdh-p256+outro" }]) {
    assert.equal(await verifyEnvelope({ ...env, ...campo }, body), false, JSON.stringify(campo));
  }
  const outraEfemera = (await cryptoDm.generateDmKeypair()).publicJwk;
  assert.equal(await verifyEnvelope(env, { ...body, ephPub: { x: outraEfemera.x, y: outraEfemera.y } }), false, "ephPub");
  assert.equal(await verifyEnvelope(env, { ...body, text: "outro texto" }), false, "texto");
  assert.equal(await verifyEnvelope(env, { ...body, from: "vx_outra_conta" }), false, "from");
  // Bob (destinatário legítimo) reenvia a mensagem da Alice a Carol, copiando a assinatura: não valida em Carol.
  const carol = await otherKeys();
  const inner = await readInner(env, bob.privateJwk);
  const reenviada = await replayTo(carol.publicJwk, { text: inner.m, from: inner.f, pubKey: inner.k, sig: inner.s }, env, "vx_carol");
  await assert.rejects(() => receive(reenviada, carol, "vx_carol"), /Assinatura/);
  // E o envelope de Bob não abre na conta de Carol (outro destinatário).
  await assert.rejects(() => cryptoDm.openVerified(env, { privateJwk: bob.privateJwk, expectedTo: "vx_carol" }), /outro destinatário/);
});

test("(c) v1 antigo abre como não verificada e não dispara efeito colateral; depois do corte é descartado", async () => {
  const alice = await newSigner();
  const v1 = (text) => legacyV1(bob.publicJwk, text, { from: alice.routeId, to: ME });
  const msg = await v1("oi, sou eu (v1)");
  const { opened, out } = await receive(msg);
  assert.equal(opened.level, "unverified");
  assert.equal(out, true);
  const [guardada] = await cacheNode.getDmMessages(alice.routeId);
  assert.equal(guardada.unverified, true, "marcada não verificada");
  const antes = JSON.stringify(await cacheNode.getDmMessages(alice.routeId));
  const efeitos = [
    dmMsg.serializeDmReaction({ targetId: guardada.id, emoji: "🔥" }),
    dmMsg.serializeDmReadReceipt({ upToTs: Date.now() + 1000 }),
    contactNotify.serializeContactAddedDm({ author: alice.routeId, to: ME, ts: Date.now(), type: "contact_added" }),
    JSON.stringify({ type: "guardian_share", author: alice.routeId, to: ME }),
  ];
  const avisos = [];
  const before = localStorage.getItem("vox-contact-notices");
  for (const raw of efeitos) {
    const env = await legacyV1(bob.publicJwk, raw, { from: alice.routeId, to: ME });
    avisos.push((await receive(env)).out);
  }
  assert.deepEqual(avisos, [false, false, false, "held"], "reação, leitura e aviso sem assinatura são descartados; o guardião sem assinatura não é aplicado e fica retido");
  assert.equal(JSON.stringify(await cacheNode.getDmMessages(alice.routeId)), antes, "o fio não mudou");
  assert.equal(localStorage.getItem("vox-contact-notices"), before);
  await assert.rejects(() => cryptoDm.openVerified(msg, { privateJwk: bob.privateJwk, expectedTo: ME, now: DM_UNVERIFIED_ACCEPT_UNTIL_MS }), /janela/);
});

test("(d) v2 legítimo de ponta a ponta com a conta real: entra no fio, sem marca, e reação e leitura valem", async () => {
  localStorage.clear();
  await localAccount.wipeLocalAccount();
  const alice = (await localAccount.ensureLocalAccount()).routeId;
  const destino = await otherKeys();
  const enviar = (text) => sealDm(destino.publicJwk, text, { from: alice, to: ME });
  const env = await enviar("oi Bob, mensagem assinada");
  assert.equal(env.v, 2);
  assert.equal(env.from, "");
  const { opened, out } = await receive(env, destino);
  assert.deepEqual(opened, { text: "oi Bob, mensagem assinada", from: alice, level: "verified" });
  assert.equal(out, true);
  const [m] = await cacheNode.getDmMessages(alice);
  assert.equal(m.unverified, undefined);
  assert.equal((await receive(env, destino)).out, "duplicate", "o id deduplica");
  const reacao = await receive(await enviar(dmMsg.serializeDmReaction({ targetId: m.id, emoji: "🔥" })), destino);
  assert.equal(reacao.out, true);
  assert.deepEqual((await cacheNode.getDmMessages(alice))[0].reactions, { "🔥": [alice] });
  const leitura = await receive(await enviar(dmMsg.serializeDmReadReceipt({ upToTs: Date.now() + 1000 })), destino);
  assert.equal(typeof leitura.out, "boolean");
});

const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : e.name.endsWith(".js") ? [join(dir, e.name)] : []));

test("(e) guarda de classe: nenhum caminho de efeito colateral lê o from sem passar pela verificação", () => {
  const files = walk("client/js").map((f) => [f, readFileSync(f, "utf8")]);
  const fn = readFileSync("client/js/app/dm-wire.js", "utf8").match(/export async function ingestDecryptedEnvelope[\s\S]*?\r?\n}\r?\n/)[0];
  assert.ok(!/\benvelope\.from\b/.test(fn), "ingest não lê o from do envelope: só o de `auth` (verificado)");
  assert.match(fn, /auth\?\.level !== "verified"/);
  const readers = files.filter(([, s]) => /ingestDecryptedEnvelope\(/.test(s) && !/export async function ingestDecryptedEnvelope/.test(s));
  assert.ok(readers.length >= 2);
  for (const [f, s] of readers) assert.match(s, /ingestDecryptedEnvelope\([^)]*,[^)]*,\s*opened\s*\)/, `${f}: ingere sem o resultado de openVerified`);
  for (const [f, s] of readers) assert.match(s, /cryptoDm\.openVerified\(/, `${f}: abre sem provar o remetente`);
  const semProva = new Set(["app/guardian-return-flow.js", "app/mesh-vault-flow.js", "identity/inbox-backup.js"]);
  for (const [f, s] of files) {
    for (const call of s.match(/openVerified\([^)]*\)/g) || []) assert.match(call, /expectedTo/, `${f}: openVerified sem expectedTo (qualquer envelope abriria)`);
  }
  for (const [f, s] of files) {
    if (/cryptoDm\.open\(/.test(s)) assert.ok(semProva.has(f.replace(/^client[\\/]js[\\/]/, "").replaceAll("\\", "/")), `${f} abre DM sem provar o remetente: use openVerified`);
  }
  for (const [f, s] of files) {
    if (/cryptoDm\.seal\(/.test(s)) assert.ok(/dm-seal\.js$|inbox-backup\.js$/.test(f), `${f} sela direto: envio com remetente passa por sealDm (assinado)`);
  }
});

test("(f) um v1 não consome o id que um v2 usaria: o v1 é guardado sob (from declarado, id)", async () => {
  const alice = await newSigner();
  const id = "dm_id_disputado";
  const v1 = { ...(await legacyV1(bob.publicJwk, "falso, v1", { from: alice.routeId, to: ME })), id };
  assert.equal((await receive(v1)).out, true);
  const real = await forgeSigned(bob.publicJwk, "verdadeiro, v2", { from: alice.routeId, to: ME, signer: alice.signer, id });
  assert.equal((await receive(real)).out, true, "o v2 com o mesmo id entra");
  assert.deepEqual((await texts(alice.routeId)).sort(), ["falso, v1", "verdadeiro, v2"]);
  assert.equal((await receive(v1)).out, "duplicate", "o próprio v1 repetido ainda deduplica");
});
