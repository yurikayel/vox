/**
 * @file F110 (P0 de privacidade): com outra aba do Vox aberta, "Apagar chaves deste navegador" não adiantava. A outra aba via a
 * chave da conta sumir do `localStorage` e, no mesmo ciclo, recriava a identidade (`syncIdentity`) e reabria o cache e o cofre de
 * chaves: a conta apagada voltava em cerca de 1,5 s. Agora o apagamento avisa as outras abas ANTES de apagar (canal entre abas), e
 * a aba que fica para trás sai do app para uma página estática de "dados apagados" (nada regravado, nenhuma conexão aberta);
 * sem o canal, o sumiço da chave da conta no `localStorage` faz o mesmo aviso. Duas abas são simuladas: duas janelas de mentira
 * ligadas por um canal em memória, e o `localStorage` do teste é o armazenamento comum.
 */
import "./setup.js";
import test, { afterEach } from "node:test";
import assert from "node:assert/strict";
import { drainMicrotasks, waitUntil } from "./helpers/wait-until.js";
import * as onboarding from "../client/js/app/onboarding.js";
import * as tabSyncAtual from "../client/js/identity/tab-sync.js";

const ACCOUNT = "vox-local-account-v1";
const conta = () => JSON.stringify({ routeId: "vx_antiga", publicJwk: {}, privateJwk: {} });

let numeroDaAba = 0;
/** Cópia nova do módulo (uma aba tem o seu próprio estado: id, canal, "já soube do apagamento"). */
const moduloDeOutraAba = () => import(`../client/js/identity/tab-sync.js?aba=${(numeroDaAba += 1)}`);

/** Canal entre abas em memória: a mensagem de uma ponta chega às outras do mesmo nome, nunca a ela mesma. */
function criarBarramento() {
  const abertos = new Set();
  class Canal {
    static instancias = [];
    constructor(nome) { this.nome = nome; this.fechado = false; this.onmessage = null; this.enviadas = []; abertos.add(this); Canal.instancias.push(this); }
    postMessage(data) {
      this.enviadas.push(data);
      for (const outro of abertos) {
        if (outro !== this && outro.nome === this.nome && !outro.fechado) queueMicrotask(() => outro.onmessage?.({ data }));
      }
    }
    close() { this.fechado = true; abertos.delete(this); }
  }
  return Canal;
}

/** Janela de mentira de uma aba: guarda os ouvintes, registra para onde ela foi e quem deu `replace`. */
function criarAba(Canal) {
  const ouvintes = new Map();
  const win = {
    location: { hash: "#/", href: "https://vox.exemplo/app/index.html#/", replaced: [], replace(url) { this.replaced.push(url); } },
    BroadcastChannel: Canal,
    addEventListener(tipo, fn) { ouvintes.set(tipo, [...(ouvintes.get(tipo) || []), fn]); },
    dispararStorage(ev) { for (const fn of ouvintes.get("storage") || []) fn({ storageArea: globalThis.localStorage, ...ev }); },
  };
  return win;
}

afterEach(() => { localStorage.clear(); });

test("outra aba apagou a conta (a chave some do localStorage): esta aba sai para a página de dados apagados e não regrava a conta", async () => {
  const aba = await moduloDeOutraAba();
  const win = criarAba(criarBarramento());
  const recargas = [];
  localStorage.setItem(ACCOUNT, conta());
  aba.startTabSync({ win, storage: localStorage, onReload: (ctx) => recargas.push(ctx.reason) });

  localStorage.removeItem(ACCOUNT);
  win.dispararStorage({ key: ACCOUNT, newValue: null });
  await drainMicrotasks(50);

  assert.equal(win.location.replaced.length, 1, "a aba saiu do app uma vez só");
  assert.match(win.location.replaced[0], /^https:\/\/vox\.exemplo\/app\/dados-apagados\.html$/);
  assert.deepEqual(recargas, [], "não recarrega a identidade nem redesenha a rota (era aí que a conta voltava)");
  assert.equal(localStorage.getItem(ACCOUNT), null, "a conta apagada não foi regravada");
});

test("sem canal entre abas, `localStorage.clear()` em outra aba (chave nula) também faz esta aba sair", async () => {
  const aba = await moduloDeOutraAba();
  const win = criarAba(null);
  localStorage.setItem(ACCOUNT, conta());
  aba.startTabSync({ win, storage: localStorage, onReload: () => assert.fail("não pode recarregar") });
  localStorage.clear();
  win.dispararStorage({ key: null, newValue: null });
  await drainMicrotasks(50);
  assert.equal(win.location.replaced.length, 1);
});

