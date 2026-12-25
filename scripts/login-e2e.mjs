#!/usr/bin/env node
/**
 * @file LT-08 (docs/process/plano-testes-login.md §5) — login de ponta a ponta num Chromium real, só em loopback.
 * Sobe um servidor estático de `client/`, bloqueia toda rede que não seja ele (HTTP e WebSocket) e percorre:
 * criar só com nome → apagar; criar com e-mail + senha → kit, `.voxid` e 12 palavras lidas em `#/frase` → apagar →
 * voltar, cada vez num navegador novo com perfil vazio, por link, código `VOX1:`, `.txt`, `.voxid` e palavras.
 * Depois de cada volta: o endereço público é o mesmo, a idade é perguntada e um post novo sai assinado pela conta.
 * Recusas: senha errada, arquivo cortado, cofre inexistente, palavras inválidas e palavras trocadas que formam outra
 * conta (a tela avisa e nada abre antes do sim). Recusa em aparelho que já tem conta não mexe nas chaves dela.
 * Prova INV-1 (mesmo `routeId`), INV-2 (senha e palavras não saem) e INV-4 (falha fechada); INV-5/INV-3 só no que um
 * aparelho sozinho alcança. Guardiões, QR e malha pedem mais de um aparelho e ficam nos testes de fluxo
 * (`mesh-vault-flow.test.js`, `guardian*.test.js`).
 *
 * Ambiente (Playwright + Chromium):
 * - `playwright-core` no `node_modules` da raiz, **ou** `PLAYWRIGHT_CORE_PATH` apontando para `playwright-core/index.mjs`.
 *   O Playwright do Python já traz um: `<site-packages>/playwright/driver/package/index.mjs`.
 * - `CHROMIUM_EXECUTABLE_PATH` (opcional): Chrome/Chromium instalado; sem isso usa o binário do pacote.
 * Execução: `node scripts/login-e2e.mjs`. Exit 0 só com todos os cenários passando; falha real → exit 1 (sem falso verde).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { completeOnboarding, createIsolatedPage, launchIsolatedBrowser, publishInlinePost, startStaticClientServer } from "./e2e-lib.mjs";
import { createSecretWatch } from "./e2e-secrets.mjs";

const PASS = "senha-longa-do-e2e-login-42";
const WRONG_PASS = "outra-senha-longa-do-e2e-99";
const EMAIL = "pessoa.e2e@example.com";

/** Pasta dos arquivos baixados; apagada no fim, passe ou falhe. */
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "vox-login-e2e-"));

/** Vigia da senha e das palavras: nada disso pode sair do aparelho nem ir para o terminal. */
const { watchSecret, hasSecret, safeText } = createSecretWatch();

/**
 * Falha o cenário com `FALHOU: msg` se a condição for falsa.
 * @param {boolean} cond Condição esperada.
 * @param {string} msg Mensagem do erro.
 */
function check(cond, msg) {
  if (!cond) throw new Error(`FALHOU: ${msg}`);
}

/**
 * Um aparelho: navegador próprio, com perfil vazio, sem rede externa (HTTP e WebSocket). `sent` guarda endereço e corpo
 * de todo pedido, inclusive dos barrados; `logs`, o console.
 * @param {string} baseUrl URL base do servidor local.
 * @returns {Promise<object>} O de `createIsolatedPage`, mais `sent`, `logs` e `close`.
 */
async function newDevice(baseUrl) {
  const browser = await launchIsolatedBrowser();
  const dev = await createIsolatedPage(browser, baseUrl, { installProbe: false, initialHash: null });
  Object.assign(dev, { sent: [], logs: [], close: () => browser.close() });
  dev.context.on("request", (r) => dev.sent.push(r.url(), r.postData() || ""));
  dev.page.on("console", (m) => dev.logs.push(m.text()));
  dev.page.on("dialog", (d) => void d.accept());
  await dev.page.goto(`${baseUrl}/#/`, { waitUntil: "domcontentloaded" });
  return dev;
}

