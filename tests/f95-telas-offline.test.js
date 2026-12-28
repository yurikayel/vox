/**
 * @file F95: as cinco telas que abrem offline na 1ª vez (backup, guardiões, voltar, frase e status) estão em
 * `OFFLINE_LAZY_ROOTS` com o fechamento estático inteiro; a frase abre por `lazyModule` (aviso e "Tentar de novo") e a
 * falha não fica guardada. As raízes são os módulos `*-view` que as fachadas importam por `import()`.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { makeEl, installDom, settle, unrefLongTimers } from "./helpers/cov-t5-dom.mjs";
import { OFFLINE_LAZY_ROOTS, requiredAssets } from "../scripts/shell-closure-lib.mjs";
import { phraseView, showRecoveryPhrase } from "../client/js/app/screens-phrase.js";

unrefLongTimers();

const clientRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "client");
const FACHADAS = {
  "./js/app/screens-guided-view.js": "screens-guided.js",
  "./js/app/screens-guardians-view.js": "screens-guardians.js",
  "./js/app/screens-guardian-return-view.js": "screens-guardian-return.js",
  "./js/app/screens-phrase-view.js": "screens-phrase.js",
  "./js/app/screens-status-view.js": "screens-status.js",
  "./js/app/screens-guardian-link.js": "route.js", // a ajuda do vínculo abre sem rede (E3)
  "./js/app/home-vitrine.js": "screens-home.js", // a vitrine de entrada abre sem rede
  "./js/app/deliberation-export.js": "screens-vote.js", // exportar a deliberação abre sem rede
  "./js/app/screens-compose.js": "route.js", // publicar abre sem rede
  "./js/app/screens-network-view.js": "screens-network.js", // a tela Rede abre sem rede
  "./js/app/screens-profile.js": "route.js", // perfil, arroba, carteira e Pix abrem sem rede
  "./js/app/screens-vote.js": "route.js", // ver a pauta e votar sem rede
  "./js/app/screens-community.js": "route.js", // a página da comunidade abre sem rede
  "./js/app/home-agora.js": "screens-home.js", // o painel Agora da Praça abre sem rede
  "./js/app/assembly-ui.js": "community-controls.js", // o painel da assembleia abre sem rede
  "./js/vote-locked-rules.js": "../post-supersede.js", // proposta e convocação que chegam sem rede são conferidas
};

test("cada raiz offline é o módulo que a fachada da tela importa por import()", () => {
  assert.deepEqual([...OFFLINE_LAZY_ROOTS].sort(), Object.keys(FACHADAS).sort());
  for (const [raiz, fachada] of Object.entries(FACHADAS)) {
    assert.equal(fs.existsSync(path.join(clientRoot, raiz)), true, `${raiz} existe`);
    const fonte = fs.readFileSync(path.join(clientRoot, "js", "app", fachada), "utf8");
    const alvo = path.posix.relative(path.posix.join("js/app", path.posix.dirname(fachada)), raiz.slice(2));
    assert.ok(fonte.includes(`import("./${alvo}")`), `${fachada} importa ${raiz} por import()`);
  }
});

test("o fechamento exigido traz as raízes e o que a frase carrega (impressão e render)", () => {
  const { required } = requiredAssets(clientRoot);
  for (const raiz of OFFLINE_LAZY_ROOTS) assert.ok(required.includes(raiz), `${raiz} entra no fechamento`);
  for (const dep of ["./js/app/phrase-print.js", "./js/render/recovery-phrase.js", "./js/render/vitrine-entrada.js"]) assert.ok(required.includes(dep), `${dep} entra (a frase importa)`);
});

test("sem as raízes o fechamento perde o que só elas carregam (a lista é o que decide)", () => {
  const com = requiredAssets(clientRoot).required;
  const sem = requiredAssets(clientRoot, { lazyRoots: [] }).required;
  assert.ok(com.length > sem.length, "as raízes acrescentam arquivos ao fechamento");
  for (const raiz of OFFLINE_LAZY_ROOTS) assert.equal(sem.includes(raiz), false, `${raiz} só entra pela lista de raízes`);
});

/** DOM falso com o miolo da tela e o botão "Tentar de novo" registrado para o `querySelector` do aviso. */
function domWithRetryButton() {
  const retry = makeEl({ tagName: "BUTTON" });
  const main = makeEl({ tagName: "MAIN", id: "app-main", kids: { "[data-lazy-retry]": retry } });
  installDom({ ids: { "app-main": main } });
  return { main, retry };
}

test("frase: sem rede na 1ª vez mostra o aviso com 'Tentar de novo'; a falha não fica guardada e o botão abre a tela", async () => {
  const { main, retry } = domWithRetryButton();
  const aberturas = [];
  let tentativas = 0;
  const restore = phraseView.useLoaderForTests(async () => {
    tentativas += 1;
    if (tentativas === 1) throw new Error("Failed to fetch dynamically imported module");
    return { showRecoveryPhrase: () => aberturas.push("frase") };
  });
  try {
    await showRecoveryPhrase();
    assert.deepEqual(aberturas, [], "a tela não abre sem o módulo");
    assert.match(main.innerHTML, /data-lazy-retry="1"[^>]*>Tentar de novo</);
    await retry.fire("click");
    await settle();
    assert.deepEqual(aberturas, ["frase"], "o botão importa de novo e abre a tela");
    assert.equal(tentativas, 2);
  } finally {
    restore();
  }
});

test("screens-phrase.js: sem promessa guardada por ??= import()", () => {
  const fonte = fs.readFileSync(path.join(clientRoot, "js", "app", "screens-phrase.js"), "utf8");
  assert.match(fonte, /export const phraseView = lazyModule\(\(\) => import\("\.\/screens-phrase-view\.js"\)\)/);
  assert.doesNotMatch(fonte, /\?\?=\s*import\(/);
});