test("o aviso do canal faz a outra aba sair, mesmo antes de ela ver a chave sumir", async () => {
  const Canal = criarBarramento();
  const quemApaga = await moduloDeOutraAba();
  const quemFica = await moduloDeOutraAba();
  const winA = criarAba(Canal);
  const winB = criarAba(Canal);
  localStorage.setItem(ACCOUNT, conta());
  quemApaga.startTabSync({ win: winA, storage: localStorage });
  quemFica.startTabSync({ win: winB, storage: localStorage, onReload: () => assert.fail("não pode recarregar") });

  quemApaga.announceDeviceWipe(winA);
  await drainMicrotasks(50);

  assert.equal(winB.location.replaced.length, 1, "a outra aba saiu");
  assert.equal(winA.location.replaced.length, 0, "quem apaga não sai (não recebe o próprio aviso)");
  assert.equal(localStorage.getItem(ACCOUNT) !== null, true, "o aviso por si só não apaga nada");
});

test("uma aba que já saiu ignora o resto (nem um segundo `replace`, nem recarga por mensagem de identidade)", async () => {
  const Canal = criarBarramento();
  const aba = await moduloDeOutraAba();
  const outra = await moduloDeOutraAba();
  const win = criarAba(Canal);
  const winOutra = criarAba(Canal);
  localStorage.setItem(ACCOUNT, conta());
  aba.startTabSync({ win, storage: localStorage, onReload: () => assert.fail("não pode recarregar") });
  outra.startTabSync({ win: winOutra, storage: localStorage });
  outra.announceDeviceWipe(winOutra);
  outra.announceDeviceWipe(winOutra);
  localStorage.removeItem(ACCOUNT);
  win.dispararStorage({ key: ACCOUNT, newValue: null });
  await drainMicrotasks(50);
  assert.equal(win.location.replaced.length, 1);
});

test("mudar outra chave de identidade (nome) com a conta no lugar não faz a aba sair: a sincronização normal segue", async () => {
  const aba = await moduloDeOutraAba();
  const win = criarAba(criarBarramento());
  localStorage.setItem(ACCOUNT, conta());
  aba.startTabSync({ win, storage: localStorage, onReload: () => {} });
  win.dispararStorage({ key: "vox-display-name", newValue: "Ana" });
  await drainMicrotasks(50);
  assert.equal(win.location.replaced.length, 0);
});

test("Apagar chaves deste navegador avisa as outras abas ANTES de apagar a conta", async () => {
  const Canal = criarBarramento();
  const winA = criarAba(Canal);
  const winB = criarAba(Canal);
  const quemFica = await moduloDeOutraAba();
  localStorage.setItem(ACCOUNT, conta());
  // a aba que apaga é a do app de verdade (o módulo que `wipeLocalDevice` usa)
  tabSyncAtual.startTabSync({ win: winA, storage: localStorage });
  quemFica.startTabSync({ win: winB, storage: localStorage, onReload: () => assert.fail("não pode recarregar") });
  let contaNoAviso = "?";
  const original = Canal.prototype.postMessage;
  Canal.prototype.postMessage = function postMessage(data) {
    if (data.kind === "wipe") contaNoAviso = localStorage.getItem(ACCOUNT);
    return original.call(this, data);
  };
  try {
    await onboarding.wipeLocalDevice();
    await drainMicrotasks(50);
  } finally {
    Canal.prototype.postMessage = original;
  }
  assert.notEqual(contaNoAviso, "?", "o apagamento mandou o aviso");
  assert.notEqual(contaNoAviso, null, "o aviso saiu antes de a conta sumir do localStorage");
  assert.equal(winB.location.replaced.length, 1, "a outra aba saiu do app");
  assert.equal(localStorage.getItem(ACCOUNT), null, "e a conta apagada continua apagada");
});

test("aba que não iniciou a sincronização, mas tem canal na janela: o aviso sai por um canal temporário e é fechado", async () => {
  const Canal = criarBarramento();
  const quemApaga = await moduloDeOutraAba(); // sem startTabSync: não tem canal próprio
  const quemFica = await moduloDeOutraAba();
  const winA = criarAba(Canal);
  const winB = criarAba(Canal);
  quemFica.startTabSync({ win: winB, storage: localStorage, onReload: () => assert.fail("não pode recarregar") });
  const antes = Canal.instancias.length;
  quemApaga.announceDeviceWipe(winA);
  await drainMicrotasks(50);
  assert.equal(winB.location.replaced.length, 1, "a outra aba recebeu o aviso");
  const temporario = Canal.instancias[antes];
  assert.equal(Canal.instancias.length, antes + 1, "um canal temporário foi aberto");
  assert.equal(temporario.fechado, true, "e fechado depois do aviso");
});

