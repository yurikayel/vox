/**
 * @file PM-01: o painel da assembleia e as contas dele saem do boot. A aba Governança desenha só o cartão de entrada; o resto
 * vem com `app/assembly-ui.js`, que a página da comunidade já carregava por `import()`. Se a carga falha, o cartão avisa e
 * oferece tentar de novo, em vez de deixar um botão que não faz nada.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { makeEl, installDom, settle, unrefLongTimers } from "./helpers/cov-t5-dom.mjs";
import { staticModules } from "../scripts/shell-graph.mjs";
import { readSwList } from "../scripts/shell-closure-lib.mjs";
import { renderCommunityGovernanceTab } from "../client/js/render/community-governance.js";
import * as controls from "../client/js/app/community-controls.js";

unrefLongTimers();

const client = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "client");
const DA_ASSEMBLEIA = ["js/render/assembly-panel.js", "js/assembly-minutes.js", "js/assembly-presence.js"];

test("o boot não carrega o painel da assembleia nem as contas dela, e a tela as traz por import estático", () => {
  const boot = staticModules(client, ["js/app.js"]);
  const tela = staticModules(client, ["js/app/assembly-ui.js"]);
  assert.deepEqual(DA_ASSEMBLEIA.filter((m) => boot.has(m)), [], "módulo da assembleia voltou ao boot");
  assert.deepEqual(DA_ASSEMBLEIA.filter((m) => !tela.has(m)), []);
});

test("o que saiu do boot continua guardado no aparelho, e o cartão de entrada continua na aba", () => {
  const sw = new Set(readSwList(fs.readFileSync(path.join(client, "sw.js"), "utf8"), "SHELL_ASSETS"));
  assert.deepEqual(DA_ASSEMBLEIA.filter((m) => !sw.has(`./${m}`)), []);
  const html = renderCommunityGovernanceTab("vila", "Vila", {}, []);
  assert.match(html, /data-assembly-slot[\s\S]*data-assembly-action="open"/);
});

/** Página com o cartão da assembleia e os botões que o aviso de falha desenha. */
function pagina() {
  const retry = makeEl({ tagName: "BUTTON" });
  const reload = makeEl({ tagName: "BUTTON" });
  const slot = makeEl({ innerHTML: "cartão", kids: { "[data-lazy-retry]": retry, "[data-lazy-reload]": reload } });
  const main = makeEl({ kids: { "[data-assembly-slot]": slot } });
  installDom({ ids: { "app-main": main } });
  return { main, slot, retry };
}

/** Toca no botão do aviso. No navegador cada aviso traz um botão novo; aqui é o mesmo, então os ouvintes antigos saem antes. */
async function tocar(botao) {
  const [ouvinte] = botao.listeners.click;
  botao.listeners.click = [];
  await ouvinte();
}

test("falha de carga: o cartão avisa, a segunda falha oferece recarregar e o botão abre o painel quando a rede volta", async () => {
  const { main, slot, retry } = pagina();
  const ligados = [];
  let tentativas = 0;
  const restore = controls.assemblyView.useLoaderForTests(async () => {
    if (++tentativas < 3) throw new Error("Failed to fetch dynamically imported module");
    return { bindAssemblyPanelHost: (host, opts) => ligados.push([host === main, opts.communityId]) };
  });
  try {
    await controls.loadAssemblyPanel(main, { communityId: "vila", meta: {} });
    assert.match(slot.innerHTML, /O painel da assembleia não carregou[\s\S]*data-lazy-retry="1"[^>]*>Tentar de novo</);
    assert.doesNotMatch(slot.innerHTML, /Recarregar a página/);
    await tocar(retry);
    await settle();
    assert.match(slot.innerHTML, /data-lazy-reload="1"[^>]*>Recarregar a página</);
    assert.deepEqual(ligados, []);
    await tocar(retry);
    await settle();
    assert.deepEqual(ligados, [[true, "vila"]]);
  } finally {
    restore();
  }
});

test("falha de carga com outra aba à vista (sem o cartão) não quebra a página", async () => {
  const main = makeEl();
  installDom({ ids: { "app-main": main } });
  const restore = controls.assemblyView.useLoaderForTests(async () => { throw new Error("sem rede"); });
  try {
    await controls.loadAssemblyPanel(main, { communityId: "vila" });
  } finally {
    restore();
  }
});
