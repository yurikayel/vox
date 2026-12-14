/**
 * @file Tela de jogo sem demonstração (D3 do Degrau 1, mesa num aparelho só): o Acampamento não mostra "Mesas de Exemplo",
 * "5 Postos da Fogueira", "Solidariedade" nem os detalhes técnicos desses blocos, e a chamada "Entrar na Mesa" só aparece com
 * campanha aberta, levando à mesa dela (sem campanha, o botão principal é "Criar Campanha"); a Ficha não mostra a "Crônica @tag" de
 * boatos nem o botão "Testar proteção contra gasto"; o Escudo do Mestre não mostra "Co-Mestre", "Cofre de Shamir",
 * "Inspetor de Contexto" nem o aviso do narrador de roteiro fixo. O que é de jogo continua na tela.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { renderCampScreen } from "../client/js/dungeon/screen-camp.js";
import { renderSheetScreen } from "../client/js/dungeon/screen-sheet.js";
import { renderDmScreen } from "../client/js/dungeon/screen-dm.js";

const novo = () => createDungeonSessionState({ peerAliases: {} });
const comCampanha = () => ({ ...novo(), campaignId: "mesa-1", campaigns: [{ id: "mesa-1", name: "Mesa Um", system: "d20_fantasy", sheetCount: 1, chronicleCount: 0 }], persistenceReady: true });

const DEMO_ACAMPAMENTO = [/Mesas de Exemplo/, /Escolha sua Aventura/, /Postos da Fogueira/, /Solidariedade/, /Apoiar Comunidades/, /data-dungeon="slider-fav"/, /dungeon-pillar-card/, /Recibo de exemplo/, /W-DRF/, /Detalhes Técnicos/, /floresta-de-vidro/, /\(exemplo\)/, /mesa\/vila-nova/, /Cripta sob a Vila Nova/];
const DEMO_FICHA = [/Crônica @tag/, /Boato de Taverna/, /data-dungeon="confirm-lore"/, /data-dungeon="dispute-lore"/, /data-dungeon="test-overdraft"/, /Testar proteção contra gasto/, /DM_CANON/];
const DEMO_ESCUDO = [/Co-Mestre/, /Shamir/, /Inspetor de Contexto/, /data-dungeon="inspect-role"/, /data-dungeon="unlock-vault"/, /Roteiro fixo, sem IA/, /Maritaca/];

function semDemo(html, padroes, tela) {
  for (const p of padroes) assert.doesNotMatch(html, p, `${tela} ainda mostra ${p}`);
}

test("Acampamento sem os blocos de demonstração, com ou sem campanha aberta", () => {
  for (const state of [novo(), comCampanha()]) semDemo(renderCampScreen(state, { lab: false }), DEMO_ACAMPAMENTO, "Acampamento");
});

test("sem campanha aberta não há chamada para a mesa de exemplo: o botão principal é Criar Campanha", () => {
  const html = renderCampScreen(novo(), { lab: false });
  assert.doesNotMatch(html, /dungeon-hero-camp/, "o herói só aparece com campanha aberta");
  assert.doesNotMatch(html, /Entrar na Mesa/);
  assert.match(html, /<button type="submit" class="dungeon-btn dungeon-btn-primary">Criar Campanha<\/button>/);
});

test("com campanha aberta o herói mostra a campanha e leva à mesa dela", () => {
  const html = renderCampScreen(comCampanha(), { lab: false });
  const hero = html.match(/<section class="dungeon-hero-camp">[\s\S]*?<\/section>/)?.[0];
  assert.ok(hero, "o herói aparece com campanha aberta");
  assert.match(hero, /<span class="dungeon-eyebrow">Sua mesa<\/span>/);
  assert.match(hero, /<h2>Mesa Um<\/h2>/);
  assert.match(hero, /href="#\/dungeon\/mesa\/mesa-1"[^>]*>[\s\S]*?Entrar na Mesa →/);
  assert.match(html, /<button type="submit" class="dungeon-btn dungeon-btn-secondary">Criar Campanha<\/button>/, "com campanha, criar outra é secundário");
});

test("Acampamento mantém o que é de jogo: criar campanha, lista e backup", () => {
  const html = renderCampScreen(comCampanha(), { lab: false });
  assert.match(html, /data-dungeon="create-campaign-form"/);
  assert.match(html, /Jogar na Mesa →/);
  assert.match(html, /data-dungeon="export-voxrpg"/);
});

test("Ficha sem a Crônica de boatos e sem o teste de proteção contra gasto", () => {
  semDemo(renderSheetScreen(novo()), DEMO_FICHA, "Ficha");
});

test("Ficha mantém as abas, a edição e o histórico", () => {
  const html = renderSheetScreen(novo());
  assert.match(html, /Editar Dados da Ficha/);
  assert.match(html, /Histórico da Mesa/);
});

test("Escudo do Mestre sem Co-Mestre, Cofre de Shamir, Inspetor de Contexto e narrador de roteiro fixo", () => {
  semDemo(renderDmScreen(novo()), DEMO_ESCUDO, "Escudo");
});

test("Escudo do Mestre mantém o aviso de privacidade e o convite", () => {
  const html = renderDmScreen(novo());
  assert.match(html, /data-dungeon="generate-invite"/);
  assert.match(html, /Escudo do Mestre — fica só neste aparelho/);
});
