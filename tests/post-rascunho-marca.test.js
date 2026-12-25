/**
 * @file O compositor diz ao aviso de versão nova o que a recarga perde: diz onde cada campo é gravado (`data-draft-at`),
 * para conferir na hora, e registra o que, sem espaço, existe só na aba.
 */
import "./setup.js";
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { FakeEl, installFakeDocument } from "./helpers/cov-t4-dom.mjs";

/** O registro do compositor em `voxUpdate.keepsDraft`, feito na primeira montagem. */
let keptPost = null;
globalThis.voxUpdate = { keepsDraft: (key, find) => { if (key === "post") keptPost = find; }, explain: () => "" };
const composer = await import("../client/js/app/inline-composer.js");
const account = await import("../client/js/identity/index.js");

const IDS = ["feed-inline-composer", "form-inline-topic", "inline-topic-body", "inline-topic-comm", "btn-inline-draft-discard"];
const FULL = () => { throw Object.assign(new Error("cheio"), { name: "QuotaExceededError" }); };
let dom = null;
/** Onde o texto da Ágora é gravado. */
const textAt = (id) => JSON.stringify([`vox-post-drafts-v1:${id}`, "c:", "text"]);

/** A conferência que o aviso faz: o aparelho tem agora o texto deste campo? */
function isOnDevice(field) {
  if (!field.dataset.draftAt) return false;
  const [key, place, name] = JSON.parse(field.dataset.draftAt);
  return JSON.parse(localStorage.getItem(key) || "{}")[place]?.[name] === field.value;
}

/** Monta um compositor novo; `comm` é a comunidade que a tela já preencheu. */
function mount(comm = "") {
  dom?.restore();
  dom = installFakeDocument();
  const [root, form, body, commField, discard] = IDS.map((id) => new FakeEl(id));
  dom.add(root, form, body, commField, discard);
  root.isConnected = true;
  commField.value = comm;
  composer.attachInlineComposerHandlers(() => {});
  return { root, body, comm: commField, discard, onDevice: () => [body, commField].map(isOnDevice) };
}
/** Escreve e espera a gravação. */
async function write(m, text) {
  m.body.value = text;
  await m.body.fire("input");
  mock.timers.tick(500);
}

test.before(() => account.ensureLocalAccount());
test.beforeEach(() => mock.timers.enable({ apis: ["setTimeout"] }));
test.afterEach(() => mock.timers.reset());
test.after(() => dom?.restore());

test("o campo diz onde é gravado, e só confere com o aparelho o que foi gravado de fato", async () => {
  const original = localStorage.setItem;
  try {
    const m = mount();
    m.comm.value = "horta";
    m.body.value = "mudas";
    await m.body.fire("input");
    assert.deepEqual(m.onDevice(), [false, false], "ainda na espera");
    mock.timers.tick(500);
    assert.deepEqual(m.onDevice(), [true, true]);
    m.comm.value = "teatro";
    await m.comm.fire("input");
    assert.deepEqual(m.onDevice(), [true, false], "a comunidade nova espera gravação");
    mock.timers.tick(500);
    localStorage.setItem = FULL;
    await write(m, "mudas de couve");
    assert.deepEqual(m.onDevice(), [false, true], "armazenamento cheio: o texto novo não está lá");
    await write(m, "mudas");
    assert.deepEqual(m.onDevice(), [true, true], "voltou ao que está gravado");
    localStorage.setItem = original;
    await write(m, "mudas de couve e salsa");
    const back = mount();
    assert.deepEqual([back.body.value, back.onDevice()[0]], ["mudas de couve e salsa", true]);
    await back.discard.fire("click");
    const c = mount("teatro");
    await write(c, "ensaio");
    assert.deepEqual([c.onDevice()[0], c.comm.dataset.draftAt], [true, undefined], "a comunidade trocada ali não é gravada");
  } finally {
    localStorage.setItem = original;
  }
});

test("armazenamento cheio: cada texto que só existe na aba entra na conta, menos o que está à vista", async () => {
  const original = localStorage.setItem;
  const ana = account.getCachedRouteIdSync();
  localStorage.removeItem(`vox-post-drafts-v1:${ana}`);
  try {
    localStorage.setItem = (key, value) => (key.startsWith("vox-post-drafts") ? FULL() : original.call(localStorage, key, value));
    globalThis.location = { hash: "#/" };
    await write(mount(), "da Ágora");
    assert.deepEqual(keptPost(), [], "na tela, quem conta é o campo");
    globalThis.location.hash = "#/create/teatro";
    const m = mount("teatro");
    await write(m, "do teatro");
    const [agora, ...rest] = keptPost();
    assert.deepEqual(rest, [], "o do teatro está à vista");
    assert.deepEqual(agora, { what: "o post que estava escrevendo", href: "#/", stored: textAt(ana), text: "da Ágora" });
    m.root.isConnected = false;
    assert.deepEqual(keptPost().map((d) => d.href), ["#/", "#/create/teatro"]);

    await account.createAdditionalAccount({ displayName: "Bia" });
    const deOutra = keptPost();
    assert.deepEqual(deOutra.map((d) => [d.what, d.href]), Array(2).fill(["um post de outra conta deste aparelho", undefined]));
    assert.doesNotMatch(deOutra.map((d) => d.what).join(), /Ágora|teatro/, "sem mostrar o texto");
  } finally {
    localStorage.setItem = original;
  }
});
