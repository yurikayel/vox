/**
 * @file Guarda de classe do contrato de posse do `peerId` na sinalização: os três relays (Python, Rust, Deno) e o
 * cliente têm de falar o mesmo contrato. Um runtime que volte a sobrescrever o par ativo, ou a repassar no
 * `peer-joined` o endereço/chave que o cliente declarou, reprova aqui.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const ler = (caminho) => readFileSync(new URL(`../${caminho}`, import.meta.url), "utf8");

const RELAYS = {
  python: ler("relay/signaling.py"),
  rust: ler("rust/vox-node/src/session.rs") + ler("rust/vox-node/src/registry.rs"),
  deno: ler("relay/deno-signaling.js"),
};

for (const [nome, fonte] of Object.entries(RELAYS)) {
  test(`${nome}: recusa o peerId ativo sem prova de posse e entrega token de retomada`, () => {
    assert.match(fonte, /peer_id_in_use/);
    assert.match(fonte, /resume_?[Tt]oken/);
  });
}

test("python: o peer-joined sai do que o relay guardou, não do que o cliente declarou", () => {
  const trecho = RELAYS.python.slice(RELAYS.python.indexOf('"type": "peer-joined"'));
  assert.doesNotMatch(trecho.slice(0, 200), /"address":\s*address\b/);
  assert.doesNotMatch(trecho.slice(0, 200), /"dmPub":\s*dm_pub\b/);
});

test("deno: o peer-joined não usa msg.address nem msg.dmPub", () => {
  const i = RELAYS.deno.indexOf('type: "peer-joined"');
  assert.ok(i > 0);
  assert.doesNotMatch(RELAYS.deno.slice(i, i + 400), /msg\.(address|dmPub)/);
});

test("rust: o peer-joined usa a identidade devolvida pelo registro", () => {
  assert.match(RELAYS.rust, /&registered\.address/);
  assert.doesNotMatch(RELAYS.rust, /broadcast_peer_joined\([^)]*address\.clone\(\)/s);
});

test("cliente: devolve o resumeToken ao reconectar", () => {
  const cliente = ler("client/js/webrtc-signaling-ws.js");
  assert.match(cliente, /resumeToken/);
  assert.match(cliente, /peer_id_in_use/);
});