/**
 * Roda um cenário num aparelho novo e confere, no fim, que nada vazou e que a página não teve erro.
 * @param {object} env Ambiente (URL base).
 * @param {string} label Rótulo do cenário.
 * @param {(dev: object) => Promise<void>} run Passos do cenário.
 * @returns {Promise<void>}
 */
async function onDevice(env, label, run) {
  const dev = await newDevice(env.baseUrl);
  try {
    await run(dev);
    await checkClean(dev, label);
  } finally { await dev.close(); }
}

/**
 * Lê o id de rota da conta ativa na página, ou `null`.
 * @param {object} page Página do Playwright.
 * @returns {Promise<string|null>}
 */
function routeIdOf(page) {
  return page.evaluate(async () => (await import("/js/identity/index.js")).getCachedRouteIdSync() || null);
}

/**
 * Abre a tela de entrada até o campo de nome.
 * @param {object} page Página do Playwright.
 * @returns {Promise<void>}
 */
async function openEntry(page) {
  await page.locator("#btn-read-first-enter").waitFor({ state: "visible", timeout: 15000 });
  await page.locator("#btn-read-first-enter").click();
  await page.locator("#oauth-custom-name-input").waitFor({ state: "visible", timeout: 15000 });
}

/**
 * Aceita o pacto de convivência (maioridade e aceite).
 * @param {object} page Página do Playwright.
 * @returns {Promise<void>}
 */
async function acceptPact(page) {
  await page.locator("#pact-age-18").waitFor({ state: "visible", timeout: 15000 });
  await page.locator("#pact-age-18").check();
  await page.locator("#btn-pact-accept").click();
  await page.locator("#feed-inline-composer").waitFor({ state: "visible", timeout: 15000 });
}

/**
 * Cria uma conta só com nome.
 * @param {object} page Página do Playwright.
 * @param {string} name Nome de exibição.
 * @returns {Promise<string|null>} Endereço público da conta.
 */
async function createNameOnly(page, name) {
  await completeOnboarding(page, name);
  return routeIdOf(page);
}

/**
 * Toca no botão e guarda o arquivo que ele baixa.
 * @param {object} page Página do Playwright.
 * @param {string} button Seletor do botão.
 * @param {string} name Nome do arquivo na pasta temporária.
 * @returns {Promise<string>} Caminho do arquivo.
 */
async function downloadBy(page, button, name) {
  const [download] = await Promise.all([page.waitForEvent("download"), page.locator(button).click()]);
  const file = path.join(TMP, name);
  await download.saveAs(file);
  return file;
}

/** Cria com e-mail + senha, lê o kit do cartão e confirma o envio. Devolve `{ routeId, mailto, body, file }`. */
async function createWithEmail(page, name) {
  await openEntry(page);
  await page.locator("#oauth-entry-protect > summary").click();
  for (const [id, value] of [["custom-name", name], ["entry-email", EMAIL], ["entry-pass", PASS]]) await page.locator(`#oauth-${id}-input`).fill(value);
  check((await page.locator("#oauth-entry-include-phrase").count()) === 0, "a tela não oferece enviar a frase por e-mail");
  await page.locator("#btn-oauth-save-name").click();
  await page.locator("#btn-email-kit-download").waitFor({ state: "visible", timeout: 30000 });
  const mailto = await page.locator("#btn-email-kit-open-app").getAttribute("href");
  const file = await downloadBy(page, "#btn-email-kit-download", "vox-acesso.txt");
  const body = new URL(mailto).searchParams.get("body") || "";
  await page.locator("#btn-email-kit-confirm").click();
  await acceptPact(page);
  return { routeId: await routeIdOf(page), mailto, body, file };
}

/**
 * Abre a aba do Perfil que traz as cópias da conta.
 * @param {object} page Página do Playwright.
 * @returns {Promise<void>}
 */
