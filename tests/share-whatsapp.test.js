import "../tests/setup.js";
import test from "node:test";
import assert from "node:assert/strict";

globalThis.document = globalThis.document || { querySelector: () => null, createElement: () => ({ classList: { add() {}, remove() {} }, remove() {} }), body: { appendChild() {} } };
globalThis.window.location = { origin: "http://127.0.0.1:8080", pathname: "/" };

const share = await import("../client/js/share.js");

test("convite de comunidade: wa.me com texto curto e o link público #/c/", () => {
  const msg = share.communityInviteMessage({ title: "Horta da Rua 5", communityId: "horta-5" });
  assert.equal(msg.url, "http://127.0.0.1:8080/#/c/horta-5");
  const link = share.whatsAppLink(msg);
  assert.ok(link.startsWith("https://wa.me/?text="));
  const text = decodeURIComponent(link.slice("https://wa.me/?text=".length));
  assert.equal(text, 'Entre na nossa comunidade "Horta da Rua 5" na Vox: http://127.0.0.1:8080/#/c/horta-5');
});

test("votação: o texto leva o link da pauta e nunca frase, chave ou convite", () => {
  const msg = share.proposalShareMessage({ title: "Trocar o horário\ndas reuniões", communityId: "horta-5", proposalId: "prop_1_ab" });
  const text = decodeURIComponent(share.whatsAppLink(msg).split("?text=")[1]);
  assert.ok(text.includes("http://127.0.0.1:8080/#/c/horta-5/proposal/prop_1_ab"));
  assert.ok(text.startsWith('Vote na votação "Trocar o horário das reuniões" na Vox:'));
  assert.doesNotMatch(text, /frase|senha|convite=|secret|chave/i);
});

test("título longo é cortado para a mensagem continuar curta", () => {
  const msg = share.communityInviteMessage({ title: "x".repeat(300), communityId: "c" });
  assert.ok(msg.text.length < 140);
});

test("sem navigator.share abre o wa.me; com navigator.share usa o compartilhamento do sistema", async () => {
  const opened = [];
  globalThis.window.open = (...a) => { opened.push(a); return {}; };
  const msg = share.communityInviteMessage({ title: "Horta", communityId: "h" });
  Object.defineProperty(globalThis, "navigator", { value: { share: undefined }, configurable: true });
  assert.equal(await share.shareViaWhatsApp(msg), true);
  assert.equal(opened.length, 1);
  assert.ok(opened[0][0].startsWith("https://wa.me/?text="));
  assert.match(opened[0][2], /noopener/);

  const sent = [];
  Object.defineProperty(globalThis, "navigator", { value: { share: async (d) => { sent.push(d); } }, configurable: true });
  assert.equal(await share.shareViaWhatsApp(msg), true);
  assert.equal(opened.length, 1);
  assert.deepEqual(sent[0].url, msg.url);
});
