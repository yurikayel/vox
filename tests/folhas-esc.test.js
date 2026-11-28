/**
 * @file Esc nas folhas avulsas (marcar pessoa na foto, nota do perfil, Pix e aviso de permanência): a tecla fecha a
 * folha e o foco volta ao botão que a abriu. No aviso de permanência, Esc é "só na malha", sem lembrar a escolha.
 * Sobre o DOM de mentira.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { installFakeDom, mount, click } from "./helpers/cov-t6-dom.mjs";

const doc = installFakeDom();

const photo = await import("../client/js/app/photo-tag-picker.js");
const note = await import("../client/js/app/profile-note-ui.js");
const zap = await import("../client/js/app/zap-modal.js");
const permanence = await import("../client/js/permanence-notice.js");

/** Cria o botão que abre a folha e o deixa em foco, como acontece antes do clique. */
function focusedTrigger(id, html = `<button id="${id}" type="button">abrir</button>`) {
  const trigger = mount(doc, html);
  trigger.focus();
  return trigger;
}

const pressEscape = () => doc.dispatchEvent({ type: "keydown", key: "Escape", target: doc.body });

test("marcar pessoa na foto: Esc fecha a folha, descarta a marcação e devolve o foco", () => {
  const trigger = focusedTrigger("abre-marca");
  photo.attachPhotoTagPicker();
  let picked = 0;
  photo.openPhotoTagPicker("p1", 10, 20, () => { picked += 1; });
  const sheet = doc.getElementById("photo-tag-picker");
  assert.ok(sheet.classList.contains("is-open"), "a folha abriu");
  doc.getElementById("photo-tag-paste").focus();
  pressEscape();
  assert.ok(!sheet.classList.contains("is-open"), "o Esc fecha a folha");
  assert.equal(sheet.hidden, true);
  assert.equal(doc.activeElement, trigger, "o foco volta ao gatilho");
  assert.equal(picked, 0, "nada é marcado");
});

test("nota do perfil: Esc fecha a folha sem gravar e devolve o foco à bolha", () => {
  const bubble = focusedTrigger("bolha", '<button id="bolha" class="profile-note-bubble" data-note-own="1" data-note-route="vx_eu" type="button">Nota</button>');
  note.attachProfileNoteHandlers();
  doc.activeElement = doc.body; // há navegadores em que clicar no botão não o põe em foco
  click(bubble);
  const sheet = doc.getElementById("profile-note-sheet");
  assert.ok(sheet.classList.contains("is-open"), "a folha abriu");
  pressEscape();
  assert.ok(!sheet.classList.contains("is-open"), "o Esc fecha a folha");
  assert.equal(doc.activeElement, bubble, "o foco volta à bolha");
});

test("Pix: Esc esvazia o modal e devolve o foco ao botão que o abriu", () => {
  const trigger = focusedTrigger("abre-zap");
  zap.openZapModal({ pixKey: "chave@pix.test", authorName: "Ana", title: "Post" });
  const host = doc.getElementById("zap-modal-container");
  assert.ok(host.innerHTML.length > 0, "o modal abriu");
  doc.getElementById("btn-copy-zap-payload").focus();
  pressEscape();
  assert.equal(host.innerHTML, "", "o Esc esvazia o modal");
  assert.equal(doc.activeElement, trigger, "o foco volta ao gatilho");
});

test("aviso de permanência: Esc resolve só na malha, sem lembrar, remove a folha e devolve o foco", async () => {
  const trigger = focusedTrigger("abre-aviso");
  const answer = permanence.askPermanenceChoice(doc);
  doc.getElementById("permanence-remember").checked = true;
  doc.getElementById("btn-permanence-permanent").focus();
  pressEscape();
  try {
    const pendente = Symbol("pendente");
    const resposta = await Promise.race([answer, new Promise((resolve) => setImmediate(() => resolve(pendente)))]);
    assert.notEqual(resposta, pendente, "o Esc resolve a pergunta");
    assert.deepEqual(resposta, { choice: permanence.CHOICE_MESH, remember: false });
    assert.equal(doc.getElementById("permanence-modal-overlay"), null, "a folha sai do DOM");
    assert.equal(doc.activeElement, trigger, "o foco volta ao gatilho");
  } finally {
    doc.getElementById("permanence-modal-overlay")?.parent?.remove(); // não deixa a folha vazar para o teste seguinte
  }
});

test("aviso de permanência: o botão continua resolvendo a escolha e lembrando quando marcado", async () => {
  const answer = permanence.askPermanenceChoice(doc);
  doc.getElementById("permanence-remember").checked = true;
  click(doc.getElementById("btn-permanence-permanent"));
  assert.deepEqual(await answer, { choice: permanence.CHOICE_PERMANENT, remember: true });
  pressEscape();
});
