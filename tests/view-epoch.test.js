/**
 * @file `shared/view-epoch.js`: a época diz qual operação da tela vale. Cada `next()` invalida a anterior, e o verificador
 * de uma operação só é verdadeiro enquanto nenhuma outra começou depois dela.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { createViewEpoch } from "../client/js/shared/view-epoch.js";

test("a operação que acabou de começar vale; a anterior deixa de valer", () => {
  const epoca = createViewEpoch();
  const a = epoca.next();
  assert.equal(a(), true, "a única operação vale");
  const b = epoca.next();
  assert.equal(a(), false, "começou outra: a primeira não vale mais");
  assert.equal(b(), true, "a última vale");
});

test("uma operação que já não valia não volta a valer, e o verificador é estável", () => {
  const epoca = createViewEpoch();
  const a = epoca.next();
  const b = epoca.next();
  const c = epoca.next();
  assert.deepEqual([a(), b(), c()], [false, false, true]);
  assert.deepEqual([a(), b(), c()], [false, false, true], "conferir de novo não muda nada");
});

test("cada contador é independente: duas telas não invalidam uma à outra", () => {
  const perfil = createViewEpoch();
  const outra = createViewEpoch();
  const p = perfil.next();
  outra.next();
  outra.next();
  assert.equal(p(), true, "o contador do perfil não foi tocado pelo da outra tela");
});