async function openProfile(page) {
  await page.evaluate(() => { location.hash = "#/perfil?tab=about"; });
  await page.locator("#btn-wipe-local-account").waitFor({ state: "visible", timeout: 15000 });
}

/** "Apagar chaves deste navegador" pelo botão do Perfil (aceita as confirmações), espera a página de aviso e reabre o app. */
async function wipeDevice(page, baseUrl) {
  await page.locator("#feed-inline-composer").waitFor({ state: "visible", timeout: 15000 });
  await openProfile(page);
  await page.locator("#btn-wipe-local-account").click();
  await page.waitForURL("**/dados-apagados.html", { timeout: 30000 });
  await page.goto(`${baseUrl}/#/`, { waitUntil: "domcontentloaded" });
  await page.locator("#btn-read-first-enter").waitFor({ state: "visible", timeout: 15000 });
}

/**
 * Preenche os campos da tela de quem já tem conta.
 * @param {object} page Página do Playwright.
 * @param {object} options Campos a preencher.
 * @param {string} [options.email=""] E-mail.
 * @param {string} [options.pass=""] Senha.
 * @param {string} [options.kit=""] Kit de recuperação.
 * @param {string} [options.phrase=""] Frase de recuperação.
 * @param {string} [options.file=""] Arquivo de backup.
 * @returns {Promise<void>}
 */
async function fillHave(page, { email = "", pass = "", kit = "", phrase = "", file = "" }) {
  await page.evaluate(() => { document.getElementById("genesis-other-ways").open = true; });
  const typed = { "restore-email-input": email, "sovereign-passphrase-input": pass, "restore-kit-text": kit, "restore-phrase": phrase };
  for (const [id, value] of Object.entries(typed)) await page.locator(`#oauth-${id}`).fill(value);
  if (file) await page.locator("#oauth-restore-files").setInputFiles(file);
  await page.locator("#btn-oauth-restore-passphrase").click();
}

/**
 * Espera o formulário responder: conta aberta, erro, espera da rede ou a pergunta "Esta é a sua conta?".
 * @param {object} page Página do Playwright.
 * @param {string|null} prev Conta que estava no aparelho.
 * @returns {Promise<{ id: string|null, msg: string, ask: string }>} Conta nova, aviso do formulário e texto da pergunta.
 */
async function pollOutcome(page, prev) {
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    const now = await page.evaluate(async () => {
      const id = (await import("/js/identity/index.js")).getCachedRouteIdSync();
      const shown = (el) => (el?.checkVisibility() ? el.textContent.trim() : "");
      const [err, wait, ask] = ["oauth-enrich-error", "oauth-mesh-status", "genesis-confirm-text"].map((x) => shown(document.getElementById(x)));
      return { id: id || null, msg: err || wait, ask: /^(Conferindo|Procurando)/.test(ask) ? "" : ask };
    });
    if (now.id !== prev || now.msg || now.ask) return { ...now, id: now.id !== prev ? now.id : null };
    await page.waitForTimeout(200);
  }
  throw new Error("FALHOU: nem a conta mudou nem apareceu mensagem em 30 s");
}

/**
 * Preenche "Já tenho conta" e devolve a primeira resposta da tela, sem confirmar nada.
 * @param {object} page Página do Playwright.
 * @param {object} fields Campos a preencher (ver `fillHave`).
 * @returns {Promise<{ id: string|null, msg: string, ask: string, before: string|null }>}
 */
async function comeBack(page, fields) {
  await page.locator('[data-genesis-go="have"]').click();
  const before = await routeIdOf(page);
  await fillHave(page, fields);
  return { ...(await pollOutcome(page, before)), before };
}

/**
 * Responde "É esta mesmo", com o nome quando a tela o pede.
 * @param {object} page Página do Playwright.
 * @returns {Promise<void>}
 */
