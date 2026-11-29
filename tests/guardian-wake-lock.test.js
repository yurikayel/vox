/**
 * @file Guardião na Tomada (REV-15), Wake Lock: aquisição, re-aquisição quando a aba volta, recusa, falta de suporte e
 * remoção do listener. Navegador e documento de mentira; nada toca a rede nem o DOM real.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { drainMicrotasks } from "./helpers/wait-until.js";
import { createWakeLockKeeper, WAKE_LOCK_STATES } from "../client/js/guardian/wake-lock.js";

/** Documento de mentira com `visibilitychange`. */
function fakeDoc() {
  const listeners = new Set();
  return {
    visibilityState: "visible",
    addEventListener: (t, fn) => t === "visibilitychange" && listeners.add(fn),
    removeEventListener: (t, fn) => t === "visibilitychange" && listeners.delete(fn),
    count: () => listeners.size,
    set(v) {
      this.visibilityState = v;
      for (const fn of [...listeners]) fn();
    },
  };
}

/** Navegador de mentira: cada `request` devolve um sentinela que o teste pode soltar como o sistema faria. */
function fakeNav({ reject = false } = {}) {
  const sentinels = [];
  return {
    sentinels,
    wakeLock: {
      request: async (type) => {
        if (reject) throw new Error("NotAllowedError");
        const handlers = [];
        const s = {
          type,
          released: false,
          addEventListener: (_n, fn) => handlers.push(fn),
          release: async () => {
            s.released = true;
          },
          systemRelease() {
            s.released = true;
            handlers.forEach((fn) => fn());
          },
        };
        sentinels.push(s);
        return s;
      },
    },
  };
}

const tick = () => drainMicrotasks();

test("liga: pede o bloqueio de tela uma vez e fica em held", async () => {
  const nav = fakeNav();
  const doc = fakeDoc();
  const k = createWakeLockKeeper({ nav, doc });
  assert.equal(k.state(), WAKE_LOCK_STATES.IDLE);
  assert.equal(await k.start(), "held");
  assert.equal(nav.sentinels.length, 1);
  assert.equal(nav.sentinels[0].type, "screen");
  assert.equal(await k.start(), "held");
  assert.equal(nav.sentinels.length, 1, "ligar de novo não pede outro bloqueio");
});

test("o sistema solta o bloqueio ao esconder a aba e a volta da aba pede de novo", async () => {
  const nav = fakeNav();
  const doc = fakeDoc();
  const k = createWakeLockKeeper({ nav, doc });
  await k.start();
  doc.set("hidden");
  assert.equal(nav.sentinels.length >= 1, true, "o bloqueio foi pedido antes de o sistema soltar");
  nav.sentinels[0].systemRelease();
  assert.equal(k.state(), "released");
  doc.set("hidden");
  await tick();
  assert.equal(nav.sentinels.length, 1, "com a aba escondida não pede");
  doc.set("visible");
  await tick();
  assert.equal(nav.sentinels.length, 2, "a volta da aba pede de novo");
  assert.equal(k.state(), "held");
});

test("ligar com a aba escondida não pede (o navegador recusaria): fica released até a aba voltar", async () => {
  const nav = fakeNav();
  const doc = fakeDoc();
  doc.visibilityState = "hidden";
  const k = createWakeLockKeeper({ nav, doc });
  assert.equal(await k.start(), "released");
  assert.equal(nav.sentinels.length, 0, "nenhum pedido com a aba escondida");
  doc.set("visible");
  await tick();
  assert.equal(nav.sentinels.length, 1);
  assert.equal(k.state(), "held");
});

test("o aviso tardio de um bloqueio antigo não derruba o bloqueio novo", async () => {
  const nav = fakeNav();
  const doc = fakeDoc();
  const k = createWakeLockKeeper({ nav, doc });
  await k.start();
  assert.equal(nav.sentinels.length >= 1, true, "o bloqueio foi pedido antes de o sistema soltar");
  nav.sentinels[0].systemRelease();
  doc.set("visible");
  await tick();
  assert.equal(k.state(), "held");
  assert.equal(nav.sentinels.length >= 1, true, "o bloqueio foi pedido antes de o sistema soltar");
  nav.sentinels[0].systemRelease();
  assert.equal(k.state(), "held", "o sentinela antigo já não vale");
  assert.equal(nav.sentinels.length, 2);
});

test("ligar de novo depois de denied não repete o pedido; só a volta da aba tenta", async () => {
  let pedidos = 0;
  const nav = {
    wakeLock: {
      request: async () => {
        pedidos += 1;
        throw new Error("NotAllowedError");
      },
    },
  };
  const k = createWakeLockKeeper({ nav, doc: fakeDoc() });
  await k.start();
  await k.start();
  assert.equal(pedidos, 1);
});

test("a volta da aba com o bloqueio ainda preso não pede outro", async () => {
  const nav = fakeNav();
  const doc = fakeDoc();
  const k = createWakeLockKeeper({ nav, doc });
  await k.start();
  doc.set("visible");
  await tick();
  assert.equal(nav.sentinels.length, 1);
});

