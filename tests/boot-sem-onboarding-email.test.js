/**
 * @file PM-01: o fluxo de e-mail e cofre da entrada (`app/onboarding-email.js`) sai do grafo estático de boot.
 * `app/onboarding.js` carrega o módulo sob demanda via `app/lazy-module.js`; o arquivo segue no `SHELL_ASSETS` (precache offline).
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { installDom, makeEl, settle } from "./helpers/cov-t5-dom.mjs";
import { staticModules } from "../scripts/shell-graph.mjs";
import { importSpecifiers } from "../scripts/layers-lib.mjs";
import { readSwList } from "../scripts/shell-closure-lib.mjs";
import { onboardingEmail, openOAuthEnrichModal } from "../client/js/app/onboarding.js";

const client = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "client");
const FORA_DO_BOOT = ["js/app/onboarding-email.js"];

function modalDom(extra = {}) {
  const error = makeEl({ hidden: true });
  const container = makeEl({ id: "modal-container" });
  const ids = {
    "modal-container": container,
    "oauth-enrich-error": error,
    "form-oauth-custom-name": makeEl(),
    "oauth-custom-name-input": makeEl({ value: "Ana" }),
    "oauth-entry-email-input": makeEl({ value: "" }),
    "oauth-entry-pass-input": makeEl({ value: "" }),
    "btn-oauth-save-name": makeEl(),
    "form-oauth-restore-passphrase": makeEl(),
    "btn-oauth-restore-passphrase": makeEl(),
    "btn-oauth-skip": makeEl(),
    ...extra,
  };
  installDom({ ids });
  return { ids, error, container };
}

test("o grafo estático de app.js não inclui app/onboarding-email.js", () => {
  const boot = staticModules(client, ["js/app.js"]);
  assert.deepEqual(
    FORA_DO_BOOT.filter((m) => boot.has(m)),
    [],
    "onboarding-email.js voltou ao boot estático",
  );
});

test("app/onboarding-email.js segue no SHELL_ASSETS (precache offline)", () => {
  const sw = new Set(readSwList(fs.readFileSync(path.join(client, "sw.js"), "utf8"), "SHELL_ASSETS"));
  assert.deepEqual(
    FORA_DO_BOOT.filter((m) => !sw.has(`./${m}`)),
    [],
    "onboarding-email.js saiu do SHELL_ASSETS",
  );
});

test("app/onboarding.js e onboarding-side-effects.js não importam onboarding-email.js estaticamente", () => {
  const onboardingSrc = fs.readFileSync(path.join(client, "js", "app", "onboarding.js"), "utf8");
  const sideEffectsSrc = fs.readFileSync(path.join(client, "js", "app", "onboarding-side-effects.js"), "utf8");
  assert.deepEqual(
    importSpecifiers(onboardingSrc, { dynamic: false }).filter((s) => s.includes("onboarding-email.js")),
    [],
    "onboarding.js não deve importar onboarding-email.js estaticamente",
  );
  assert.deepEqual(
    importSpecifiers(sideEffectsSrc, { dynamic: false }).filter((s) => s.includes("onboarding-email.js")),
    [],
    "onboarding-side-effects.js não deve importar onboarding-email.js estaticamente",
  );
  assert.deepEqual(
    importSpecifiers(sideEffectsSrc, { static: false }).filter((s) => s.includes("onboarding-email.js")),
    ["./onboarding-email.js"],
    "onboarding-side-effects.js deve carregar onboarding-email.js por import()",
  );
});

test("falha ao carregar onboarding-email.js no envio com e-mail mostra erro e permite tentar de novo", async () => {
  localStorage.clear();
  globalThis.sessionStorage?.clear();
  const { ids, error } = modalDom({
    "oauth-entry-email-input": makeEl({ value: "ana@exemplo.com" }),
    "oauth-entry-pass-input": makeEl({ value: "senha-longa-123" }),
  });
  let tentativas = 0;
  let submits = 0;
  const restaura = onboardingEmail.useLoaderForTests(async () => {
    tentativas += 1;
    if (tentativas <= 2) throw new Error("sem rede");
    return {
      readGenesisResume: () => null,
      bindEmailEntryForm: () => ({ submit: async () => { submits += 1; } }),
      restoreFromForm: async () => {},
      resumeGenesisAfterRender: () => {},
    };
  });
  try {
    openOAuthEnrichModal();
    await settle();
    assert.equal(tentativas, 1);
    assert.equal(error.textContent, "", "pré-carga silenciosa não mostra erro antes da ação");
    await ids["form-oauth-custom-name"].fire("submit");
    await settle();
    assert.equal(tentativas, 2);
    assert.match(error.textContent, /Não foi possível carregar/);
    assert.equal(ids["btn-oauth-save-name"].disabled, false);
    await ids["form-oauth-custom-name"].fire("submit");
    await settle();
    assert.equal(tentativas, 3);
    assert.equal(submits, 1);
  } finally {
    restaura();
  }
});

test("fechar o modal durante a carga de onboarding-email.js não liga o formulário antigo", async () => {
  localStorage.clear();
  globalThis.sessionStorage?.clear();
  const { ids } = modalDom();
  let resolver = null;
  let ligados = 0;
  const restaura = onboardingEmail.useLoaderForTests(() => new Promise((resolve) => { resolver = resolve; }));
  try {
    openOAuthEnrichModal();
    await settle();
    assert.ok(resolver, "carga em andamento");
    await ids["btn-oauth-skip"].fire("click");
    resolver({
      readGenesisResume: () => null,
      bindEmailEntryForm: () => { ligados += 1; return { submit: async () => {} }; },
      restoreFromForm: async () => {},
      resumeGenesisAfterRender: () => {},
    });
    await settle();
    assert.equal(ligados, 0, "modal fechado antes da carga não recebe ouvintes");
  } finally {
    restaura();
  }
});
