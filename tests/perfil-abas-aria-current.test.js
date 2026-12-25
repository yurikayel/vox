/**
 * @file A aba ativa do perfil anuncia `aria-current="page"` (WCAG 4.1.2): só a cor e a classe `active` não chegam ao leitor
 * de tela. Cobre a marcação inicial de `renderProfileGridTabs`; a troca de aba sem remontar o layout é testada em
 * `cov-t3-screens-profile.test.js`.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { renderProfileGridTabs } from "../client/js/render/profile-header.js";

/** Abas do HTML como `{ tab, current, active }`, na ordem da barra. */
function abas(html) {
  return [...html.matchAll(/<a [^>]*>/g)].map(([tag]) => ({
    tab: /data-tab="(\w+)"/.exec(tag)[1],
    current: /aria-current="page"/.test(tag),
    active: /class="[^"]*\bactive\b/.test(tag),
  }));
}

test("cada aba ativa tem aria-current e só ela, nas três abas", () => {
  for (const tab of ["posts", "following", "about"]) {
    const lista = abas(renderProfileGridTabs("vx_dono", tab));
    assert.equal(lista.length, 3);
    assert.deepEqual(lista.filter((a) => a.current).map((a) => a.tab), [tab], `aria-current só em ${tab}`);
    assert.ok(lista.every((a) => a.current === a.active), "aria-current acompanha a classe active");
  }
});

test("posts salvos acendem a aba Sobre, também com aria-current", () => {
  const lista = abas(renderProfileGridTabs("vx_dono", "saved"));
  assert.deepEqual(lista.filter((a) => a.current).map((a) => a.tab), ["about"]);
});

test("sem aba ativa na barra (aba fora da lista) nenhuma anuncia aria-current", () => {
  const lista = abas(renderProfileGridTabs("vx_dono", "starred"));
  assert.equal(lista.some((a) => a.current), false);
});
