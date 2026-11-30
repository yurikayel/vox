/**
 * @file Guardião na Tomada (REV-15, F2): leitura de rede em três estados, confirmação manual de Wi-Fi e de tomada
 * quando o navegador não diz, só carregando quando diz, pausa em rede móvel e em economia de dados, teto de 500 MB
 * configurável e o modo que nunca é lembrado. Navegador de mentira passado por parâmetro.
 */
import "../tests/setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import * as guardian from "../client/js/guardian/seeder-guardian.js";
import { renderGuardianSettingsCard } from "../client/js/labs/parado/settings-guardian.js";

const ON = { enabled: true, quotaMb: 500 };
const bateria = (charging) => ({ getBattery: async () => ({ charging, level: 0.9 }) });
const wifi = { connection: { type: "wifi", saveData: false } };
const nav = (...partes) => Object.assign({}, ...partes);

test("config: padrão seguro, teto de 500 MB e modo desligado", () => {
  localStorage.clear();
  assert.deepEqual(guardian.getGuardianQuotaConfig(), { enabled: false, quotaMb: 500, onlyWifi: true, onlyCharging: true });
});

test("teto: configurável de 1 a 500 MB; abaixo de 1 vira 1, acima de 500 vira 500, e o que não é número vira 500", () => {
  localStorage.clear();
  assert.equal(guardian.saveGuardianQuotaConfig({ quotaMb: 120 }).quotaMb, 120);
  assert.equal(guardian.getGuardianQuotaConfig().quotaMb, 120, "o teto fica guardado");
  assert.equal(guardian.saveGuardianQuotaConfig({ quotaMb: 2048 }).quotaMb, 500, "o antigo 2 GB não existe mais");
  for (const abaixo of [0, 0.5, -3, "0", "-7"]) {
    assert.equal(guardian.saveGuardianQuotaConfig({ quotaMb: abaixo }).quotaMb, 1, `${JSON.stringify(abaixo)} vira o piso, não o máximo`);
  }
  for (const lixo of ["abc", "", "  ", NaN, {}, [], true, Infinity]) {
    assert.equal(guardian.saveGuardianQuotaConfig({ quotaMb: lixo }).quotaMb, 500, `${String(lixo)} vira o padrão, 500`);
  }
  assert.equal(guardian.saveGuardianQuotaConfig({ quotaMb: "250" }).quotaMb, 250, "número em texto vale");
  assert.equal(guardian.saveGuardianQuotaConfig({ quotaMb: 1 }).quotaMb, 1);
  assert.equal(guardian.saveGuardianQuotaConfig({ quotaMb: 33.9 }).quotaMb, 33);
});

test("save sem quotaMb mantém o teto guardado", () => {
  localStorage.clear();
  guardian.saveGuardianQuotaConfig({ quotaMb: 120 });
  assert.equal(guardian.saveGuardianQuotaConfig({}).quotaMb, 120);
  assert.equal(guardian.saveGuardianQuotaConfig().quotaMb, 120);
  assert.equal(guardian.getGuardianQuotaConfig().quotaMb, 120);
});

test("o modo nunca é lembrado: ligar e salvar não grava enabled nem confirmações", () => {
  localStorage.clear();
  const salvo = guardian.saveGuardianQuotaConfig({ enabled: true, quotaMb: 200, onlyWifi: false, onlyCharging: false, minBatteryLevel: 0.9 });
  assert.equal(salvo.enabled, false);
  assert.equal(salvo.onlyWifi, true);
  assert.equal(salvo.onlyCharging, true);
  assert.deepEqual(JSON.parse(localStorage.getItem("vox-guardian-config")), { quotaMb: 200 });
  localStorage.setItem("vox-guardian-config", JSON.stringify({ enabled: true, quotaMb: 2048 }));
  assert.equal(guardian.getGuardianQuotaConfig().enabled, false, "um enabled antigo guardado é ignorado");
  assert.equal(guardian.getGuardianQuotaConfig().quotaMb, 500);
});

test("config: JSON inválido guardado cai no padrão", () => {
  localStorage.setItem("vox-guardian-config", "{quebrado");
  assert.equal(guardian.getGuardianQuotaConfig().quotaMb, 500);
});