test("sem canal nenhum (nem iniciado, nem na janela), avisar não faz nada nem lança", async () => {
  const quemApaga = await moduloDeOutraAba();
  assert.doesNotThrow(() => quemApaga.announceDeviceWipe(criarAba(null)));
  assert.doesNotThrow(() => quemApaga.announceDeviceWipe(undefined));
});

test("mensagens do canal que não valem são ignoradas: vazia, de outra versão, da própria aba, e qualquer uma depois da saída", async () => {
  const Canal = criarBarramento();
  const aba = await moduloDeOutraAba();
  const win = criarAba(Canal);
  const recargas = [];
  localStorage.setItem(ACCOUNT, conta());
  aba.startTabSync({ win, storage: localStorage, onReload: (ctx) => recargas.push(ctx.reason) });
  const canal = Canal.instancias.at(-1);
  aba.announceDeviceWipe(win);
  const meuId = canal.enviadas[0].tabId;
  assert.ok(meuId, "a aba tem um id");
  const receber = async (data) => { await canal.onmessage({ data }); await drainMicrotasks(20); };
  await receber(null);
  await receber(undefined);
  await receber({ v: 2, kind: "wipe", tabId: "outra" });
  await receber({ v: 1, kind: "wipe", tabId: meuId });
  assert.equal(win.location.replaced.length, 0, "nenhuma dessas faz a aba sair");
  await receber({ v: 1, kind: "wipe", tabId: "outra" });
  assert.equal(win.location.replaced.length, 1, "a válida faz");
  await receber({ v: 1, kind: "route", tabId: "outra", hash: "#/depois-da-saida" });
  assert.equal(win.location.hash, "#/", "depois de sair a aba não segue mais a rota das outras");
  assert.deepEqual(recargas, []);
});

test("mensagem de identidade: com a conta no lugar recarrega a identidade; sem a conta a aba sai", async () => {
  const Canal = criarBarramento();
  const aba = await moduloDeOutraAba();
  const win = criarAba(Canal);
  const recargas = [];
  localStorage.setItem(ACCOUNT, conta());
  aba.startTabSync({ win, storage: localStorage, onReload: (ctx) => recargas.push(ctx.reason) });
  const canal = Canal.instancias.at(-1);
  canal.onmessage({ data: { v: 1, kind: "identity", tabId: "outra" } });
  await waitUntil(() => recargas.length === 1, 3000);
  assert.equal(recargas.join(","), "identity", "com a conta no lugar, a sincronização normal segue");
  assert.equal(win.location.replaced.length, 0);
  localStorage.removeItem(ACCOUNT);
  canal.onmessage({ data: { v: 1, kind: "identity", tabId: "outra" } });
  await waitUntil(() => win.location.replaced.length === 1, 3000);
  assert.equal(win.location.replaced.length, 1, "sem a conta a aba sai");
  assert.equal(recargas.join(","), "identity", "e não recarrega de novo");
});

test("evento de storage: de outra área é ignorado; chave da conta com a conta no lugar não faz sair; chave nula com a conta no lugar também não", async () => {
  const aba = await moduloDeOutraAba();
  const win = criarAba(criarBarramento());
  const recargas = [];
  localStorage.setItem(ACCOUNT, conta());
  aba.startTabSync({ win, storage: localStorage, onReload: (ctx) => recargas.push(ctx.reason) });
  localStorage.removeItem(ACCOUNT);
  win.dispararStorage({ storageArea: { outro: true }, key: ACCOUNT, newValue: null });
  await drainMicrotasks(50);
  assert.equal(win.location.replaced.length, 0, "evento de outra área de armazenamento não conta");
  localStorage.setItem(ACCOUNT, conta());
  win.dispararStorage({ key: ACCOUNT, newValue: conta() });
  win.dispararStorage({ key: null, newValue: null });
  await drainMicrotasks(50);
  assert.equal(win.location.replaced.length, 0, "com a conta no lugar, mudar a chave dela ou limpar sem apagá-la não faz a aba sair");
});

test("chave de identidade que não é a da conta, com a conta apagada: não é o apagamento do aparelho e a aba não sai", async () => {
  const aba = await moduloDeOutraAba();
  const win = criarAba(criarBarramento());
  aba.startTabSync({ win, storage: localStorage, onReload: () => {} });
  win.dispararStorage({ key: "vox-display-name", newValue: "Ana" });
  await drainMicrotasks(50);
  assert.equal(win.location.replaced.length, 0);
});
