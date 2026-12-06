/**
 * @file Cofre das chaves de Mestre da Mesa (`tableHostKeys` em `identity/key-lock.js`): só entra chave não extraível e
 * com conta, a chave de uma conta não sai sob o nome de outra, e remover a conta do aparelho leva as chaves dela.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { generateVttKeypair } from "../client/js/dungeon/vtt-sync-codec.js";

test("cofre da conta: guarda só chave não extraível, entrega só à conta que guardou e some com a conta", async () => {
  const keyLock = await import("../client/js/identity/key-lock.js");
  assert.equal(typeof keyLock.tableHostKeys?.put, "function", "o cofre das chaves de Mestre existe ao lado das chaves da conta");
  const cofre = keyLock.tableHostKeys;
  const [viva, guardavel] = [await generateVttKeypair(), await generateVttKeypair({ extractable: false })];
  assert.equal(await cofre.put("vx_conta_a", "mesa-1", viva.privateKey), false, "chave extraível não entra");
  assert.equal(await cofre.put("", "mesa-1", guardavel.privateKey), false, "sem conta não há cofre");
  assert.equal(await cofre.put("vx_conta_a", "mesa-1", null), false, "sem chave não há o que guardar");
  assert.equal(await cofre.get("vx_conta_a", "mesa-1"), null, "recusa não deixa nada guardado");
  assert.equal(await cofre.put("vx_conta_a", "mesa-1", guardavel.privateKey), true);
  assert.equal(await cofre.put("vx_conta_b", "mesa-2", guardavel.privateKey), true);
  assert.equal(await cofre.get("vx_conta_b", "mesa-1"), null, "outra conta não recebe a chave");
  assert.ok(await cofre.get("vx_conta_a", "mesa-1"));
  await keyLock.forgetLockedAccount("vx_conta_a");
  assert.equal(await cofre.get("vx_conta_a", "mesa-1"), null, "remover a conta do aparelho leva as chaves de Mestre dela");
  assert.ok(await cofre.get("vx_conta_b", "mesa-2"), "as da outra conta ficam");
  await cofre.remove("vx_conta_b", "mesa-2");
  assert.equal(await cofre.get("vx_conta_b", "mesa-2"), null);
});
