/**
 * @file Contas vinculadas, segredos, webhooks e réplica automática são de cada conta do aparelho. Antes eram chaves do
 * aparelho: com duas contas no mesmo navegador, o post da conta B era replicado nas redes e nos webhooks da conta A. Valores
 * antigos (sem conta): com uma só conta passam para ela; com duas ou mais ficam guardados e ocultos para todas, sem apagar.
 */
import "./setup.js";
import test, { beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { mockStores } from "./setup.js";
import * as linked from "../client/js/linked-accounts.js";
import { clearLinkedSecrets } from "../client/js/linked-accounts-secrets.js";
import * as posse from "../client/js/posse-dispatch.js";
import * as localAccount from "../client/js/identity/local-account.js";
import * as keyLock from "../client/js/identity/key-lock.js";
import { waitUntil } from "./helpers/wait-until.js";

const realFetch = globalThis.fetch;

/** Aparelho zerado. */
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

/** Liga, na conta ativa, a réplica automática com um webhook geral e uma rede vinculada com webhook. */
function configuraReplicacao(sufixo) {
  linked.setAutoReplicationEnabled(true);
  linked.setGeneralWebhookUrl(`https://hooks.exemplo.test/geral-${sufixo}`);
  linked.saveLinkedAccount("twitter", { handle: `conta_${sufixo}`, webhook: `https://hooks.exemplo.test/twitter-${sufixo}` });
}

/** Chama a réplica automática e devolve as URLs que receberam o post. */
async function replica() {
  const chamadas = [];
  globalThis.fetch = async (url) => { chamadas.push(String(url)); return { ok: true, json: async () => ({}) }; };
  const res = await linked.dispatchAutoReplication({ id: "t_replica", type: "topic", title: "Post da conta ativa", ts: Date.now() });
  return { res, chamadas };
}

beforeEach(() => wipeDevice());
afterEach(() => { globalThis.fetch = realFetch; });

test("o post da conta B não é replicado nos webhooks da conta A", async () => {
  const { a, b } = await duasContas();
  await localAccount.switchActiveAccount(a);
  configuraReplicacao("a");
  await localAccount.switchActiveAccount(b);
  assert.equal(linked.isAutoReplicationEnabled(), false, "a réplica automática da A não vale para a B");
  assert.equal(linked.getGeneralWebhookUrl(), "", "o webhook geral da A não aparece na B");
  assert.deepEqual(Object.keys(linked.loadLinkedAccounts()), [], "a B não tem as redes vinculadas da A");
  const { res, chamadas } = await replica();
  assert.equal(res.dispatched, false, "sem a réplica ligada na B, nada é disparado");
  assert.deepEqual(chamadas, [], "nenhum webhook da A é chamado");
});

test("mesmo com a réplica ligada na B, ela só usa os webhooks da B", async () => {
  const { a, b } = await duasContas();
  await localAccount.switchActiveAccount(a);
  configuraReplicacao("a");
  await localAccount.switchActiveAccount(b);
  configuraReplicacao("b");
  const { chamadas } = await replica();
  assert.deepEqual(chamadas.sort(), ["https://hooks.exemplo.test/geral-b", "https://hooks.exemplo.test/twitter-b"], "só os da B");
  await localAccount.switchActiveAccount(a);
  const daA = await replica();
  assert.deepEqual(daA.chamadas.sort(), ["https://hooks.exemplo.test/geral-a", "https://hooks.exemplo.test/twitter-a"], "e a A segue com os dela");
});

test("desligar a réplica na B não desliga na A", async () => {
  const { a, b } = await duasContas();
  await localAccount.switchActiveAccount(a);
  linked.setAutoReplicationEnabled(true);
  await localAccount.switchActiveAccount(b);
  linked.setAutoReplicationEnabled(false);
  await localAccount.switchActiveAccount(a);
  assert.equal(linked.isAutoReplicationEnabled(), true);
});

test("os segredos (webhook e App Password) são de cada conta, mesmo em memória", async () => {
  const { a, b } = await duasContas();
  await localAccount.switchActiveAccount(a);
  linked.saveLinkedAccount("bsky", { handle: "a.bsky.social", appPassword: "SENHA-DA-A", webhook: "https://hooks.exemplo.test/bsky-a" });
  await localAccount.switchActiveAccount(b);
  await linked.hydrateLinkedAccounts();
  assert.equal(JSON.stringify(linked.loadLinkedAccounts()).includes("SENHA-DA-A"), false, "a B não lê a senha da A");
  assert.equal(JSON.stringify(linked.loadLinkedAccounts()).includes("bsky-a"), false);
  await localAccount.switchActiveAccount(a);
  assert.equal(linked.loadLinkedAccounts().bsky?.appPassword, "SENHA-DA-A", "a A segue com o dela");
});

test("os segredos cifrados guardados antes (do aparelho) não abrem para nenhuma conta quando há duas", async () => {
  const { a, b } = await duasContas();
  await localAccount.switchActiveAccount(a);
  linked.saveLinkedAccount("bsky", { handle: "a.bsky.social", appPassword: "SENHA-ANTIGA-DA-A" });
  await waitUntil(() => localStorage.getItem(`vox-linked-secrets:${a}`));
  const selado = localStorage.getItem(`vox-linked-secrets:${a}`);
  assert.ok(selado, "os segredos da A foram cifrados na chave dela");
  localStorage.removeItem(`vox-linked-secrets:${a}`);
  localStorage.setItem("vox-linked-secrets", selado); // como era guardado antes: uma chave do aparelho
  clearLinkedSecrets(); // esquece a memória e as chaves da conta ativa
  localStorage.setItem("vox-linked-secrets", selado);
  await localAccount.switchActiveAccount(b);
  linked.saveLinkedAccount("bsky", { handle: "b.bsky.social" }); // a B tem o vínculo dela, sem segredo
  await linked.hydrateLinkedAccounts();
  assert.equal(JSON.stringify(linked.loadLinkedAccounts()).includes("SENHA-ANTIGA-DA-A"), false, "a B não abre os segredos antigos");
  assert.equal(localStorage.getItem("vox-linked-secrets"), selado, "e eles não foram apagados");
});

test("os webhooks de POSSE são de cada conta", async () => {
  const { a, b } = await duasContas();
  await localAccount.switchActiveAccount(a);
  posse.savePosseWebhooks(["https://hooks.exemplo.test/posse-a"]);
  await localAccount.switchActiveAccount(b);
  assert.deepEqual(posse.loadPosseWebhooks(), [], "a B não vê o webhook da A");
  posse.savePosseWebhooks(["https://hooks.exemplo.test/posse-b"]);
  await localAccount.switchActiveAccount(a);
  assert.deepEqual(posse.loadPosseWebhooks(), ["https://hooks.exemplo.test/posse-a"]);
});

test("valores antigos (do aparelho) com uma só conta: passam para ela e a chave antiga sai", async () => {
  wipeDevice();
  const a = (await localAccount.ensureLocalAccount()).routeId;
  localStorage.setItem("vox-auto-replicate-enabled", "true");
  localStorage.setItem("vox-replication-webhook", "https://hooks.exemplo.test/antigo");
  localStorage.setItem("vox-linked-accounts-v1", JSON.stringify({ twitter: { handle: "conta_antiga" } }));
  localStorage.setItem("vox-posse-webhooks", JSON.stringify(["https://hooks.exemplo.test/posse-antigo"]));
  assert.equal(linked.isAutoReplicationEnabled(), true, "a única conta herda a réplica ligada");
  assert.equal(linked.getGeneralWebhookUrl(), "https://hooks.exemplo.test/antigo");
  assert.deepEqual(Object.keys(linked.loadLinkedAccounts()), ["twitter"]);
  assert.deepEqual(posse.loadPosseWebhooks(), ["https://hooks.exemplo.test/posse-antigo"]);
  assert.equal(localStorage.getItem("vox-replication-webhook"), null, "a chave antiga saiu");
  assert.equal(localStorage.getItem(`vox-replication-webhook:${a}`), "https://hooks.exemplo.test/antigo", "e o valor está na chave da conta");
  await localAccount.createAdditionalAccount({ displayName: "B" });
  assert.equal(linked.isAutoReplicationEnabled(), false, "uma conta criada depois não herda");
  assert.equal(linked.getGeneralWebhookUrl(), "");
});

test("valores antigos com duas contas: ficam guardados e ocultos para todas, sem apagar", async () => {
  const { a, b } = await duasContas();
  localStorage.setItem("vox-auto-replicate-enabled", "true");
  localStorage.setItem("vox-replication-webhook", "https://hooks.exemplo.test/antigo");
  localStorage.setItem("vox-linked-accounts-v1", JSON.stringify({ twitter: { handle: "conta_antiga" } }));
  assert.equal(linked.isAutoReplicationEnabled(), false, "a B não herda");
  assert.equal(linked.getGeneralWebhookUrl(), "");
  assert.deepEqual(Object.keys(linked.loadLinkedAccounts()), []);
  await localAccount.switchActiveAccount(a);
  assert.equal(linked.isAutoReplicationEnabled(), false, "a A também não: não há como saber de quem eram");
  assert.equal(linked.getGeneralWebhookUrl(), "");
  assert.equal(localStorage.getItem("vox-replication-webhook"), "https://hooks.exemplo.test/antigo", "mas não foram apagados");
  assert.equal(localStorage.getItem("vox-auto-replicate-enabled"), "true");
  void b;
});

test("apagar o webhook geral na conta única não o deixa voltar do valor antigo", async () => {
  wipeDevice();
  await localAccount.ensureLocalAccount();
  localStorage.setItem("vox-replication-webhook", "https://hooks.exemplo.test/antigo");
  linked.setGeneralWebhookUrl("");
  assert.equal(linked.getGeneralWebhookUrl(), "", "apagado, continua apagado");
});

test("trocar de conta no meio da cifra não grava os segredos de uma na chave da outra", async () => {
  const { a, b } = await duasContas();
  await localAccount.switchActiveAccount(a);
  linked.saveLinkedAccount("bsky", { handle: "a.bsky.social", appPassword: "SENHA-DA-A-NA-CIFRA" }); // a cifra começa e não é esperada
  await localAccount.switchActiveAccount(b); // a conta ativa muda enquanto a cifra da A está no ar
  await waitUntil(() => localStorage.getItem(`vox-linked-secrets:${a}`), 500); // a A pode ou não gravar, mas só na chave dela
  const gravado = Object.keys(localStorage).filter((k) => k.startsWith("vox-linked-secrets"));
  assert.equal(localStorage.getItem(`vox-linked-secrets:${b}`), null, "nada da A na chave da B");
  assert.equal(localStorage.getItem("vox-linked-secrets"), null, "nem na chave do aparelho");
  assert.ok(gravado.every((k) => k === `vox-linked-secrets:${a}`), `só a chave da A pode existir: ${gravado}`);
});

test("hidratar os segredos cifrados abre cada conta com os dela e não mistura", async () => {
  const { a, b } = await duasContas();
  await localAccount.switchActiveAccount(a);
  linked.saveLinkedAccount("bsky", { handle: "a.bsky.social", appPassword: "SENHA-DA-A" });
  await waitUntil(() => localStorage.getItem(`vox-linked-secrets:${a}`));
  const seladoA = localStorage.getItem(`vox-linked-secrets:${a}`);
  await localAccount.switchActiveAccount(b);
  linked.saveLinkedAccount("bsky", { handle: "b.bsky.social", appPassword: "SENHA-DA-B" });
  await waitUntil(() => localStorage.getItem(`vox-linked-secrets:${b}`));
  const seladoB = localStorage.getItem(`vox-linked-secrets:${b}`);
  clearLinkedSecrets(); // esquece a memória de todas as contas
  localStorage.setItem(`vox-linked-secrets:${a}`, seladoA);
  localStorage.setItem(`vox-linked-secrets:${b}`, seladoB);
  await linked.hydrateLinkedAccounts(); // conta ativa: B
  assert.equal(linked.loadLinkedAccounts().bsky?.appPassword, "SENHA-DA-B", "a B abre o dela");
  assert.equal(JSON.stringify(linked.loadLinkedAccounts()).includes("SENHA-DA-A"), false, "e não o da A");
  await localAccount.switchActiveAccount(a);
  await linked.hydrateLinkedAccounts();
  assert.equal(linked.loadLinkedAccounts().bsky?.appPassword, "SENHA-DA-A", "a A abre o dela");
  assert.equal(JSON.stringify(linked.loadLinkedAccounts()).includes("SENHA-DA-B"), false, "e não o da B");
});

test("com duas contas a chave antiga fica intacta byte a byte e nenhuma conta a lê, mesmo depois de gravarem as suas", async () => {
  const { a, b } = await duasContas();
  const vinculos = JSON.stringify({ twitter: { handle: "conta_antiga", webhook: "https://hooks.exemplo.test/tw-antigo" } });
  localStorage.setItem("vox-linked-accounts-v1", vinculos);
  localStorage.setItem("vox-replication-webhook", "https://hooks.exemplo.test/antigo");
  localStorage.setItem("vox-auto-replicate-enabled", "true");
  for (const id of [a, b]) {
    await localAccount.switchActiveAccount(id);
    assert.deepEqual(Object.keys(linked.loadLinkedAccounts()), [], "nenhuma conta lê os vínculos antigos");
    assert.equal(linked.getGeneralWebhookUrl(), "", "nem o webhook geral");
    assert.equal(linked.isAutoReplicationEnabled(), false, "nem a réplica ligada");
    linked.setGeneralWebhookUrl(`https://hooks.exemplo.test/geral-${id}`);
    linked.setAutoReplicationEnabled(true);
    linked.setAutoReplicationEnabled(false);
  }
  assert.equal(localStorage.getItem("vox-linked-accounts-v1"), vinculos, "vínculos antigos intactos");
  assert.equal(localStorage.getItem("vox-replication-webhook"), "https://hooks.exemplo.test/antigo", "webhook antigo intacto");
  assert.equal(localStorage.getItem("vox-auto-replicate-enabled"), "true", "réplica antiga intacta");
});

test("apagar o webhook geral da conta, havendo duas, não apaga a chave antiga e oculta", async () => {
  const { a } = await duasContas();
  await localAccount.switchActiveAccount(a);
  localStorage.setItem("vox-replication-webhook", "https://hooks.exemplo.test/antigo");
  linked.setGeneralWebhookUrl("https://hooks.exemplo.test/da-conta");
  linked.setGeneralWebhookUrl("");
  assert.equal(linked.getGeneralWebhookUrl(), "", "apagado na conta");
  assert.equal(localStorage.getItem(`vox-replication-webhook:${a}`), null, "a chave da conta saiu");
  assert.equal(localStorage.getItem("vox-replication-webhook"), "https://hooks.exemplo.test/antigo", "a antiga, oculta, não foi tocada");
});
