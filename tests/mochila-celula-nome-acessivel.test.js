/**
 * @file Célula da mochila (`[data-inv-cell]`): o nome acessível leva o texto visível inteiro, com o `×N` (WCAG 2.5.3 Rótulo
 * no nome). A célula mostra "Corda ×3"; o `aria-label` antigo dizia "Equipar Corda, 3 na mochila", sem o texto visível,
 * e quem comanda por voz ("clicar Corda ×3") não acertava o botão. Como nos outros botões da ficha, o nome começa pelo texto
 * visível e o verbo vem depois, para o leitor de tela ainda dizer o que a célula faz.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { renderInventoryPanel } from "../client/js/dungeon/screen-sheet-inventory.js";

const HOSTIL = `Tio "Z" <b>&co'`;
const ESC = "Tio &quot;Z&quot; &lt;b&gt;&amp;co&#39;";
const itens = [
  { id: "i1", label: "Corda de Cânhamo (10m)", qty: 3, tags: [], equipped: false },
  { id: "i2", label: HOSTIL, qty: 1, tags: [], equipped: false },
  { id: "i3", label: "Tocha", qty: 12, tags: [], equipped: false },
  { id: "i4", label: "Armadura de couro", qty: 1, tags: [], equipped: true },
];

/** Células da grade com o texto visível e o nome acessível (`aria-label`). */
function celulas() {
  const html = renderInventoryPanel({ sheet: { inventoryItems: itens } });
  return [...html.matchAll(/<button\b([^>]*data-inv-cell="[^"]*"[^>]*)>([\s\S]*?)<\/button>/g)].map((m) => ({
    attrs: m[1],
    visible: m[2].replace(/<[^>]*>/g, "").trim(),
    name: /aria-label="([^"]*)"/.exec(m[1])?.[1],
    title: /title="([^"]*)"/.exec(m[1])?.[1],
  }));
}

test("o nome acessível da célula começa pelo texto visível, com o ×N, e depois diz a ação", () => {
  const lista = celulas();
  assert.equal(lista.length, 3, "só os itens não equipados vão para a grade");
  for (const c of lista) {
    assert.match(c.visible, / ×\d+$/, "a célula mostra o ×N");
    assert.ok(c.name?.startsWith(c.visible), `o nome "${c.name}" começa pelo texto visível "${c.visible}" (2.5.3)`);
    assert.match(c.name, /, equipar$/, "o nome ainda diz o que a célula faz");
  }
});

test("cada célula leva a quantidade certa no nome e no title, com o rótulo escapado", () => {
  const nomes = celulas().map((c) => c.name).sort();
  assert.deepEqual(nomes, ["Corda de Cânhamo (10m) ×3, equipar", `${ESC} ×1, equipar`, "Tocha ×12, equipar"].sort());
  assert.equal(new Set(nomes).size, nomes.length, "nomes únicos");
  for (const c of celulas()) assert.equal(c.title, c.visible, "o title repete o texto visível");
});