async function confirmAccount(page) {
  const name = page.locator("#genesis-confirm-name");
  if (await name.isVisible()) await name.fill("Bia de volta");
  await page.locator("#btn-genesis-confirm-yes").click();
}

/** Valores brutos das chaves que guardam segredo da conta (semente, par DM, conta local, cofre). */
function keyMaterial(page) {
  return page.evaluate(() => ["vox-identity-seed-v1", "vox-dm-keypair", "vox-local-account-v1", "vox-accounts-vault-v1"].map((k) => localStorage.getItem(k)).filter(Boolean));
}

/**
 * Retrato da conta do aparelho, para provar que uma recusa não mexeu em nada.
 * @param {object} page Página do Playwright.
 * @returns {Promise<string>} Endereço público e chaves guardadas.
 */
async function accountState(page) {
  return JSON.stringify([await routeIdOf(page), await keyMaterial(page)]);
}

/**
 * Despeja `localStorage` e `sessionStorage` em texto, para procurar vazamento.
 * @param {object} page Página do Playwright.
 * @returns {Promise<string>}
 */
async function storageDump(page) {
  return page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }));
}

/**
 * Garante que nenhum segredo saiu do aparelho ou ficou em claro nele, que nada de fora respondeu e que não houve erro.
 * @param {object} dev Aparelho simulado.
 * @param {string} label Rótulo usado na mensagem de erro.
 * @returns {Promise<void>}
 */
async function checkClean(dev, label) {
  check(![...dev.sent, ...dev.externalHits].some(hasSecret), `${label}: senha ou palavras apareceram num pedido`);
  check(!dev.logs.some(hasSecret), `${label}: senha ou palavras apareceram no console`);
  check(!hasSecret(dev.page.url()), `${label}: senha ou palavras apareceram no endereço da página`);
  check(!hasSecret(await storageDump(dev.page)), `${label}: senha ou palavras ficaram no storage`);
  check(dev.externalResponses.length === 0, `${label}: resposta de fora do servidor local`);
  check(dev.errors.length === 0, `${label}: erros JS na página: ${dev.errors.join(" | ")}`);
}

/**
 * Cenário: as travas do próprio roteiro funcionam. Usa só endereços reservados, que não existem na internet.
 * @param {object} env Ambiente do cenário.
 * @returns {Promise<void>}
 */
async function scenarioIsolation(env) {
  check(hasSecret(`x?p=${encodeURIComponent(PASS)}`) && !hasSecret("texto comum"), "o detector de vazamento acha a senha codificada");
  await onDevice(env, "isolamento", async (dev) => {
    const reached = await dev.page.evaluate(async () => {
      const http = await fetch("https://fora.invalid/x").then(() => true, () => false);
      const ws = (url) => new Promise((done) => {
        let opened = false;
        const s = new WebSocket(url);
        s.onmessage = () => { opened = true; };
        s.onclose = () => done(opened);
        setTimeout(() => done(s.readyState === 1), 5000);
      });
      return [http, await ws("wss://fora.invalid/"), await ws("ws://192.0.2.1/")];
    });
    check(!reached.includes(true), `algo de fora foi alcançado: ${reached}`);
    for (const url of ["https://fora.invalid/x", "wss://fora.invalid/", "ws://192.0.2.1/"]) check(dev.externalHits.includes(url), `${url} passou sem ser anotado`);
  });
  console.log("PASS [isolamento] HTTP e WebSocket de fora recusados e anotados");
}

/**
 * Cenário: criar conta só com nome, recarregar e apagar.
 * @param {object} env Ambiente do cenário.
 * @returns {Promise<void>}
 */
