/**
 * @file O roteiro de piloto da mesa subVersus manda tocar em botões que existem e fazem o que ele promete.
 *
 * O roteiro é executado por pessoas, sem ajuda; um passo que leva a um botão errado vira vazamento ou `FAIL` por
 * construção. Cada teste lê o item do roteiro e confere contra a tela desenhada hoje:
 * - a troca de visão com a tela virada para a mesa é feita na Mesa (chip "Visão: Mestre / Jogador"), não no Escudo;
 * - em Tormenta20, a ficha nasce pelo assistente (só 5e) e troca de sistema no painel de edição;
 * - o Mestre liga "Só para o Mestre" na própria Mesa (gaveta "Dados e crônica") e rola a fórmula ali; a rolagem secreta
 *   não aparece para o jogador.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { renderTableScreen } from "../client/js/dungeon/screen-table.js";
import { renderSheetEditPanel } from "../client/js/dungeon/screen-sheet-levelup.js";
import { WIZARD_SYSTEM_ID } from "../client/js/dungeon/sheet-wizard.js";
import { ACTION_HANDLERS, dispatchDungeonFormSubmit } from "../client/js/dungeon/dungeon-controller-actions.js";

const ROTEIRO = fs.readFileSync(new URL("../docs/pilot/roteiro-piloto-mesa-subversus.md", import.meta.url), "utf8");
const LIMITES = fs.readFileSync(new URL("../docs/produto/estado-e-limitacoes.md", import.meta.url), "utf8");

/** Linha da tabela do roteiro cujo número de item é `id` (ex.: `5.5`), ou vazio. */
function item(id) {
  return ROTEIRO.split("\n").find((l) => l.startsWith(`| ${id} |`)) || "";
}

/** Linha das regras do roteiro que trata da tela virada para a mesa, ou vazio. */
function regraTelaVirada() {
  return ROTEIRO.split("\n").find((l) => l.includes("**Tela virada para a mesa:**")) || "";
}

test("roteiro: a troca para Jogador com a tela virada é feita na Mesa, pelo chip que a Mesa desenha", () => {
  const regra = regraTelaVirada();
  assert.ok(regra, "a regra da tela virada existe");
  assert.doesNotMatch(regra, /Papel atual/, "o botão Papel atual fica no Escudo, que mostra notas do Mestre");
  assert.match(regra, /\*\*Visão: Mestre\*\*/);
  assert.match(regra, /\*\*Visão: Jogador\*\*/);
  const gm = renderTableScreen(createDungeonSessionState({ tableId: "piloto", viewerRole: "gm" }));
  const jogador = renderTableScreen(createDungeonSessionState({ tableId: "piloto", viewerRole: "player" }));
  assert.match(gm, />Visão: Mestre</);
  assert.match(jogador, />Visão: Jogador</);
});

test("roteiro: a etapa 4 confere a rota do Escudo na visão de Jogador (item 4.6)", () => {
  const linha = item("4.6");
  assert.ok(linha, "o item 4.6 existe");
  assert.match(linha, /Escudo/);
  assert.match(linha, /nota/);
  assert.match(linha, /NPC oculto/);
  assert.match(linha, /PV exato/);
  assert.match(ROTEIRO, /\| 4\.1 a 4\.6 \| NOT RUN/, "a tabela de evidência cobre o 4.6");
});

test("roteiro: em Tormenta20 a ficha troca de sistema no painel de edição, porque o assistente só cria 5e", () => {
  assert.equal(WIZARD_SYSTEM_ID, "5e", "se o assistente ganhar escolha de sistema, o item 2.1 precisa voltar a pedir só Nova ficha");
  const linha = item("2.1");
  assert.match(linha, /Tormenta20/);
  assert.match(linha, /\*\*Tormenta20 \(estrutura\)\*\*/);
  assert.doesNotMatch(linha, /assistente oferece o sistema/, "o assistente não oferece sistema");
  const painel = renderSheetEditPanel(createDungeonSessionState({ tableId: "piloto" }).sheet);
  assert.match(painel, /<summary>Editar Dados da Ficha/);
  assert.match(painel, /<span>Sistema<\/span>/);
  assert.match(painel, />Tormenta20 \(estrutura\)<\/option>/);
  assert.match(LIMITES, /assistente[^\n]*só[^\n]*ficha 5e/, "o limite do assistente está registrado");
});

test("roteiro: o item 5.5 liga Só para o Mestre na própria Mesa e rola a fórmula ali, sem a rolagem aparecer para o jogador", async () => {
  const linha = item("5.5");
  assert.match(linha, /^\| 5\.5 \| Na Mesa/);
  assert.match(linha, /\*\*Dados e crônica\*\*/);
  assert.match(linha, /\*\*Só para o Mestre\*\*/);
  assert.match(linha, /campo de fórmula/);
  assert.doesNotMatch(linha, /Na Ficha|só na Ficha/, "o botão não fica mais só na Ficha");
  const state = createDungeonSessionState({ tableId: "piloto", viewerRole: "gm", campaignId: "", syncPeer: null });
  const mesa = renderTableScreen(state);
  assert.match(mesa, /<summary>Dados e crônica<\/summary>/, "a Mesa tem a gaveta que o roteiro manda abrir");
  assert.match(mesa, /data-dungeon="roll-secret"[^>]*>Só para o Mestre</, "a Mesa tem o botão");
  assert.match(mesa, /data-dungeon="roll-formula-form"/, "a Mesa tem o campo de fórmula");
  await ACTION_HANDLERS["roll-secret"](state);
  assert.match(renderTableScreen(state), /data-dungeon="roll-secret"[^>]*aria-pressed="true"/, "a Mesa mostra o botão ligado");
  const form = { querySelector: (sel) => (sel === "#dungeon-roll-input" ? { value: "1d20+4 # Ataque do NPC" } : null) };
  await dispatchDungeonFormSubmit("roll-formula-form", state, form, { settle: (p) => p, viewOpts: {}, redraw: () => {} });
  assert.equal(state.rolls.at(-1)?.visibility, "gm", "a fórmula da Mesa sai só para o Mestre");
  assert.equal(state.rollSecret, false, "o botão desliga sozinho depois da rolagem");
  assert.match(renderTableScreen(state), /Ataque do NPC/, "o Mestre vê a rolagem");
  state.viewerRole = "player";
  assert.doesNotMatch(renderTableScreen(state), /Ataque do NPC/, "a rolagem secreta não aparece para o jogador");
});
