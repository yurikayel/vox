/**
 * @file O compositor diz ao aviso de versão nova o que a recarga perde: marca o campo só quando o texto está gravado no aparelho
 * (`data-draft-saved`) e registra o que, sem espaço, existe só na aba.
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

/** Monta um compositor novo; `comm` é a comunidade que a tela já preencheu. */
function mount(comm = "") {
  dom?.restore();
  dom = installFakeDocument();
  const [root, form, body, commField, discard] = IDS.map((id) => new FakeEl(id));
  dom.add(root, form, body, commField, discard);
  root.isConnected = true;
  commField.value = comm;
  composer.attachInlineComposerHandlers(() => {});
  return { root, body, comm: commField, discard, marks: () => [body.dataset.draftSaved, commField.dataset.draftSaved] };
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

test("o campo só leva a marca de gravado quando o texto está de fato no aparelho", async () => {
  const original = localStorage.setItem;
  try {
    const m = mount();
    m.comm.value = "horta";
    m.body.value = "mudas";
    await m.body.fire("input");
    assert.deepEqual(m.marks(), ["", ""], "ainda na espera");
    mock.timers.tick(500);
    assert.deepEqual(m.marks(), ["1", "1"]);
    m.comm.value = "teatro";
    await m.comm.fire("input");
    assert.deepEqual(m.marks(), ["", ""], "mudar só a comunidade também espera gravação");
    mock.timers.tick(500);
    localStorage.setItem = FULL;
    await write(m, "mudas de couve");
    assert.deepEqual(m.marks(), ["", ""], "armazenamento cheio: a marca sai");
    localStorage.setItem = original;
    await write(m, "mudas de couve e salsa");
    assert.deepEqual(m.marks(), ["1", "1"], "voltou a caber");
    const back = mount();
    assert.equal(back.body.dataset.draftSaved, "1", "o rascunho que volta já está gravado");
    await back.discard.fire("click");
    assert.equal(back.body.dataset.draftSaved, "");
    const c = mount("teatro");
    await write(c, "ensaio");
    assert.deepEqual([c.body.dataset.draftSaved, c.comm.dataset.draftSaved], ["1", undefined], "a comunidade trocada ali não é gravada");
  } finally {
    localStorage.setItem = original;
  }
});

test("armazenamento cheio e a pessoa em outra tela: o aviso de versão nova sabe do texto que só existe na aba", async () => {
  const original = localStorage.setItem;
  localStorage.setItem = FULL;
  try {
    const m = mount();
    await write(m, "só na aba");
    assert.equal(keptPost(), null, "na tela, quem conta é o campo");
    m.root.isConnected = false;
    assert.equal(keptPost().what, "o post que estava escrevendo");
  } finally {
    localStorage.setItem = original;
  }
  const m = mount();
  await write(m, "agora coube");
  m.root.isConnected = false;
  assert.equal(keptPost(), null, "gravado, volta sozinho");
});
