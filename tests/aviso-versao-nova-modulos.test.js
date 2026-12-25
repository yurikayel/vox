/**
 * @file Aviso de versão nova nos módulos que consultam `globalThis.voxUpdate` (tela sob demanda, folha de compartilhar, rede
 * da Mesa), com um objeto de mentira, e o contrato da folha `update-notice.css`. O aviso em si: `aviso-versao-nova.test.js`.
 */
import "./setup.js";
import test, { afterEach } from "node:test";
import assert from "node:assert/strict";
import { readCss } from "./helpers/css-contrato.js";
import { makeEl, installDom, settle, unrefLongTimers } from "./helpers/cov-t5-dom.mjs";
import { lazyModule, setFailureShell, explodeDispatch, attachExplodeLazyTrigger } from "../client/js/app/lazy-module.js";
import { chooseVttTransport, renderVttConnection } from "../client/js/dungeon/vtt-rede-escolha.js";

unrefLongTimers();
afterEach(() => { delete globalThis.voxUpdate; });

const FALHA_DE_CARGA = new TypeError("Failed to fetch dynamically imported module: http://x/js/app/screens-labs.js");

/** `voxUpdate` de mentira para os módulos: já há versão nova. */
function versaoNova() {
  const chamadas = [];
  globalThis.voxUpdate = {
    ready: true, blocked: false,
    request: () => chamadas.push("request"),
    showBlocked: () => chamadas.push("showBlocked"),
    explain() { this.blocked = true; chamadas.push("explain"); return "Há uma versão nova da Vox."; },
  };
  return chamadas;
}

test("tela sob demanda que falha depois da troca oferece 'Atualizar' e não fala de internet", async () => {
  const atualizar = makeEl({ tagName: "BUTTON" });
  const main = makeEl({ tagName: "MAIN", id: "app-main", kids: { "[data-lazy-update]": atualizar } });
  installDom({ ids: { "app-main": main } });
  const chamadas = versaoNova();
  await lazyModule(async () => { throw FALHA_DE_CARGA; }).open(() => {});
  assert.match(main.innerHTML, /Há uma versão nova da Vox/);
  assert.match(main.innerHTML, />Atualizar</);
  assert.doesNotMatch(main.innerHTML, /internet|conexão/i);
  await atualizar.fire("click");
  assert.deepEqual(chamadas, ["request"]);
});

test("saindo da Mesa depois da troca, a tela que falha desenha a casca e põe nela o cartão de versão nova", async () => {
  const dom = installDom();
  dom.getElementById = () => null;
  const main = makeEl({ tagName: "MAIN", id: "app-main" });
  const chamadas = versaoNova();
  let saiu = false;
  try {
    setFailureShell(async () => main);
    await lazyModule(async () => { throw FALHA_DE_CARGA; }).open(() => {});
    assert.match(main.innerHTML, /Há uma versão nova da Vox\. Atualize para abrir esta tela/);
    assert.deepEqual(chamadas, [], "com miolo, o aviso da página não precisa entrar");
    main.innerHTML = "tela nova";
    setFailureShell(async () => { saiu = true; return main; });
    await lazyModule(async () => { throw FALHA_DE_CARGA; }).open(() => {}, () => saiu);
    assert.equal(main.innerHTML, "tela nova", "quem saiu enquanto a casca era desenhada não vê o cartão");
  } finally {
    setFailureShell(async () => null);
  }
});