test("rede: wifi, ethernet, cellular e desconhecido; sem a API não supõe Wi-Fi", () => {
  assert.equal(guardian.readNetworkStatus(wifi).kind, "wifi");
  assert.equal(guardian.readNetworkStatus({ connection: { type: "ethernet" } }).kind, "wifi");
  assert.equal(guardian.readNetworkStatus({ connection: { type: "cellular" } }).kind, "cellular");
  assert.equal(guardian.readNetworkStatus({ connection: { effectiveType: "4g" } }).kind, "desconhecido", "API sem type");
  assert.equal(guardian.readNetworkStatus({}).kind, "desconhecido", "sem a API");
  assert.equal(guardian.readNetworkStatus(undefined).kind, "desconhecido");
  assert.equal(guardian.readNetworkStatus({ connection: { type: "wifi", saveData: true } }).saveData, true);
});

test("rede: um navegador cujo connection lança vira desconhecido, sem lançar e sem supor Wi-Fi", () => {
  const quebrado = {
    get connection() {
      throw new Error("x");
    },
  };
  assert.deepEqual(guardian.readNetworkStatus(quebrado), { kind: "desconhecido", saveData: false });
});

test("bateria: com a API diz se carrega; sem ela, known é false e nada é suposto", async () => {
  assert.deepEqual(await guardian.readBatteryStatus(bateria(true)), { known: true, charging: true });
  assert.deepEqual(await guardian.readBatteryStatus(bateria(false)), { known: true, charging: false });
  assert.deepEqual(await guardian.readBatteryStatus({}), { known: false });
  assert.deepEqual(await guardian.readBatteryStatus({ getBattery: async () => { throw new Error("x"); } }), { known: false });
});

test("desligado: nada roda, seja qual for o aparelho", async () => {
  const r = await guardian.isSeedingPermitted({ enabled: false }, { nav: nav(wifi, bateria(true)) });
  assert.deepEqual(r, { permitted: false, reason: "disabled" });
});

test("com as duas APIs: Wi-Fi e carregando liberam, sem pedir confirmação", async () => {
  const r = await guardian.isSeedingPermitted(ON, { nav: nav(wifi, bateria(true)) });
  assert.deepEqual(r, { permitted: true, reason: "ready" });
});

test("só carregando quando a API existe: na bateria pausa, e a confirmação manual não vale", async () => {
  const r = await guardian.isSeedingPermitted(ON, { nav: nav(wifi, bateria(false)), confirmed: { wifi: true, charging: true } });
  assert.deepEqual(r, { permitted: false, reason: "not_charging" });
});

test("sem a API de rede: pede a confirmação de Wi-Fi; confirmada, segue", async () => {
  const sem = nav(bateria(true));
  assert.equal((await guardian.isSeedingPermitted(ON, { nav: sem })).reason, "needs_wifi_confirmation");
  assert.equal((await guardian.isSeedingPermitted(ON, { nav: sem, confirmed: { charging: true } })).reason, "needs_wifi_confirmation");
  assert.equal((await guardian.isSeedingPermitted(ON, { nav: sem, confirmed: { wifi: true } })).permitted, true);
});

test("sem a API de bateria: pede a confirmação de tomada; confirmada, segue", async () => {
  const sem = nav(wifi);
  assert.equal((await guardian.isSeedingPermitted(ON, { nav: sem })).reason, "needs_charging_confirmation");
  assert.equal((await guardian.isSeedingPermitted(ON, { nav: sem, confirmed: { wifi: true } })).reason, "needs_charging_confirmation");
  assert.deepEqual(await guardian.isSeedingPermitted(ON, { nav: sem, confirmed: { charging: true } }), { permitted: true, reason: "ready" });
});

test("sem nenhuma das duas APIs: precisa das duas confirmações, e só com as duas roda", async () => {
  assert.equal((await guardian.isSeedingPermitted(ON, { nav: {} })).reason, "needs_wifi_confirmation");
  assert.equal((await guardian.isSeedingPermitted(ON, { nav: {}, confirmed: { wifi: true } })).reason, "needs_charging_confirmation");
  assert.equal((await guardian.isSeedingPermitted(ON, { nav: {}, confirmed: { wifi: true, charging: true } })).permitted, true);
});