async function scenarioNameOnly(env) {
  await onDevice(env, "só nome", async ({ page }) => {
    const id = await createNameOnly(page, "Ana E2E");
    check(/^vx_/.test(id || ""), "conta só com nome nasce com routeId vx_");
    await page.reload({ waitUntil: "domcontentloaded" });
    check((await routeIdOf(page)) === id, "routeId estável depois de recarregar");
    const secrets = await keyMaterial(page);
    check(secrets.length >= 2, "há material de chave no storage antes de apagar");
    await wipeDevice(page, env.baseUrl);
    check((await routeIdOf(page)) !== id, "apagar remove a conta do aparelho (o boot pode semear outra, nunca a mesma)");
    const dump = await storageDump(page);
    check(secrets.every((v) => !dump.includes(v)), "nenhuma chave da conta apagada sobra no storage");
  });
  console.log("PASS [só nome] criada, estável, apagada");
}

/**
 * Publica um post e confere que ele é da conta esperada e que a assinatura vale (e deixa de valer se o texto muda).
 * @param {object} page Página do Playwright.
 * @param {string} label Rótulo usado na mensagem de erro.
 * @param {string} routeId Endereço público esperado.
 * @returns {Promise<void>}
 */
async function checkSignedPost(page, label, routeId) {
  const text = `post depois da volta ${Date.now()}`;
  await publishInlinePost(page, text);
  const post = await page.evaluate(async (body) => {
    const [cache, id] = await Promise.all([import("/js/cache-node.js"), import("/js/identity/index.js")]);
    const p = (await cache.getWirePosts()).find((x) => x.type === "topic" && x.body === body);
    if (!p) return null;
    const forged = await id.verifyPayload({ ...p, body: `${body}!` }).catch(() => false);
    return { author: p.author, valid: Boolean(await id.verifyPayload(p)), forged: Boolean(forged) };
  }, text);
  check(post?.author === routeId, `${label}: o post novo não é da conta que voltou`);
  check(post.valid && !post.forged, `${label}: a assinatura do post não prova o texto`);
}

/**
 * Volta num navegador novo, com perfil vazio: é o que a pessoa faz depois de perder o aparelho.
 * @param {object} env Ambiente do cenário.
 * @param {string} label Rótulo do caminho.
 * @param {object} fields Campos a preencher.
 * @param {string} routeId Endereço público esperado.
 * @returns {Promise<void>}
 */
async function expectReturn(env, label, fields, routeId) {
  await onDevice(env, label, async (dev) => {
    await openEntry(dev.page);
    const out = await comeBack(dev.page, fields);
    if (fields.phrase) check(out.id === null && out.ask, `${label}: a conta abriu antes de a pessoa confirmar`);
    else check(out.id === routeId, `${label}: não voltou para o mesmo endereço (${out.msg || out.ask})`);
    await finishReturn(dev.page, label, routeId, Boolean(out.ask));
  });
  console.log(`PASS [volta ${label}] mesmo endereço, idade perguntada, post assinado`);
}

/**
 * Da resposta do formulário até o feed: confirma, responde a idade, recarrega e publica.
 * @param {object} page Página do Playwright.
 * @param {string} label Rótulo usado na mensagem de erro.
 * @param {string} routeId Endereço público esperado.
 * @param {boolean} asks A tela está perguntando se a conta é esta.
 * @returns {Promise<void>}
 */
async function finishReturn(page, label, routeId, asks) {
  if (asks) await confirmAccount(page);
  await page.locator("#pact-age-18").waitFor({ state: "visible", timeout: 30000 });
  check((await routeIdOf(page)) === routeId, `${label}: voltou com outro endereço público`);
  check(!(await page.locator("#pact-age-18").isChecked()), `${label}: a idade já veio respondida`);
  await acceptPact(page);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator("#feed-inline-composer").waitFor({ state: "visible", timeout: 15000 });
  check((await routeIdOf(page)) === routeId, `${label}: o endereço mudou ao recarregar`);
  await checkSignedPost(page, label, routeId);
}

/**
 * Confere que a volta é recusada com mensagem, num navegador novo, sem abrir nem trocar conta.
 * @param {object} env Ambiente do cenário.
 * @param {string} label Rótulo usado na mensagem de erro.
 * @param {object} fields Campos a preencher.
 * @returns {Promise<void>}
 */
