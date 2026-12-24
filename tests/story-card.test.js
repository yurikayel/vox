/**
 * @file Imagem para Stories (`story-card.js`): só as palavras da pessoa, o endereço e a marca oficial, sem estourar a
 * largura, sem sobrepor blocos e sem partir emoji nem hashtag.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import * as storyCard from "../client/js/story-card.js";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "client");
const LINK = "https://yurikayel.github.io/vox/#/t/top_123";
const FAMILY = "👨‍👩‍👧‍👦";
const APP_WORDS = /soberan|algoritmo|mobiliza|vigil|aponte|participe|debate|cidadão vox|\bpor @|vox •|\p{Extended_Pictographic}/iu;

/** Largura de teste: 0,6 do corpo da fonte por unidade de texto (mais larga que a média real). */
const widthAt = (font, text) => text.length * Number(/(\d+)px/.exec(font)[1]) * 0.6;

/** Canvas falso que anota cada texto, retângulo e imagem com a fonte em uso. */
function fakeCanvas(calls) {
  const ctx = {
    font: "10px sans-serif",
    createLinearGradient: () => ({ addColorStop() {} }),
    fillRect: (x, y, w, h) => calls.push({ kind: "rect", x, y, w, h }),
    strokeRect() {},
    fillText: (text, x, y) => calls.push({ kind: "text", text, x, y, size: Number(/(\d+)px/.exec(ctx.font)[1]), w: widthAt(ctx.font, text) }),
    drawImage: (img, x, y, w, h) => calls.push({ kind: "image", src: img.src, x, y, w, h }),
    beginPath() {}, moveTo() {}, lineTo() {}, stroke() {},
    measureText: (text) => ({ width: widthAt(ctx.font, text) }),
  };
  return { width: 0, height: 0, getContext: () => ctx, toDataURL: () => "data:image/png;base64,x", toBlob: (cb) => cb(new Blob(["x"])) };
}

/** Roda `fn` com um documento falso e devolve o que foi desenhado. */
async function withCanvas(fn) {
  const calls = [];
  const prev = globalThis.document;
  globalThis.document = {
    createElement: (tag) => (tag === "canvas" ? fakeCanvas(calls) : { click() {} }),
    body: { appendChild() {}, removeChild() {} },
  };
  try {
    await fn();
  } finally {
    globalThis.document = prev;
  }
  return calls;
}

/** Desenha o post e devolve os textos, na ordem de leitura, e o que foi desenhado. */
async function draw(post) {
  const calls = await withCanvas(() => storyCard.renderStoryCardCanvas({ canonicalUrl: LINK, ...post }));
  const texts = calls.filter((c) => c.kind === "text").sort((a, b) => a.y - b.y);
  return { calls, texts, all: texts.map((t) => t.text).join("\n") };
}

/** Nenhum texto sai da margem nem encosta em outro texto ou no QR. */
function assertFits({ calls, texts }, label) {
  const qr = calls.filter((c) => c.kind === "rect" && c.w > 60 && c.w < 400);
  texts.forEach((t, i) => {
    assert.ok(t.x >= 40 && t.x + t.w <= storyCard.STORY_CARD_WIDTH - 40 + 0.01, `${label}: largura de "${t.text}"`);
    assert.ok(t.y - t.size >= 0 && t.y <= storyCard.STORY_CARD_HEIGHT, `${label}: altura de "${t.text}"`);
    for (const q of qr) {
      const apart = t.x >= q.x + q.w || t.x + t.w <= q.x || t.y <= q.y || t.y - t.size >= q.y + q.h;
      assert.ok(apart, `${label}: "${t.text}" sobre o QR`);
    }
    for (const o of texts.slice(i + 1)) {
      const apart = t.x >= o.x + o.w || t.x + t.w <= o.x || Math.abs(t.y - o.y) >= Math.min(t.size, o.size);
      assert.ok(apart, `${label}: "${t.text}" sobre "${o.text}"`);
    }
  });
}

