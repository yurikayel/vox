/**
 * @file Rótulo visível dos campos (WCAG 3.3.2 e 1.3.1): o campo de senha do backup no e-mail (Rede) e o campo de convite ou
 * contato das mensagens diretas tinham só `placeholder`, que some ao digitar. A mesma checagem do script
 * `e2e/auditoria_a11y_rotas.py` roda aqui sobre o HTML que as telas montam, num DOM de mentira.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { installFakeDom, mount } from "./helpers/cov-t6-dom.mjs";
import { renderDmList } from "../client/js/render/dm.js";
import { renderInboxBackupSection } from "../client/js/app/inbox-backup-ui.js";

const doc = installFakeDom();

/**
 * Campos de texto sem rótulo: sem `<label>` (para o id ou em volta), sem `aria-label` e sem `aria-labelledby`.
 * `placeholder` sozinho não conta.
 * @param {object} root Raiz montada no DOM de mentira.
 * @returns {string[]} Os campos sem rótulo, como `tag#id`.
 */
function camposSemRotulo(root) {
  const campos = root.querySelectorAll("input, select, textarea").filter((el) => !["hidden", "button", "submit", "checkbox", "radio"].includes(el.getAttribute("type") || ""));
  return campos
    .filter((el) => {
      if (el.getAttribute("aria-label")?.trim() || el.getAttribute("aria-labelledby") || el.closest("label")) return false;
      return !(el.id && root.querySelector(`label[for="${el.id}"]`));
    })
    .map((el) => `${el.tagName.toLowerCase()}#${el.id}`);
}

const rotuloDe = (root, id) => root.querySelector(`label[for="${id}"]`)?.textContent.trim() ?? "";

test("a checagem reprova o campo só com placeholder e aceita label, label em volta e aria-label", () => {
  const sem = mount(doc, '<div><input type="text" id="a" placeholder="exemplo" /></div>');
  assert.deepEqual(camposSemRotulo(sem), ["input#a"]);
  assert.deepEqual(camposSemRotulo(mount(doc, '<div><label for="b">Nome</label><input type="text" id="b" /></div>')), []);
  assert.deepEqual(camposSemRotulo(mount(doc, '<div><label>Nome <input type="text" id="c" /></label></div>')), []);
  assert.deepEqual(camposSemRotulo(mount(doc, '<div><input type="text" id="d" aria-label="Nome" /></div>')), []);
});

test("Rede: a senha do backup no e-mail tem rótulo visível e o placeholder segue como exemplo", () => {
  const root = mount(doc, `<div>${renderInboxBackupSection()}</div>`);
  assert.ok(root.querySelector("#inbox-backup-pass"), "o campo de senha aparece quando o backup ainda não está ligado");
  assert.deepEqual(camposSemRotulo(root), []);
  assert.equal(rotuloDe(root, "inbox-backup-pass"), "Senha Soberana");
  assert.match(root.querySelector("#inbox-backup-pass").getAttribute("placeholder"), /12 ou mais caracteres/);
});

test("Mensagens diretas: o campo de convite ou contato tem rótulo visível e o placeholder segue como exemplo", () => {
  const main = mount(doc, "<div></div>");
  renderDmList(main, [], "vx_eu", { contactList: [{ routeId: "vx_ana", label: "Ana" }] });
  const root = mount(doc, `<div>${main.innerHTML}</div>`);
  assert.ok(root.querySelector("#dm-peer-input"), "o campo existe na seção avançada");
  assert.deepEqual(camposSemRotulo(root), []);
  assert.equal(rotuloDe(root, "dm-peer-input"), "Convite ou contato");
  assert.match(root.querySelector("#dm-peer-input").getAttribute("placeholder"), /Cole o convite/);
});