test("na Mesa no celular, o toast desce a altura do aviso, que empurra o cabeçalho; fora da Mesa, ele mora embaixo", () => {
  const css = readCss("update-notice.css");
  assert.match(css, /@media \(max-width: 47\.99em\) \{[^@]*body:has\(\.update-notice\):has\(\.dungeon-sanctum\) \.vox-toast \{ top: calc\(8\.875rem \+ var\(--update-notice-h, 62px\)\); \}/);
  assert.match(readCss("sv-mesa-visual.css"), /body:has\(\.dungeon-sanctum\) \.vox-toast \{[^}]*top: 8\.875rem;/, "a mesma base do toast da Mesa");
  assert.doesNotMatch(css, /:not\(:has\(\.dungeon-sanctum\)\) \.vox-toast/);
});

test("na Mesa em tela larga, com o aviso de versão aberto, o toast desce para baixo dele sem esticar até a base", () => {
  const regra = readCss("update-notice.css").match(/@media \(min-width: 48em\) \{[^@]*body:has\(\.update-notice\):has\(\.dungeon-sanctum\) \.vox-toast \{([^}]*)\}/)?.[1] ?? "";
  assert.match(regra, /top: calc\(7\.75rem \+ var\(--update-notice-h, 62px\) \+ 0\.5rem\);/);
  assert.match(regra, /bottom: auto;/);
});

test("em tela larga, o cartão de versão nova desce para baixo do aviso, que cobriria o botão dele", () => {
  assert.match(readCss("update-notice.css"), /@media \(min-width: 48em\) \{[^@]*body:has\(\.update-notice\) #app-main:has\(\[data-lazy-update\]\) \{ padding-top: calc\(var\(--update-notice-h, 62px\) \+ 1\.5rem\); \}/);
});

test("com o aviso na tela, as abas presas da comunidade ficam logo abaixo dele", () => {
  const css = readCss("update-notice.css");
  assert.match(css, /@media \(max-width: 47\.99em\) and \(max-height: 30em\) \{\s*\.update-notice \{ position: static; \}\s*body:has\(\.update-notice\) \.community-vox-nav \{ top: var\(--agora-topbar-h\); \}/);
  assert.match(css, /@media \(max-width: 47\.99em\) \{\s*body:has\(\.update-notice\) \.community-vox-nav \{ top: calc\(var\(--agora-topbar-h\) \+ var\(--update-notice-h, 0px\)\); \}/);
  assert.match(css, /@media \(min-width: 48em\) \{[^@]*body:has\(\.update-notice\) \.community-vox-nav \{ top: calc\(4\.5rem \+ var\(--update-notice-h, 0px\)\); \}/);
});

test("sem o miolo da tela (saindo da Mesa), a falha depois da troca mostra o aviso em vez de estourar", async () => {
  const dom = installDom();
  dom.getElementById = () => null;
  const chamadas = versaoNova();
  await lazyModule(async () => { throw FALHA_DE_CARGA; }).open(() => {});
  assert.deepEqual(chamadas, ["showBlocked"]);
});

test("a folha de compartilhar que falha depois da troca mostra o aviso, não o texto de internet", async () => {
  const dom = installDom();
  const chamadas = versaoNova();
  const textos = [];
  const restore = explodeDispatch.useLoaderForTests(async () => { throw FALHA_DE_CARGA; });
  try {
    attachExplodeLazyTrigger(dom, (t) => textos.push(t));
    dom.docListeners.click[0]({ target: { closest: () => ({}) }, preventDefault() {}, stopImmediatePropagation() {} });
    await settle();
    assert.deepEqual([chamadas, textos], [["showBlocked"], []]);
  } finally {
    restore();
  }
});

test("a rede da Mesa que não carrega depois da troca fala da versão, não da internet", async () => {
  versaoNova();
  let conn = null;
  await chooseVttTransport({
    tableId: "t", peerId: "p", initiate: true, rede: true, keypair: {}, createBroadcast: () => ({}),
    storage: { getItem: (k) => (k === "vox.lab.mesa-rede.url" ? "wss://no.exemplo" : null) },
    loadRtc: async () => { throw FALHA_DE_CARGA; }, loadSignaling: async () => ({}),
    onConnection: (c) => { conn = c; },
  });
  assert.equal(conn.status, "error");
  const html = renderVttConnection({ vttConnection: conn });
  assert.match(html, /Há uma versão nova da Vox\. Atualize/);
  assert.doesNotMatch(html, /Confira a conexão/);
});