const CASES = {
  comum: { title: "Horta do bairro", body: "Reunião na quadra às 10h. #Horta #Bairro", author: "Maria" },
  "texto longo": { title: "Título comprido da pessoa ".repeat(12), body: "Reunião na quadra para falar da horta. ".repeat(40), author: "Maria" },
  "palavra sem espaço": { title: "a".repeat(200), body: "b".repeat(900), author: "c".repeat(120) },
  "sem título": { title: "", body: "Só o texto que escrevi", author: "Maria" },
  "emoji da pessoa": { title: `Festa ${FAMILY.repeat(30)}`, body: `Vem ${"🎉".repeat(150)}`, author: `Lia ${FAMILY}` },
  "nome comprido": { title: "Horta", body: "Oi", author: "Maria Aparecida dos Santos Oliveira de Albuquerque e Silva Neta da Conceição" },
  "endereço longo": { title: "Horta", body: "Oi", author: "Maria", canonicalUrl: `${LINK}?c=${"comunidade-".repeat(20)}` },
  "endereço que não cabe no QR": { title: "Horta", body: "Oi", author: "Maria", canonicalUrl: `${LINK}?c=${"x".repeat(400)}` },
  "muitas hashtags": { title: "Horta", body: `Oi ${"palavra ".repeat(200)}${Array.from({ length: 30 }, (_, i) => `#Tag${"o".repeat(i)}`).join(" ")}`, author: "Maria" },
};

test("story-card - a imagem leva só as palavras da pessoa e o endereço", async () => {
  const { texts } = await draw({ title: "Horta do bairro", body: "Reunião na quadra.", author: "Maria" });
  const words = texts.map((t) => t.text);
  assert.deepEqual(words.slice(0, 3), ["Horta do bairro", "Reunião na quadra.", "Maria"]);
  assert.equal(words.slice(3).join(""), LINK);
});

test("story-card - post vazio não ganha título, autor nem chamado do app", async () => {
  assert.equal((await draw({})).texts.map((t) => t.text).join(""), LINK);
  assert.doesNotMatch((await draw(CASES["sem título"])).all, APP_WORDS);
});

test("story-card - nenhum texto estoura a largura nem sobrepõe outro bloco", async () => {
  for (const [label, post] of Object.entries(CASES)) assertFits(await draw(post), label);
});

test("story-card - o endereço aparece inteiro, mesmo quando não cabe no QR", async () => {
  for (const label of ["comum", "endereço longo", "endereço que não cabe no QR"]) {
    const post = CASES[label];
    const joined = (await draw(post)).texts.map((t) => t.text).join("");
    assert.ok(joined.endsWith(post.canonicalUrl || LINK), label);
  }
});

test("story-card - emoji composto da pessoa não é partido", async () => {
  const { all } = await draw(CASES["emoji da pessoa"]);
  assert.ok(all.includes(FAMILY));
  assert.doesNotMatch(all.replaceAll(FAMILY, "").replaceAll("🎉", ""), /\p{Extended_Pictographic}|\u200d/u);
});

test("story-card - hashtags da pessoa aparecem uma vez e inteiras", async () => {
  const { all } = await draw({ title: "Horta", body: `${"texto comprido ".repeat(80)}#Horta #Bairro`, author: "Maria" });
  assert.deepEqual(all.match(/#[A-Z]\w+/g), ["#Horta", "#Bairro"]);
  assert.equal((await draw(CASES.comum)).all.match(/#Horta/g).length, 1);
  const known = new Set(CASES["muitas hashtags"].body.match(/#\w+/g));
  for (const tag of (await draw(CASES["muitas hashtags"])).all.replace(LINK, "").match(/#Tag\w*/g)) assert.ok(known.has(tag), tag);
});

test("story-card - texto com < ou > da pessoa não some", async () => {
  assert.match((await draw({ title: "Oi", body: "Amo a horta <3 e a feira", author: "Maria" })).all, /<3 e a feira/);
});

test("story-card - wrapTextLines corta com reticências sem espaço antes e só quando falta texto", () => {
  const ctx = { measureText: (s) => ({ width: s.length * 10 }) };
  const lines = storyCard.wrapTextLines(ctx, "Esta é uma manchete muito longa que deve ser quebrada em várias linhas de teste", 120, 3);
  assert.equal(lines.length, 3);
  assert.match(lines[2], /\S…$/);
  for (const line of lines) assert.ok(line.length <= 12, line);
  assert.deepEqual(storyCard.wrapTextLines(ctx, "duas linhas", 60, 2), ["duas", "linhas"]);
});

test("story-card - dimensions are defined as 9:16 vertical standard", () => {
  assert.equal(storyCard.STORY_CARD_WIDTH, 540);
  assert.equal(storyCard.STORY_CARD_HEIGHT, 960);
});

test("story-card - a marca é o arquivo oficial do repositório; sem ele a imagem sai assim mesmo", async () => {
  const prev = globalThis.Image;
  try {
    for (const event of ["onload", "onerror"]) {
      globalThis.Image = class {
        set src(v) { this.url = v; queueMicrotask(() => this[event]()); }
        get src() { return this.url; }
      };
      const calls = await withCanvas(async () => assert.equal((await storyCard.copyStoryCardToClipboard({ id: "p1", title: "Oi" })).ok, true));
      const marks = calls.filter((c) => c.kind === "image");
      assert.equal(marks.length, event === "onload" ? 1 : 0);
      for (const m of marks) assert.ok(fs.existsSync(path.join(root, m.src)), m.src);
    }
  } finally {
    globalThis.Image = prev;
  }
});

test("story-card - sw.js caches story-card.js", () => {
  const sw = fs.readFileSync(path.join(root, "sw.js"), "utf8");
  assert.ok(sw.includes('"./js/story-card.js"'));
  assert.ok(sw.includes('"./icons/logo-mark.png"'));
});

test("story-card - post de duas linhas mostra o título uma vez; título cortado em 120 some e fica o texto", async () => {
  const two = (await draw({ title: "Mutirão no sábado", body: "Mutirão no sábado\nTragam luvas.", author: "Maria" })).texts.map((t) => t.text);
  assert.deepEqual(two.slice(0, 3), ["Mutirão no sábado", "Tragam luvas.", "Maria"]);
  const line = "Hoje a associação de moradores se reuniu na quadra para decidir como cuidar da horta comunitária durante todo o verão e quem fica com a chave";
  const { all } = await draw({ title: line.slice(0, 120), body: line, author: "Maria" });
  assert.equal(all.match(/Hoje a/g).length, 1);
  assert.match(all.replace(/\n/g, " "), /quem fica com a chave/);
});

test("story-card - usa o nome da pessoa e nunca o código vx_", async () => {
  const named = await draw({ title: "Oi", author: "vx_abc123def456", authorDisplay: "Maria" });
  assert.deepEqual(named.texts.slice(0, 2).map((t) => t.text), ["Oi", "Maria"]);
  assert.doesNotMatch((await draw({ title: "Oi", author: "vx_abc123def456", authorDisplay: "" })).all, /vx_/);
});
