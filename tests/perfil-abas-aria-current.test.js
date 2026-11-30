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

test("cada aba ativa tem aria-current e só ela, em todas as abas do dono", () => {
  for (const tab of ["posts", "following", "voxels", "saved", "about"]) {
    const lista = abas(renderProfileGridTabs("vx_dono", tab, true, true));
    assert.equal(lista.length, 5);
    assert.deepEqual(lista.filter((a) => a.current).map((a) => a.tab), [tab], `aria-current só em ${tab}`);
    assert.ok(lista.every((a) => a.current === a.active), "aria-current acompanha a classe active");
  }
});

test("seguidores acende a aba Amizades, também com aria-current", () => {
  const lista = abas(renderProfileGridTabs("vx_dono", "followers", true, false));
  assert.deepEqual(lista.filter((a) => a.current).map((a) => a.tab), ["following"]);
});

test("sem aba ativa na barra (aba fora da lista) nenhuma anuncia aria-current", () => {
  const lista = abas(renderProfileGridTabs("vx_dono", "starred", false, false));
  assert.equal(lista.some((a) => a.current), false);
});
