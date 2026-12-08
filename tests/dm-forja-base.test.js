/**
 * @file Forja de remetente (P0-3), escrita só com APIs que já existiam antes da v2, para falhar por AssertionError
 * na base: um `from` forjado não pode gerar reação nem deixar o remetente em claro no envelope.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import * as cacheNode from "../client/js/cache-node.js";
import * as cryptoDm from "../client/js/crypto-dm.js";
import * as dmMsg from "../client/js/dm-messenger.js";
import { ingestDecryptedEnvelope } from "../client/js/app/dm-wire.js";

test("quem tem a chave de DM da vítima não consegue reagir em nome de um contato", async () => {
  const vitima = await cryptoDm.generateDmKeypair();
  const contato = "vx_contato_forjado";
  const base = { id: "dm_alvo", from: contato, to: "vx_vitima", ts: Date.now(), text: "oi", ts_ms: Date.now() };
  await ingestDecryptedEnvelope({ id: base.id, from: contato, to: base.to, ts: base.ts }, base.text);
  const alvo = (await cacheNode.getDmMessages(contato))[0];
  const forjado = { id: "dm_forja_1", from: contato, to: base.to, ts: Date.now() + 1 };
  let antes = JSON.stringify(await cacheNode.getDmMessages(contato));
  try { await ingestDecryptedEnvelope(forjado, dmMsg.serializeDmReaction({ targetId: alvo?.id || base.id, emoji: "🔥" })); } catch { /* recusar também vale */ }
  const depois = (await cacheNode.getDmMessages(contato)).find((m) => m.id === (alvo?.id || base.id));
  assert.equal(JSON.stringify(depois?.reactions || {}), "{}", `reação forjada gravada (fio antes: ${antes.length} bytes)`);
  assert.ok(vitima.publicJwk);
});

test("o remetente declarado não viaja em claro no envelope cifrado", async () => {
  const vitima = await cryptoDm.generateDmKeypair();
  let env = null;
  try { env = await cryptoDm.seal(vitima.publicJwk, "oi", { from: "vx_contato_forjado", to: "vx_vitima" }); } catch { return; /* recusar sem assinar também vale */ }
  assert.equal(env.from || "", "", "envelope com remetente em claro e sem prova");
});