test("rede móvel pausa, mesmo com a confirmação de Wi-Fi e na tomada", async () => {
  const celular = nav({ connection: { type: "cellular" } }, bateria(true));
  const r = await guardian.isSeedingPermitted(ON, { nav: celular, confirmed: { wifi: true, charging: true } });
  assert.deepEqual(r, { permitted: false, reason: "cellular_connection" });
});

test("economia de dados (saveData) pausa, mesmo no Wi-Fi e com as duas confirmações", async () => {
  const eco = nav({ connection: { type: "wifi", saveData: true } }, bateria(true));
  assert.deepEqual(await guardian.isSeedingPermitted(ON, { nav: eco }), { permitted: false, reason: "save_data" });
  const confirmado = await guardian.isSeedingPermitted(ON, { nav: eco, confirmed: { wifi: true, charging: true } });
  assert.deepEqual(confirmado, { permitted: false, reason: "save_data" });
});

test("confirmed null ou undefined vale como nenhuma confirmação, sem lançar; ctx null também", async () => {
  const sem = { nav: {} };
  for (const confirmed of [null, undefined]) {
    assert.equal((await guardian.isSeedingPermitted(ON, { ...sem, confirmed })).reason, "needs_wifi_confirmation");
  }
  assert.equal((await guardian.isSeedingPermitted(ON, null)).permitted === false, true, "ctx null não lança");
  assert.equal((await guardian.isSeedingPermitted(ON, { nav: nav(wifi, bateria(true)), confirmed: null })).permitted, true);
});

test("GUARDIAN_LIMITS (2 GB fixo, 4 GB por dia) não existe mais no compromisso de armazenamento", async () => {
  const modo = await import("../client/js/supporter-mode.js");
  assert.equal("GUARDIAN_LIMITS" in modo, false);
  assert.equal(guardian.GUARDIAN_QUOTA_MAX_MB, 500);
});

test("teto: com o uso no teto ou acima pausa por quota_full; abaixo segue; sem medição não checa", async () => {
  const ok = nav(wifi, bateria(true));
  const cfg = { enabled: true, quotaMb: 100 };
  assert.deepEqual(await guardian.isSeedingPermitted(cfg, { nav: ok, usageMb: 100 }), { permitted: false, reason: "quota_full" });
  assert.equal((await guardian.isSeedingPermitted(cfg, { nav: ok, usageMb: 250 })).reason, "quota_full");
  assert.equal((await guardian.isSeedingPermitted(cfg, { nav: ok, usageMb: 99 })).permitted, true);
  assert.equal((await guardian.isSeedingPermitted(cfg, { nav: ok })).permitted, true);
  assert.equal((await guardian.isSeedingPermitted({ enabled: true, quotaMb: 9999 }, { nav: ok, usageMb: 500 })).reason, "quota_full", "teto acima de 500 vale 500");
});

test("config guardada é lida quando não se passa configuração", async () => {
  localStorage.clear();
  const r = await guardian.isSeedingPermitted(null, { nav: nav(wifi, bateria(true)) });
  assert.equal(r.reason, "disabled", "o modo nunca vem ligado da config");
});

test("armazenamento: mede pela Storage API e devolve null sem a API (nada de número inventado)", async () => {
  const medido = await guardian.estimateGuardianStorage({ storage: { estimate: async () => ({ usage: 5 * 1024 * 1024, quota: 800 * 1024 * 1024 }) } });
  assert.deepEqual(medido, { usageMb: 5, totalAvailableMb: 800 });
  assert.equal(await guardian.estimateGuardianStorage({}), null);
  assert.equal(await guardian.estimateGuardianStorage({ storage: { estimate: async () => { throw new Error("x"); } } }), null);
});

test("cartão do Guardião (ainda fora do app): gera HTML com badge e opções", () => {
  const cfg = { enabled: true, onlyWifi: true, onlyCharging: true, quotaMb: 500 };
  const html = renderGuardianSettingsCard(cfg, { enabled: true, permitted: true, reason: "ready" });
  assert.ok(html.includes("Modo Guardião da Praça"));
  assert.ok(html.includes("Pronto para Semear 🟢"));
  assert.ok(html.includes('id="chk-guardian-enabled" checked'));
  assert.ok(html.includes('id="guardian-quota"'));
});
