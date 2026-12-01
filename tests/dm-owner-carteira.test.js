/**
 * Dono da carteira (F108-3a): a carteira é do aparelho, a conta é da pessoa. O registro `vox-wallet-owner-v1` diz de qual
 * conta é a carteira; com uma só conta o aparelho sabe sozinho, com duas ou mais a pessoa responde, e "não sei" não se
 * repete na sessão. O registro vale só para o endereço em que foi feito e só enquanto a conta existe.
 */
import "./setup.js";
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import * as owner from "../client/js/dm-owner.js";
import { isPersonalStorageKey } from "../client/js/identity/local-wipe.js";

const A = "vx_conta_a";
const B = "vx_conta_b";
const W = "carteira-endereco-1234567890abcdefghijklmnop";
const W2 = "carteira-outra-1234567890abcdefghijklmnopqrs";

/** Registra as contas do aparelho (a primeira é a ativa). */
function contas(...ids) {
  owner.registerDmOwnerSource({ activeId: () => ids[0] || "", accountIds: () => ids });
}

/** Chamada tolerante: na base a função não existe e o teste precisa falhar por asserção. */
const set = (...args) => owner.setWalletOwner?.(...args) ?? false;
const get = (address) => owner.getWalletOwner?.(address) ?? "NÃO EXISTE";
const resolve = (address, hidden = 0) => owner.resolveWalletOwner?.(address, hidden) ?? { routeId: "NÃO EXISTE", ask: null };

beforeEach(() => {
  localStorage.clear();
  owner.__resetWalletOwnerSession?.();
  contas();
});

test("duas contas e nenhum registro: a carteira não tem dona e a tela deve perguntar", () => {
  contas(A, B);
  assert.deepEqual(resolve(W), { routeId: "", ask: true });
  assert.equal(get(W), "");
});

test("uma só conta: a dona é ela, gravada como 'auto', e não pergunta", () => {
  contas(A);
  assert.deepEqual(resolve(W), { routeId: A, ask: false });
  assert.deepEqual(JSON.parse(localStorage.getItem("vox-wallet-owner-v1")), { address: W, routeId: A, how: "auto" });
  assert.equal(get(W), A);
});

test("uma só conta mas com conversa escondida (o aparelho já teve outra conta): sem dono automático, pergunta", () => {
  contas(A);
  assert.deepEqual(resolve(W, 2), { routeId: "", ask: true });
  assert.equal(localStorage.getItem("vox-wallet-owner-v1"), null);
});

test("sem a contagem de escondidas (leitura falhou) não há dono automático nem pergunta", () => {
  contas(A);
  assert.deepEqual(owner.resolveWalletOwner?.(W, undefined), { routeId: "", ask: false });
  assert.equal(localStorage.getItem("vox-wallet-owner-v1"), null);
});

test("duas contas com escondidas: nenhuma escondida muda antes da resposta (o registro continua vazio)", () => {
  contas(A, B);
  assert.deepEqual(resolve(W, 5), { routeId: "", ask: true });
  assert.equal(localStorage.getItem("vox-wallet-owner-v1"), null);
});

test("a conta registrada é lida sem conferir o endereço (para limpar na remoção da conta)", () => {
  contas(A, B);
  assert.equal(owner.registeredWalletOwnerRoute?.(), "");
  set(W, B);
  assert.equal(owner.registeredWalletOwnerRoute?.(), B);
});

test("sem carteira (endereço vazio) nada é gravado nem perguntado", () => {
  contas(A);
  assert.deepEqual(resolve(""), { routeId: "", ask: false });
  assert.equal(localStorage.getItem("vox-wallet-owner-v1"), null);
});

test("a resposta da pessoa vale ('asked') e some a pergunta", () => {
  contas(A, B);
  assert.equal(set(W, B, "asked"), true);
  assert.deepEqual(JSON.parse(localStorage.getItem("vox-wallet-owner-v1")), { address: W, routeId: B, how: "asked" });
  assert.deepEqual(resolve(W), { routeId: B, ask: false });
});

test("conta que o aparelho não tem não vira dona", () => {
  contas(A, B);
  assert.equal(set(W, "vx_desconhecida", "asked"), false);
  assert.equal(set("", A, "asked"), false);
  assert.equal(localStorage.getItem("vox-wallet-owner-v1"), null);
});

test("'não sei' não pergunta de novo na sessão, e pergunta de novo na sessão seguinte", () => {
  contas(A, B);
  assert.equal(resolve(W).ask, true);
  owner.markWalletOwnerNotSure?.(W);
  assert.equal(resolve(W).ask, false, "na mesma sessão não volta a perguntar");
  assert.equal(localStorage.getItem("vox-wallet-owner-v1"), null, "'não sei' não grava dono");
  owner.__resetWalletOwnerSession?.();
  assert.equal(resolve(W).ask, true, "sessão nova: pergunta de novo");
});

test("responder à pergunta limpa o 'não sei' da sessão: se o registro some depois, a pergunta volta", () => {
  contas(A, B);
  owner.markWalletOwnerNotSure?.(W);
  assert.equal(set(W, B), true);
  owner.clearWalletOwner?.();
  assert.equal(resolve(W).ask, true);
});

test("sem endereço e com duas contas, não se pergunta", () => {
  contas(A, B);
  assert.deepEqual(resolve(""), { routeId: "", ask: false });
});

test("carteira nova (outro endereço) não herda a dona da carteira antiga", () => {
  contas(A, B);
  assert.equal(set(W, B), true);
  assert.equal(get(W2), "");
  assert.deepEqual(resolve(W2), { routeId: "", ask: true });
});

test("conta dona removida do aparelho: a carteira volta a não ter dona", () => {
  contas(A, B);
  assert.equal(set(W, B), true);
  contas(A);
  assert.equal(get(W), "", "a dona (B) saiu do aparelho");
  contas(A, "vx_outra");
  assert.equal(get(W), "");
  contas(A, B);
  assert.equal(get(W), B, "o registro continua valendo se a conta volta");
});

test("registro corrompido ou de formato errado é ignorado", () => {
  contas(A, B);
  localStorage.setItem("vox-wallet-owner-v1", "{não é json");
  assert.equal(get(W), "");
  localStorage.setItem("vox-wallet-owner-v1", JSON.stringify({ address: W }));
  assert.equal(get(W), "");
});

test("esquecer o dono limpa o registro", () => {
  contas(A, B);
  assert.equal(set(W, B), true);
  owner.clearWalletOwner?.();
  assert.equal(localStorage.getItem("vox-wallet-owner-v1"), null);
  assert.equal(get(W), "");
});

test("o registro sai no apagamento do aparelho", () => {
  assert.equal(owner.WALLET_OWNER_KEY, "vox-wallet-owner-v1");
  assert.equal(isPersonalStorageKey("vox-wallet-owner-v1"), true);
});