test("recusa do navegador vira denied, sem lançar, e a volta da aba tenta de novo", async () => {
  const nav = fakeNav({ reject: true });
  const doc = fakeDoc();
  const k = createWakeLockKeeper({ nav, doc });
  assert.equal(await k.start(), "denied");
  nav.wakeLock.request = fakeNav().wakeLock.request;
  doc.set("visible");
  await tick();
  assert.equal(k.state(), "held");
});

test("sem navigator.wakeLock: unsupported, sem lançar e sem ligar listener", async () => {
  const doc = fakeDoc();
  for (const nav of [{}, { wakeLock: {} }, undefined]) {
    const k = createWakeLockKeeper({ nav, doc });
    assert.equal(await k.start(), "unsupported");
    assert.equal(doc.count(), 0, "nenhum listener ligado logo depois do start");
    k.stop();
  }
  assert.equal(doc.count(), 0);
});

test("stop solta o bloqueio, remove o listener e volta a idle; depois disso a aba não pede nada", async () => {
  const nav = fakeNav();
  const doc = fakeDoc();
  const avisos = [];
  const k = createWakeLockKeeper({ nav, doc, onChange: (s) => avisos.push(s) });
  await k.start();
  assert.equal(doc.count(), 1);
  k.stop();
  assert.equal(doc.count(), 0, "sem listener sobrando");
  assert.equal(nav.sentinels[0].released, true);
  assert.equal(k.state(), "idle");
  doc.set("visible");
  await tick();
  assert.equal(nav.sentinels.length, 1);
  assert.deepEqual(avisos, ["held", "idle"]);
});

test("stop durante o pedido em andamento solta o bloqueio que chegar depois", async () => {
  const nav = fakeNav();
  const doc = fakeDoc();
  const k = createWakeLockKeeper({ nav, doc });
  const ligando = k.start();
  k.stop();
  await ligando;
  await tick();
  assert.equal(k.state(), "idle");
  assert.ok(nav.sentinels.every((s) => s.released), "nenhum bloqueio fica preso");
});

test("um aviso de mudança que lança não derruba o controlador", async () => {
  const k = createWakeLockKeeper({
    nav: fakeNav(),
    doc: fakeDoc(),
    onChange: () => {
      throw new Error("x");
    },
  });
  assert.equal(await k.start(), "held");
});

/** Navegador de mentira em que o teste decide quando cada pedido é atendido ou recusado. */
function slowNav() {
  const pedidos = [];
  const sentinels = [];
  return {
    pedidos,
    sentinels,
    wakeLock: { request: () => new Promise((resolve, reject) => pedidos.push({ resolve, reject })) },
    atende(i = pedidos.length - 1, release = async () => {}) {
      const s = { released: false, addEventListener() {}, release: async () => { s.released = true; await release(); } };
      sentinels.push(s);
      pedidos[i].resolve(s);
      return s;
    },
  };
}

test("visibilitychange com o pedido em andamento não pede de novo", async () => {
  const nav = slowNav();
  const doc = fakeDoc();
  const k = createWakeLockKeeper({ nav, doc });
  const ligando = k.start();
  doc.set("visible");
  doc.set("visible");
  await tick();
  assert.equal(nav.pedidos.length, 1, "um pedido só enquanto o primeiro não volta");
  nav.atende();
  assert.equal(await ligando, "held");
  assert.equal(nav.pedidos.length, 1);
  k.stop();
  assert.equal(nav.sentinels[0].released, true, "e nenhum sentinela vaza");
});

test("stop e start de novo: o reinício pede o bloqueio outra vez e fica held", async () => {
  const nav = fakeNav();
  const doc = fakeDoc();
  const k = createWakeLockKeeper({ nav, doc });
  await k.start();
  k.stop();
  assert.equal(k.state(), "idle");
  assert.equal(await k.start(), "held");
  assert.equal(nav.sentinels.length, 2, "o 2º start pede de novo");
  assert.equal(nav.sentinels[0].released, true);
  assert.equal(nav.sentinels[1].released, false);
  assert.equal(doc.count(), 1);
});

test("pedido recusado depois do stop não vira denied: continua idle", async () => {
  const nav = slowNav();
  const k = createWakeLockKeeper({ nav, doc: fakeDoc() });
  const ligando = k.start();
  k.stop();
  nav.pedidos[0].reject(new Error("NotAllowedError"));
  await ligando;
  await tick();
  assert.equal(k.state(), "idle");
});

test("sentinela cujo release rejeita não deixa promessa solta nem derruba o stop", async () => {
  let solta = 0;
  const onRejeicao = () => {
    solta += 1;
  };
  process.on("unhandledRejection", onRejeicao);
  try {
    const nav = slowNav();
    const k = createWakeLockKeeper({ nav, doc: fakeDoc() });
    const ligando = k.start();
    nav.atende(0, async () => {
      throw new Error("release falhou");
    });
    await ligando;
    assert.doesNotThrow(() => k.stop());
    assert.equal(k.state(), "idle");
    await tick();
    await new Promise((r) => setImmediate(r));
    assert.equal(solta, 0, "nenhuma promessa rejeitada ficou solta");
  } finally {
    process.off("unhandledRejection", onRejeicao);
  }
});