async function expectRefusal(env, label, fields) {
  await onDevice(env, label, async ({ page }) => {
    await openEntry(page);
    const state = await accountState(page);
    const out = await comeBack(page, fields);
    check(out.id === null && out.msg && !out.ask, `${label}: devia recusar com mensagem (${out.ask || out.msg || "sem aviso"})`);
    await page.waitForTimeout(500);
    check((await accountState(page)) === state, `${label}: a recusa mexeu na conta do aparelho`);
    console.log(safeText(`PASS [recusa ${label}] "${out.msg.slice(0, 60)}"`));
  });
}

/**
 * Lê as palavras em `#/frase`, como quem as anota no papel, e passa pela conferência da tela.
 * @param {object} page Página do aparelho com a conta.
 * @returns {Promise<string>} As 12 palavras.
 */
async function readPhraseOnScreen(page) {
  await page.evaluate(() => { location.hash = "#/frase"; });
  await page.locator("#btn-phrase-show").waitFor({ state: "visible", timeout: 15000 });
  if (await page.locator("#phrase-pass").count()) await page.locator("#phrase-pass").fill(PASS);
  await page.locator("#btn-phrase-show").click();
  await page.locator(".phrase-words li").first().waitFor({ state: "visible", timeout: 30000 });
  const words = (await page.locator(".phrase-words li").allTextContents()).map((w) => w.trim());
  check(words.length === 12, `a tela mostra 12 palavras (mostrou ${words.length})`);
  watchSecret(words.join(" "));
  await page.locator("#btn-phrase-written").click();
  for (const field of await page.locator("[data-phrase-pos]").all()) await field.fill(words[Number(await field.getAttribute("data-phrase-pos"))]);
  await page.locator("#form-phrase-confirm button[type=submit]").click();
  await page.locator("#btn-phrase-invite").waitFor({ state: "visible", timeout: 15000 });
  await page.evaluate(() => { location.hash = "#/"; });
  return words.join(" ");
}

/**
 * Troca palavras de lugar até achar uma frase errada que passa na conferência e forma outra conta.
 * @param {object} page Página do Playwright.
 * @param {string} phrase Frase certa.
 * @returns {Promise<string>}
 */
async function wrongButValidPhrase(page, phrase) {
  const wrong = await page.evaluate(async (text) => {
    const { identityFromPhrase } = await import("/js/identity/index.js");
    const words = text.split(" ");
    for (let i = 0; i < 144; i += 1) {
      const next = words.with(Math.floor(i / 12), words[i % 12]).join(" ");
      if (next !== text && (await identityFromPhrase(next).then(() => true, () => false))) return next;
    }
    return "";
  }, phrase);
  check(wrong, "não achei frase trocada que passe na conferência");
  watchSecret(wrong);
  return wrong;
}

/**
 * Cenário: palavras trocadas que formam outra conta. A tela avisa, nada abre, e a frase certa ainda volta depois.
 * @param {object} env Ambiente do cenário.
 * @param {{ wrong: string, phrase: string, routeId: string }} data Frase trocada, frase certa e endereço esperado.
 * @returns {Promise<void>}
 */
async function scenarioSwappedWords(env, { wrong, phrase, routeId }) {
  const label = "palavras trocadas";
  await onDevice(env, label, async ({ page }) => {
    await openEntry(page);
    const state = await accountState(page);
    const out = await comeBack(page, { phrase: wrong });
    check(/outra conta, vazia/.test(out.ask), `${label}: a tela não avisou que pode ser outra conta, vazia`);
    await page.waitForTimeout(500);
    check((await accountState(page)) === state, `${label}: abriu uma conta antes do sim`);
    await page.locator("#btn-genesis-confirm-back").click();
    await page.locator("#oauth-restore-phrase").waitFor({ state: "visible", timeout: 15000 });
    check((await accountState(page)) === state, `${label}: voltar e corrigir abriu uma conta`);
    await fillHave(page, { phrase });
    check((await pollOutcome(page, out.before)).ask, `${label}: a frase certa não chegou à confirmação`);
    await finishReturn(page, label, routeId, true);
  });
  console.log(`PASS [${label}] avisou, não abriu conta vazia, e a frase corrigida voltou`);
}

