/**
 * @file Lightbox de foto do post: ao fechar (Esc, botão ou fundo) o foco volta ao botão da foto
 * que abriu, em vez de cair no BODY.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { installFakeDom, mount, click } from "./helpers/cov-t6-dom.mjs";

const doc = installFakeDom();
const lightbox = await import("../client/js/app/post-media-lightbox.js");
lightbox.initPostMediaLightbox();

const LIGHTBOX = `<div id="post-media-lightbox" hidden><button class="post-lightbox-close"></button><img class="post-lightbox-img"></div>`;
const FEED = `<div class="feed"><button class="post-media-hero-img" data-media-src="a.jpg" data-media-alt="A"></button></div>`;

/** Abre pelo teclado: foco no botão da foto e Enter, que o navegador entrega como clique. */
function abrePeloTeclado() {
  const trigger = doc.querySelector(".post-media-hero-img");
  trigger.isConnected = true; // o DOM falso não calcula; no navegador é nativo
  trigger.focus();
  click(trigger);
  return trigger;
}

test("Esc no lightbox aberto pelo teclado devolve o foco ao botão da foto", () => {
  mount(doc, LIGHTBOX);
  mount(doc, FEED);
  const lb = doc.getElementById("post-media-lightbox");
  const trigger = abrePeloTeclado();
  assert.equal(lb.hidden, false);
  assert.ok(doc.activeElement === lb.querySelector(".post-lightbox-close"), "o foco entra no fechar");
  doc.dispatchEvent({ type: "keydown", key: "Escape" });
  assert.equal(lb.hidden, true);
  assert.ok(doc.activeElement === trigger, "o foco volta ao botão da foto");
});

test("o botão fechar também devolve o foco ao botão da foto", () => {
  const lb = doc.getElementById("post-media-lightbox");
  const trigger = abrePeloTeclado();
  click(lb.querySelector(".post-lightbox-close"));
  assert.equal(lb.hidden, true);
  assert.ok(doc.activeElement === trigger);
});

test("se o botão saiu da tela enquanto o lightbox estava aberto, o foco não é devolvido a ele", () => {
  const lb = doc.getElementById("post-media-lightbox");
  const trigger = abrePeloTeclado();
  trigger.isConnected = false;
  doc.dispatchEvent({ type: "keydown", key: "Escape" });
  assert.equal(lb.hidden, true);
  assert.ok(doc.activeElement !== trigger, "elemento solto da página não recebe o foco");
});
