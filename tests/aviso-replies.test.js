import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";

const { buildAvisoShareText } = await import("../client/js/aviso.js");
const { countPastedReplies, replyChoice, splitReplyLine } = await import("../client/js/aviso-replies.js");

test("aviso-replies — os dois formatos de exportação e linha solta", () => {
  assert.deepEqual(splitReplyLine("[10/11/2026, 14:03] Maria: vou"), { sender: "Maria", message: "vou" });
  assert.deepEqual(splitReplyLine("10/11/2026 14:03 - João Silva: Ciente"), { sender: "João Silva", message: "Ciente" });
  assert.deepEqual(splitReplyLine("vou sim"), { sender: "", message: "vou sim" });
});

test("aviso-replies — palavras e emojis, com e sem acento", () => {
  const cases = {
    "Não vou poder": "nao-vou", "nao posso": "nao-vou", "❌": "nao-vou",
    "talvez": "talvez", "🤔": "talvez",
    "Vou!": "vou", "confirmo": "vou", "estarei lá": "vou", "🙋": "vou",
    "ciente": "ciente", "OK": "ciente", "✅": "ciente", "👍": "ciente",
    "bom dia a todos": "", "louvor": "",
  };
  for (const [message, choice] of Object.entries(cases)) assert.equal(replyChoice(message), choice, message);
});

test("aviso-replies — última resposta por nome, linhas ignoradas contadas, sem nomes no resultado", () => {
  const text = [
    "[10/11/2026, 14:03] Maria: talvez",
    "[10/11/2026, 15:10] Maria: vou",
    "10/11/2026 14:05 - João: ✅",
    "10/11/2026 14:06 - Ana: bom dia",
    "🙋",
    "🙋",
  ].join("\n");
  const result = countPastedReplies(text);
  assert.deepEqual(result.counts, { ciente: 1, vou: 3, talvez: 0, "nao-vou": 0 });
  assert.equal(result.counted, 4);
  assert.equal(result.ignored, 1);
  assert.ok(!JSON.stringify(result).includes("Maria"));
});

test("aviso-replies — resposta com código de outro aviso não conta", () => {
  const text = "[10/11/2026, 14:03] Maria: 🙋 Vou — A7F3\n[10/11/2026, 14:04] José: 🙋 Vou — ZZ99\n[10/11/2026, 14:05] Rita: vou";
  const result = countPastedReplies(text, "A7F3");
  assert.equal(result.counts.vou, 2);
  assert.equal(result.ignored, 1);
  assert.equal(countPastedReplies("").counted, 0);
});

test("aviso-replies — negação depois do verbo é 'não vou'", () => {
  for (const message of ["vou não", "Vou não, desculpa", "vou poder não", "posso não"]) assert.equal(replyChoice(message), "nao-vou", message);
  assert.equal(replyChoice("vou, não se preocupem"), "vou");
});

const aviso = (o = {}) => ({ title: "Vou contar com vocês", body: "Confirmo o som.\nTalvez chova, ok?", eventAt: Date.UTC(2026, 10, 15, 14), ...o });
const VAZIO = { ciente: 0, vou: 0, talvez: 0, "nao-vou": 0 };

test("aviso-replies — a própria mensagem do aviso, colada junto da conversa, não conta como resposta", () => {
  for (const [nome, a, code] of [["com data", aviso(), "A7F3"], ["sem data nem código", aviso({ eventAt: undefined }), ""]]) {
    const texto = buildAvisoShareText({ aviso: a, communityName: "Vila", code });
    for (const cabecalho of ["[10/11/2026, 14:00] Coord: ", "10/11/2026 14:00 - Coord: "]) {
      const conversa = `${cabecalho}${texto}\n[10/11/2026, 14:03] Maria: vou\n[10/11/2026, 14:04] José: não vou`;
      const { counts, counted } = countPastedReplies(conversa, code);
      assert.deepEqual(counts, { ...VAZIO, vou: 1, "nao-vou": 1 }, nome);
      assert.equal(counted, 2, nome);
    }
    assert.deepEqual(countPastedReplies(`${texto}\n🙋\nvou`, code).counts, { ...VAZIO, vou: 2 }, `${nome}, colado sem cabeçalho`);
  }
});

test("aviso-replies — quem mandou o aviso também pode responder, e um aviso cortado não engole a mensagem seguinte", () => {
  const texto = buildAvisoShareText({ aviso: aviso(), communityName: "Vila", code: "A7F3" }).split("\n").slice(0, 2).join("\n");
  const conversa = `[10/11/2026, 14:00] Coord: ${texto}\n[10/11/2026, 14:01] Coord: vou\ntalvez`;
  assert.deepEqual(countPastedReplies(conversa, "A7F3").counts, { ...VAZIO, vou: 1, talvez: 1 });
});