/**
 * Restaura um arquivo pelo Perfil e espera o aviso certo.
 * @param {object} page Página do Playwright.
 * @param {string} file Caminho do arquivo.
 * @param {string} pass Senha digitada.
 * @param {RegExp} expected Aviso esperado.
 * @returns {Promise<void>}
 */
async function importInProfile(page, file, pass, expected) {
  await openProfile(page);
  await page.locator("#input-sovereignty-passphrase").fill(pass);
  await page.locator("#file-import-account").setInputFiles(file);
  await page.locator("[class*=toast]").filter({ hasText: expected }).first().waitFor({ state: "visible", timeout: 30000 });
}

/**
 * Cenário: num aparelho que já tem outra conta, arquivo cortado ou senha errada não mexem nela; o arquivo certo abre.
 * @param {object} env Ambiente do cenário.
 * @param {{ voxid: string, cut: string, routeId: string }} data Arquivo inteiro, arquivo cortado e endereço esperado.
 * @returns {Promise<void>}
 */
async function scenarioOtherAccountStays(env, { voxid, cut, routeId }) {
  const label = "aparelho com outra conta";
  await onDevice(env, label, async ({ page }) => {
    await createNameOnly(page, "Caio E2E");
    const state = await accountState(page);
    for (const [file, pass, notice] of [[voxid, WRONG_PASS, /senha incorreta/i], [cut, PASS, /não é JSON/i]]) {
      await importInProfile(page, file, pass, notice);
      check((await accountState(page)) === state, `${label}: a recusa mexeu na conta`);
      await page.reload({ waitUntil: "domcontentloaded" });
    }
    await importInProfile(page, voxid, PASS, /restaurada com sucesso/i);
    check((await routeIdOf(page)) === routeId, `${label}: o arquivo certo não abriu a conta`);
  });
  console.log(`PASS [${label}] recusas deixaram a conta e as chaves como estavam`);
}

/**
 * Baixa o `.voxid` pelo Perfil, confere que ele não leva segredo em claro e faz uma cópia cortada.
 * @param {object} page Página do aparelho com a conta.
 * @returns {Promise<{ voxid: string, cut: string }>}
 */
async function exportVoxid(page) {
  await openProfile(page);
  await page.locator("#input-sovereignty-passphrase").fill(PASS);
  const voxid = await downloadBy(page, "#btn-export-account", "conta.voxid");
  const text = fs.readFileSync(voxid, "utf8");
  check(!hasSecret(text) && !/"d"\s*:/.test(text), "o .voxid leva segredo em claro");
  const cut = path.join(TMP, "cortado.voxid");
  fs.writeFileSync(cut, text.slice(0, Math.floor(text.length / 2)));
  await page.evaluate(() => { location.hash = "#/"; });
  return { voxid, cut };
}

/**
 * Cria a conta com e-mail e senha, guarda todas as saídas dela e apaga o aparelho.
 * @param {object} env Ambiente do cenário.
 * @returns {Promise<object>} `routeId`, `link`, `code`, `txt`, `voxid`, `cut`, `phrase` e `wrong`.
 */
