/**
 * @file F108-2: contas vinculadas, replicação automática, webhook geral e segredos são da conta, não do aparelho. A conta B
 * não publica nas redes nem no webhook da conta A, e o App Password de A não aparece para B. As chaves antigas do aparelho
 * migram para a conta ativa quando o cofre tem uma conta só; com duas ou mais ficam guardadas e ocultas, sem apagar.
 */
import "./setup.js";
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import * as localAccount from "../client/js/identity/index.js";
import * as linked from "../client/js/linked-accounts.js";
import { LINKED_BASE_KEYS, adoptLegacyKey } from "../client/js/linked-accounts-scope.js";
import { waitUntil } from "./helpers/wait-until.js";
import { recallSecrets } from "../client/js/linked-accounts-secrets.js";
import { AUTO_REPLICATE_KEY, GENERAL_WEBHOOK_KEY, LINKED_ACCOUNTS_KEY } from "../client/js/linked-accounts-format.js";

const SECRETS_KEY = "vox-linked-secrets";
const WEBHOOK_A = "https://hooks.exemplo.test/conta-a";
const ANTIGA = JSON.stringify({ twitter: { handle: "conta_antiga", enabled: true, verified: false, via: "manual", linkedAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" } });

beforeEach(() => {
  localStorage.clear();
  localAccount.wipeLocalAccount?.();
  localStorage.clear();
});

/** Chamadas de rede feitas pela replicação (webhook e afins), para provar que a conta errada não publica. */
function espiaRede() {
  const chamadas = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url) => {
    chamadas.push(String(url));
    return { ok: true, status: 200, json: async () => ({}), text: async () => "" };
  };
  return { chamadas, restaura: () => { globalThis.fetch = original; } };
}

test("as quatro chaves-base do escopo são as mesmas que o código de contas vinculadas usa", () => {
  assert.deepEqual([...LINKED_BASE_KEYS].sort(), [AUTO_REPLICATE_KEY, GENERAL_WEBHOOK_KEY, LINKED_ACCOUNTS_KEY, SECRETS_KEY].sort());
});

test("a conta B não herda os vínculos, a replicação automática, o webhook geral nem o App Password da conta A", async () => {
  const a = await localAccount.ensureLocalAccount();
  linked.saveLinkedAccount("twitter", { handle: "conta_a", webhook: WEBHOOK_A, appPassword: "senha-da-a" });
  linked.setAutoReplicationEnabled(true);
  linked.setGeneralWebhookUrl(WEBHOOK_A);
  assert.equal(linked.isAutoReplicationEnabled(), true);
  assert.equal(linked.loadLinkedAccounts().twitter.handle, "conta_a");

  const b = await localAccount.createAdditionalAccount({ displayName: "Conta B" });
  await localAccount.switchActiveAccount(b.routeId);
  assert.notEqual(b.routeId, a.routeId);
  assert.deepEqual(linked.loadLinkedAccounts(), {}, "B não vê os vínculos de A");
  assert.equal(linked.isAutoReplicationEnabled(), false, "a replicação automática de A não vale para B");
  assert.equal(linked.getGeneralWebhookUrl(), "", "o webhook geral de A não vale para B");

  await localAccount.switchActiveAccount(a.routeId);
  assert.equal(linked.loadLinkedAccounts().twitter.handle, "conta_a", "A continua com os seus");
  assert.equal(linked.isAutoReplicationEnabled(), true);
  assert.equal(linked.getGeneralWebhookUrl(), WEBHOOK_A);
});

test("a replicação de um post da conta B não chega ao webhook nem às redes da conta A", async () => {
  const a = await localAccount.ensureLocalAccount();
  linked.saveLinkedAccount("twitter", { handle: "conta_a", webhook: WEBHOOK_A });
  linked.setAutoReplicationEnabled(true);
  linked.setGeneralWebhookUrl(WEBHOOK_A);
  const b = await localAccount.createAdditionalAccount({ displayName: "Conta B" });
  await localAccount.switchActiveAccount(b.routeId);
  const rede = espiaRede();
  try {
    const resultado = await linked.dispatchAutoReplication({ id: "p1", text: "post da conta B", author: b.routeId });
    assert.equal(resultado.dispatched, false);
    assert.equal(resultado.reason, "auto_replication_disabled");
    const forcado = await linked.dispatchAutoReplication({ id: "p2", text: "post da conta B", author: b.routeId }, { force: true });
    assert.equal(forcado.dispatched, false, "mesmo forçada, B não tem alvo nenhum");
    assert.equal(forcado.reason, "no_webhooks_configured");
    assert.deepEqual(rede.chamadas, [], `nada saiu da conta B para ${WEBHOOK_A}`);
  } finally {
    rede.restaura();
  }
  await localAccount.switchActiveAccount(a.routeId);
});

test("com uma conta só no cofre, as quatro chaves antigas do aparelho migram para ela e a antiga sai", async () => {
  const a = await localAccount.ensureLocalAccount();
  localStorage.setItem(LINKED_ACCOUNTS_KEY, ANTIGA);
  localStorage.setItem(AUTO_REPLICATE_KEY, "true");
  localStorage.setItem(GENERAL_WEBHOOK_KEY, WEBHOOK_A);
  assert.equal(localAccount.listVaultAccountsSync().length, 1);
  assert.equal(linked.loadLinkedAccounts().twitter.handle, "conta_antiga");
  assert.equal(linked.isAutoReplicationEnabled(), true);
  assert.equal(linked.getGeneralWebhookUrl(), WEBHOOK_A);
  for (const base of [LINKED_ACCOUNTS_KEY, AUTO_REPLICATE_KEY, GENERAL_WEBHOOK_KEY]) {
    assert.equal(localStorage.getItem(base), null, `${base} do aparelho saiu`);
    assert.notEqual(localStorage.getItem(`${base}:${a.routeId}`), null, `${base} agora é da conta`);
  }
  assert.equal(linked.loadLinkedAccounts().twitter.handle, "conta_antiga", "uma segunda leitura não perde nada");
});

test("com duas contas, as chaves antigas ficam guardadas e ocultas: nenhuma conta as lê e nada é apagado", async () => {
  const a = await localAccount.ensureLocalAccount();
  const b = await localAccount.createAdditionalAccount({ displayName: "Conta B" });
  localStorage.setItem(LINKED_ACCOUNTS_KEY, ANTIGA);
  localStorage.setItem(AUTO_REPLICATE_KEY, "true");
  localStorage.setItem(GENERAL_WEBHOOK_KEY, WEBHOOK_A);
  assert.ok(localAccount.listVaultAccountsSync().length >= 2);
  for (const id of [a.routeId, b.routeId]) {
    await localAccount.switchActiveAccount(id);
    assert.deepEqual(linked.loadLinkedAccounts(), {}, `${id}: não herda o vínculo antigo`);
    assert.equal(linked.isAutoReplicationEnabled(), false, `${id}: não herda a replicação`);
    assert.equal(linked.getGeneralWebhookUrl(), "", `${id}: não herda o webhook`);
  }
  assert.equal(localStorage.getItem(LINKED_ACCOUNTS_KEY), ANTIGA, "o vínculo antigo continua guardado, byte a byte");
  assert.equal(localStorage.getItem(AUTO_REPLICATE_KEY), "true");
  assert.equal(localStorage.getItem(GENERAL_WEBHOOK_KEY), WEBHOOK_A);
});

test("a migração não sobrescreve o que a conta já tem", async () => {
  const a = await localAccount.ensureLocalAccount();
  localStorage.setItem(`${GENERAL_WEBHOOK_KEY}:${a.routeId}`, "https://novo.exemplo.test/h");
  localStorage.setItem(GENERAL_WEBHOOK_KEY, WEBHOOK_A);
  assert.equal(linked.getGeneralWebhookUrl(), "https://novo.exemplo.test/h");
  assert.equal(localStorage.getItem(GENERAL_WEBHOOK_KEY), WEBHOOK_A, "a antiga fica, sem sobrescrever e sem apagar");
});

test("os segredos de A (App Password) não aparecem para B, mesmo na memória", async () => {
  await localAccount.ensureLocalAccount();
  linked.saveLinkedAccount("bsky", { handle: "conta-a.bsky.social", appPassword: "senha-secreta-da-a" });
  assert.equal(linked.loadLinkedAccounts().bsky.appPassword, "senha-secreta-da-a");
  const b = await localAccount.createAdditionalAccount({ displayName: "Conta B" });
  await localAccount.switchActiveAccount(b.routeId);
  assert.equal(linked.loadLinkedAccounts().bsky, undefined);
  assert.ok(!JSON.stringify(linked.loadLinkedAccounts()).includes("senha-secreta-da-a"));
});

/** Espera a cifragem assíncrona dos segredos gravar a chave (ou desiste depois de um tempo). */
const esperaChave = async (chave) => Boolean(await waitUntil(() => localStorage.getItem(chave) !== null, 1500));

test("o que a conta grava vai para a chave da conta, nunca para a do aparelho (vínculos e segredos cifrados)", async () => {
  const a = await localAccount.ensureLocalAccount();
  linked.saveLinkedAccount("bsky", { handle: "conta-a.bsky.social", appPassword: "senha-secreta-da-a" });
  assert.notEqual(localStorage.getItem(`${LINKED_ACCOUNTS_KEY}:${a.routeId}`), null, "vínculos na chave da conta");
  assert.equal(localStorage.getItem(LINKED_ACCOUNTS_KEY), null, "nada na chave do aparelho");
  assert.equal(await esperaChave(`${SECRETS_KEY}:${a.routeId}`), true, "segredos cifrados na chave da conta");
  assert.equal(localStorage.getItem(SECRETS_KEY), null, "nenhum segredo na chave do aparelho");
  assert.ok(!localStorage.getItem(`${LINKED_ACCOUNTS_KEY}:${a.routeId}`).includes("senha-secreta-da-a"), "o App Password não vai em claro");
});

test("o App Password de A não está na memória de segredos de B", async () => {
  await localAccount.ensureLocalAccount();
  linked.saveLinkedAccount("bsky", { handle: "conta-a.bsky.social", appPassword: "senha-secreta-da-a" });
  assert.equal(recallSecrets("bsky").appPassword, "senha-secreta-da-a");
  const b = await localAccount.createAdditionalAccount({ displayName: "Conta B" });
  await localAccount.switchActiveAccount(b.routeId);
  assert.deepEqual(recallSecrets("bsky"), {}, "B não lembra o segredo de A");
});

test("apagar o webhook da conta não apaga a chave antiga e oculta do aparelho", async () => {
  const a = await localAccount.ensureLocalAccount();
  await localAccount.createAdditionalAccount({ displayName: "Conta B" });
  await localAccount.switchActiveAccount(a.routeId);
  localStorage.setItem(GENERAL_WEBHOOK_KEY, WEBHOOK_A);
  linked.setGeneralWebhookUrl("https://da-conta.exemplo.test/h");
  linked.setGeneralWebhookUrl("");
  assert.equal(linked.getGeneralWebhookUrl(), "");
  assert.equal(localStorage.getItem(`${GENERAL_WEBHOOK_KEY}:${a.routeId}`), null, "a da conta saiu");
  assert.equal(localStorage.getItem(GENERAL_WEBHOOK_KEY), WEBHOOK_A, "a antiga, oculta, não foi tocada");
});

test("a chave antiga só sai depois de a cópia da conta estar confirmada", async () => {
  const a = await localAccount.ensureLocalAccount();
  localStorage.setItem(GENERAL_WEBHOOK_KEY, WEBHOOK_A);
  const setItem = localStorage.setItem;
  localStorage.setItem = function guardaSoAsDoAparelho(chave, valor) {
    if (String(chave).includes(`:${a.routeId}`)) return; // gravação "perdida": o armazenamento não guardou
    return setItem.call(this, chave, valor);
  };
  try {
    adoptLegacyKey(GENERAL_WEBHOOK_KEY);
  } finally {
    localStorage.setItem = setItem;
  }
  assert.equal(localStorage.getItem(GENERAL_WEBHOOK_KEY), WEBHOOK_A, "a cópia não pegou: a antiga continua guardada");
});
