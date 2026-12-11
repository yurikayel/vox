/**
 * @file `isLocalDevOrigin` e o relay padrão de `inbox.js`: loopback só em origem local, nunca em produção.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import * as inbox from "../client/js/inbox.js";

const realLocation = globalThis.location;

/**
 * Roda `fn` com `location` trocada.
 * @param {object|undefined} loc Valor de `globalThis.location`.
 * @param {() => void} fn Corpo.
 */
function withLocation(loc, fn) {
  globalThis.location = loc;
  localStorage.clear();
  try {
    fn();
  } finally {
    globalThis.location = realLocation;
  }
}

const LOCAIS = ["localhost", "LOCALHOST", "app.localhost", "127.0.0.1", "127.1.2.3", "::1", "[::1]"];
const REMOTOS = ["vox.exemplo.org", "localhost.exemplo.org", "notlocalhost", "128.0.0.1", "127.0.0.1.exemplo.org", "1270.0.0.1", "[::2]"];

test("isLocalDevOrigin: hosts locais são verdadeiros", () => {
  for (const hostname of LOCAIS) {
    withLocation({ hostname }, () => assert.equal(inbox.isLocalDevOrigin(), true, hostname));
  }
});

test("isLocalDevOrigin: hosts de produção são falsos", () => {
  for (const hostname of REMOTOS) {
    withLocation({ hostname }, () => assert.equal(inbox.isLocalDevOrigin(), false, hostname));
  }
});

test("isLocalDevOrigin: sem location ou sem hostname conta como local (testes em Node)", () => {
  withLocation(undefined, () => assert.equal(inbox.isLocalDevOrigin(), true));
  withLocation({}, () => assert.equal(inbox.isLocalDevOrigin(), true));
  withLocation({ hostname: "" }, () => assert.equal(inbox.isLocalDevOrigin(), true));
});

test("relay padrão: loopback em origem local, vazio em produção", () => {
  withLocation({ hostname: "localhost" }, () => {
    assert.equal(inbox.getRelayHttpUrl(), "http://127.0.0.1:3920");
    assert.deepEqual(inbox.getRelayHttpUrls(), ["http://127.0.0.1:3920"]);
    assert.deepEqual(inbox.getRelayHttpUrls(" "), ["http://127.0.0.1:3920"]);
  });
  withLocation({ hostname: "vox.exemplo.org" }, () => {
    assert.equal(inbox.getRelayHttpUrl(), "");
    assert.deepEqual(inbox.getRelayHttpUrls(), []);
    assert.deepEqual(inbox.getRelayHttpUrls(" "), []);
  });
});

test("relay configurado vale em produção; buddy só entra se for diferente", () => {
  withLocation({ hostname: "vox.exemplo.org" }, () => {
    inbox.saveRelayHttpUrl("https://relay.exemplo.org");
    assert.deepEqual(inbox.getRelayHttpUrls(), ["https://relay.exemplo.org"]);
    inbox.saveRelayBuddyHttpUrl("https://buddy.exemplo.org");
    assert.deepEqual(inbox.getRelayHttpUrls(), ["https://relay.exemplo.org", "https://buddy.exemplo.org"]);
    assert.deepEqual(inbox.getRelayHttpUrls("relay2.exemplo.org"), ["http://relay2.exemplo.org"]);
  });
});