async function prepareAccount(env) {
  const out = {};
  await onDevice(env, "e-mail", async ({ page }) => {
    const kit = await createWithEmail(page, "Bia E2E");
    check(/^vx_/.test(kit.routeId || ""), "conta com e-mail nasce com routeId");
    const phrase = await readPhraseOnScreen(page);
    check(![kit.mailto, kit.body, fs.readFileSync(kit.file, "utf8")].some(hasSecret), "o kit não leva a senha nem as palavras");
    const files = await exportVoxid(page);
    const wrong = await wrongButValidPhrase(page, phrase);
    const secrets = await keyMaterial(page);
    await wipeDevice(page, env.baseUrl);
    const left = await storageDump(page);
    check(secrets.every((v) => !left.includes(v)), "apagar (com cofre) não deixa chave nem cofre da conta antiga");
    const link = kit.body.match(/https?:\/\/\S+#\/sync\?b=\S+/)?.[0] || "";
    const code = kit.body.match(/VOX1:\S+/)?.[0] || "";
    check(link && code, "kit traz link e código");
    Object.assign(out, files, { routeId: kit.routeId, link, code, txt: kit.file, phrase, wrong });
  });
  console.log("PASS [e-mail] conta criada, cópias guardadas sem segredo em claro, aparelho apagado");
  return out;
}

/**
 * Recusas em navegador novo: nenhuma abre conta e todas dizem por quê.
 * @param {object} env Ambiente do cenário.
 * @param {object} acc Conta de `prepareAccount`.
 * @returns {Promise<void>}
 */
async function scenarioRefusals(env, acc) {
  const words = acc.phrase.split(" ");
  await expectRefusal(env, "link com senha errada", { email: EMAIL, pass: WRONG_PASS, kit: acc.link });
  await expectRefusal(env, "texto sem link nem código", { email: EMAIL, pass: PASS, kit: "isto não é um kit" });
  await expectRefusal(env, ".voxid com senha errada", { pass: WRONG_PASS, file: acc.voxid });
  await expectRefusal(env, ".voxid cortado", { pass: PASS, file: acc.cut });
  await expectRefusal(env, "palavra que não existe", { phrase: ["zzzz", ...words.slice(1)].join(" ") });
  await expectRefusal(env, "falta uma palavra", { phrase: words.slice(1).join(" ") });
  await expectRefusal(env, "e-mail e senha sem cofre em lugar nenhum", { email: EMAIL, pass: PASS });
}

/**
 * Voltas em navegador novo, uma por caminho que a tela oferece a um aparelho sozinho.
 * @param {object} env Ambiente do cenário.
 * @param {object} acc Conta de `prepareAccount`.
 * @returns {Promise<void>}
 */
async function scenarioReturns(env, acc) {
  await expectReturn(env, "link + senha", { email: EMAIL, pass: PASS, kit: acc.link }, acc.routeId);
  await expectReturn(env, "código VOX1 + senha", { email: EMAIL, pass: PASS, kit: acc.code }, acc.routeId);
  await expectReturn(env, "arquivo .txt + senha", { email: EMAIL, pass: PASS, file: acc.txt }, acc.routeId);
  await expectReturn(env, "arquivo .voxid + senha", { pass: PASS, file: acc.voxid }, acc.routeId);
  await expectReturn(env, "12 palavras (sem senha)", { phrase: acc.phrase }, acc.routeId);
}

/**
 * Roda os cenários de login; qualquer falha sobe para quem chamou.
 * @returns {Promise<void>}
 */
async function main() {
  const started = Date.now();
  const srv = await startStaticClientServer();
  const env = { baseUrl: srv.baseUrl };
  try {
    await scenarioIsolation(env);
    await scenarioNameOnly(env);
    const acc = await prepareAccount(env);
    await scenarioRefusals(env, acc);
    await scenarioSwappedWords(env, acc);
    await scenarioReturns(env, acc);
    await scenarioOtherAccountStays(env, acc);
    console.log(`LT-08 E2E do login: todos os cenários passaram em ${((Date.now() - started) / 1000).toFixed(1).replace(".", ",")} s.`);
  } finally {
    fs.rmSync(TMP, { recursive: true, force: true });
    await srv.close();
  }
}

watchSecret(PASS);
watchSecret(WRONG_PASS);
main().catch((err) => {
  console.error(safeText(err?.stack || err));
  process.exit(1);
});
