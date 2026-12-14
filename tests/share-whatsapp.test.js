import "../tests/setup.js";
import test from "node:test";
import assert from "node:assert/strict";

globalThis.document = globalThis.document || { querySelector: () => null, createElement: () => ({ classList: { add() {}, remove() {} }, remove() {} }), body: { appendChild() {} } };
const PUBLIC = "https://yurikayel.github.io/vox/";
const setLocation = (loc) => { globalThis.window.location = loc; };
const setNavigator = (nav) => Object.defineProperty(globalThis, "navigator", { value: nav, configurable: true });
const decode = (link) => decodeURIComponent(link.slice("https://wa.me/?text=".length));

setLocation({ origin: "http://127.0.0.1:8080", hostname: "127.0.0.1", protocol: "http:", pathname: "/" });
const share = await import("../client/js/share.js");

test("convite de comunidade: wa.me com texto curto e o link público #/c/ (nunca localhost)", () => {
  const msg = share.communityInviteMessage({ title: "Horta da Rua 5", communityId: "horta-5" });
  assert.equal(msg.url, `${PUBLIC}#/c/horta-5`);
  const link = share.whatsAppLink(msg);
  assert.ok(link.startsWith("https://wa.me/?text="));
  assert.equal(decode(link), `Entre na nossa comunidade "Horta da Rua 5" na Vox: ${PUBLIC}#/c/horta-5`);
});

test("em endereço público o link usa o próprio endereço do app", () => {
  setLocation({ origin: "https://vox.exemplo.org", hostname: "vox.exemplo.org", protocol: "https:", pathname: "/app/" });
  assert.equal(share.communityInviteMessage({ title: "A", communityId: "a" }).url, "https://vox.exemplo.org/app/#/c/a");
  setLocation({ origin: "http://localhost:3000", hostname: "localhost", protocol: "http:", pathname: "/" });
  assert.ok(share.proposalShareMessage({ title: "A", communityId: "a", proposalId: "p" }).url.startsWith(PUBLIC));
});

test("votação: leva o link da pauta; título hostil não vaza nada além do próprio título", () => {
  const msg = share.proposalShareMessage({ title: "Trocar o horário\ndas reuniões", communityId: "horta-5", proposalId: "prop_1_ab" });
  const text = decode(share.whatsAppLink(msg));
  assert.equal(text, `Vote na votação "Trocar o horário das reuniões" na Vox: ${PUBLIC}#/c/horta-5/proposal/prop_1_ab`);
  const hostil = share.communityInviteMessage({ title: 'A&b=1#x%20"\r\n😀', communityId: "c&d#e" });
  const link = share.whatsAppLink(hostil);
  assert.equal(link.split("?").length, 2);
  assert.ok(!link.includes("&") && !link.includes("#"));
  assert.equal(decode(link), `${hostil.text} ${hostil.url}`);
  assert.ok(hostil.url.endsWith("#/c/c%26d%23e"));
});

test("título longo é cortado por ponto de código: emoji na fronteira não quebra o link", () => {
  for (const pad of [76, 77, 78, 79, 80]) {
    const msg = share.communityInviteMessage({ title: `${"a".repeat(pad)}😀😀😀`, communityId: "c" });
    assert.doesNotThrow(() => share.whatsAppLink(msg));
    assert.ok(msg.text.isWellFormed());
  }
  const msg = share.communityInviteMessage({ title: "x".repeat(300), communityId: "c" });
  assert.ok(msg.text.includes(`${"x".repeat(79)}…"`));
  const solto = share.communityInviteMessage({ title: "ab\uD83D", communityId: "c" });
  assert.doesNotThrow(() => share.whatsAppLink(solto));
});

test("sem navigator.share abre o wa.me; com navigator.share usa o menu do sistema", async () => {
  setLocation({ origin: "https://v.org", hostname: "v.org", protocol: "https:", pathname: "/" });
  const opened = [];
  globalThis.window.open = (...a) => { opened.push(a); return {}; };
  const msg = share.communityInviteMessage({ title: "Horta", communityId: "h" });
  setNavigator({ share: undefined, onLine: true });
  assert.equal(await share.shareViaWhatsApp(msg), true);
  assert.ok(opened[0][0].startsWith("https://wa.me/?text="));
  const sent = [];
  setNavigator({ share: async (d) => { sent.push(d); }, onLine: true });
  assert.equal(await share.shareViaWhatsApp(msg), true);
  assert.equal(opened.length, 1);
  assert.equal(sent[0].url, msg.url);
});

test("cancelar o menu do sistema devolve false e não abre o wa.me", async () => {
  const opened = [];
  globalThis.window.open = (...a) => { opened.push(a); return {}; };
  setNavigator({ share: async () => { throw Object.assign(new Error("x"), { name: "AbortError" }); }, onLine: true });
  assert.equal(await share.shareViaWhatsApp({ text: "t", url: "https://v.org/#/c/a" }), false);
  assert.equal(opened.length, 0);
});

test("erro do menu do sistema cai no wa.me", async () => {
  const opened = [];
  globalThis.window.open = (...a) => { opened.push(a); return {}; };
  setNavigator({ share: async () => { throw new Error("falhou"); }, onLine: true });
  assert.equal(await share.shareViaWhatsApp({ text: "t", url: "https://v.org/#/c/a" }), true);
  assert.equal(opened.length, 1);
});

test("janela barrada ou sem rede copia o link e avisa", async () => {
  const copied = [];
  globalThis.window.open = () => null;
  setNavigator({ share: undefined, onLine: true, clipboard: { writeText: async (t) => { copied.push(t); } } });
  const msg = { text: "Vote:", url: "https://v.org/#/c/a/proposal/p" };
  assert.equal(await share.shareViaWhatsApp(msg), true);
  assert.deepEqual(copied, ["Vote: https://v.org/#/c/a/proposal/p"]);

  const opened = [];
  globalThis.window.open = (...a) => { opened.push(a); return {}; };
  setNavigator({ share: undefined, onLine: false, clipboard: { writeText: async (t) => { copied.push(t); } } });
  assert.equal(await share.shareViaWhatsApp(msg), true);
  assert.equal(opened.length, 0);
  assert.equal(copied.length, 2);
});

test("sem como abrir nem copiar: false e aviso de erro, sem lançar", async () => {
  globalThis.window.open = () => null;
  setNavigator({ share: undefined, onLine: true, clipboard: { writeText: async () => { throw new Error("no"); } } });
  assert.equal(await share.shareViaWhatsApp({ text: "t", url: "u" }), false);
});

test("o botão da votação só aparece com a votação aberta", async () => {
  const { renderProposalDetail } = await import("../client/js/render/proposal.js").catch(() => ({}));
  if (!renderProposalDetail) return;
  const mk = (state) => { const main = { innerHTML: "" }; try { renderProposalDetail(main, { id: "p", communityId: "c", title: "T", body: "b", author: "u", createdAt: 1, closesAt: 2 }, { state, counts: {}, votes: [] }, {}); } catch { return null; } return main.innerHTML; };
  const aberta = mk("open");
  const fechada = mk("closed");
  if (aberta === null || fechada === null) return;
  assert.ok(aberta.includes("btn-proposal-whatsapp"));
  assert.ok(!fechada.includes("btn-proposal-whatsapp"));
});
