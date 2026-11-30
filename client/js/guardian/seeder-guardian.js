/**
 * @file Modo Guardião na Tomada (REV-15, F2): decide se o aparelho pode repassar agora. O celular só serve de nó com
 * Wi-Fi e na tomada, e o código não supõe nada que o navegador não diga: sem a API de rede ou de bateria, a pessoa
 * confirma na hora ("estou no Wi-Fi", "está na tomada"), e a confirmação vale só para esta sessão.
 *
 * O teto de armazenamento é de 500 MB, configurável para menos. Só ele fica em `localStorage`: o modo nunca é lembrado
 * (liga só por ação explícita, a cada vez) e as confirmações não são guardadas.
 *
 * @module guardian/seeder-guardian
 * @see docs/specs/guardiao-na-tomada-rev15.md
 */

const STORAGE_KEY = "vox-guardian-config";

/** Teto de armazenamento do Guardião, em MB: valor padrão e máximo. */
export const GUARDIAN_QUOTA_MAX_MB = 500;

/** Tipos de conexão que o Guardião aceita como "rede de casa". */
const WIFI_TYPES = new Set(["wifi", "ethernet"]);

/**
 * Normaliza o teto pedido: inteiro de 1 a 500 MB. Um valor abaixo de 1 vira 1 e um acima de 500 vira 500; o que não é
 * número (texto, vazio, `null`, `NaN`) vira o padrão, 500.
 *
 * @param {unknown} value Valor pedido.
 * @returns {number} Teto em MB.
 */
function normalizeQuota(value) {
  const isNumeric = typeof value === "number" || (typeof value === "string" && value.trim() !== "");
  const n = isNumeric ? Number(value) : NaN;
  if (!Number.isFinite(n)) return GUARDIAN_QUOTA_MAX_MB;
  return Math.min(Math.max(Math.floor(n), 1), GUARDIAN_QUOTA_MAX_MB);
}

/**
 * Configuração do Guardião neste aparelho. O modo vem sempre desligado e só Wi-Fi e tomada são obrigatórios (os dois
 * campos existem para a tela e valem sempre `true`); só o teto vem do armazenamento.
 *
 * @returns {{enabled: false, quotaMb: number, onlyWifi: true, onlyCharging: true}} O padrão quando não há nada guardado ou o JSON está inválido.
 */
export function getGuardianQuotaConfig() {
  let stored = null;
  try {
    stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
  } catch {}
  return { enabled: false, quotaMb: normalizeQuota(stored?.quotaMb), onlyWifi: true, onlyCharging: true };
}

/**
 * Guarda o teto do Guardião. Os outros campos são ignorados: o modo não é lembrado e Wi-Fi e tomada são obrigatórios.
 *
 * @param {{quotaMb?: number}} [partial={}] Teto novo, em MB.
 * @returns {object} A configuração como ficou.
 * @throws {DOMException} Se o armazenamento está cheio ou bloqueado.
 */
export function saveGuardianQuotaConfig(partial = {}) {
  const quotaMb = normalizeQuota(partial.quotaMb ?? getGuardianQuotaConfig().quotaMb);
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ quotaMb }));
  return getGuardianQuotaConfig();
}

/**
 * Lê a bateria pela Battery Status API. Sem a API, não supõe nada.
 *
 * @param {Navigator|object} [nav=globalThis.navigator] Navegador.
 * @returns {Promise<{known: boolean, charging?: boolean}>} `known: false` quando o navegador não diz.
 */
export async function readBatteryStatus(nav = globalThis.navigator) {
  try {
    if (typeof nav?.getBattery === "function") {
      const b = await nav.getBattery();
      return { known: true, charging: Boolean(b.charging) };
    }
  } catch {}
  return { known: false };
}

/**
 * Lê o tipo de conexão pela Network Information API, em três estados.
 *
 * @param {Navigator|object} [nav=globalThis.navigator] Navegador.
 * @returns {{kind: "wifi"|"cellular"|"desconhecido", saveData: boolean}} `desconhecido` quando o navegador não diz o
 *   tipo (sem a API, ou com a API sem `type`); `saveData` é o modo de economia de dados.
 */
export function readNetworkStatus(nav = globalThis.navigator) {
  try {
    const conn = nav?.connection;
    const type = String(conn?.type || "").toLowerCase();
    const saveData = Boolean(conn?.saveData);
    if (WIFI_TYPES.has(type)) return { kind: "wifi", saveData };
    if (type === "cellular") return { kind: "cellular", saveData };
    return { kind: "desconhecido", saveData };
  } catch {
    return { kind: "desconhecido", saveData: false };
  }
}

/**
 * Motivo de pausa por rede, ou `""` se a rede deixa seguir.
 *
 * @param {{kind: string, saveData: boolean}} net Resultado de {@link readNetworkStatus}.
 * @param {boolean} wifiConfirmed Se a pessoa confirmou "estou no Wi-Fi" nesta sessão.
 * @returns {string} `save_data`, `cellular_connection`, `needs_wifi_confirmation` ou `""`.
 */
function networkBlock(net, wifiConfirmed) {
  if (net.saveData) return "save_data";
  if (net.kind === "cellular") return "cellular_connection";
  if (net.kind === "desconhecido" && !wifiConfirmed) return "needs_wifi_confirmation";
  return "";
}

/**
 * Motivo de pausa pela tomada, ou `""` se pode seguir: com a API, só roda carregando; sem ela, só com a confirmação.
 *
 * @param {{known: boolean, charging?: boolean}} battery Resultado de {@link readBatteryStatus}.
 * @param {boolean} chargingConfirmed Se a pessoa confirmou "está na tomada" nesta sessão.
 * @returns {string} `not_charging`, `needs_charging_confirmation` ou `""`.
 */
function chargingBlock(battery, chargingConfirmed) {
  if (battery.known) return battery.charging ? "" : "not_charging";
  return chargingConfirmed ? "" : "needs_charging_confirmation";
}

/**
 * Diz se o Guardião pode repassar agora. Ordem dos motivos: desligado, rede, tomada, teto cheio.
 *
 * @param {object|null} [config=null] Configuração (`enabled`, `quotaMb`); `null` lê a guardada.
 * @param {{nav?: Navigator|object, confirmed?: {wifi?: boolean, charging?: boolean}|null, usageMb?: number}|null} [ctx={}]
 *   Navegador; confirmações manuais da sessão (`null` vale como nenhuma); e o armazenamento já usado, em MB (sem ele o
 *   teto não é checado).
 * @returns {Promise<{permitted: boolean, reason: string}>} Decisão e motivo: `disabled`, `save_data`,
 *   `cellular_connection`, `needs_wifi_confirmation`, `not_charging`, `needs_charging_confirmation`, `quota_full` ou `ready`.
 */
export async function isSeedingPermitted(config = null, ctx = {}) {
  const { nav = globalThis.navigator, confirmed, usageMb } = ctx ?? {};
  const cfg = config || getGuardianQuotaConfig();
  if (!cfg.enabled) return { permitted: false, reason: "disabled" };
  const net = networkBlock(readNetworkStatus(nav), Boolean(confirmed?.wifi));
  if (net) return { permitted: false, reason: net };
  const power = chargingBlock(await readBatteryStatus(nav), Boolean(confirmed?.charging));
  if (power) return { permitted: false, reason: power };
  const quotaMb = normalizeQuota(cfg.quotaMb);
  if (Number.isFinite(usageMb) && usageMb >= quotaMb) return { permitted: false, reason: "quota_full" };
  return { permitted: true, reason: "ready" };
}

/**
 * Estima uso e espaço disponível pela Storage API, em MB.
 *
 * @param {Navigator|object} [nav=globalThis.navigator] Navegador.
 * @returns {Promise<{usageMb: number, totalAvailableMb: number}|null>} `null` sem a API ou se ela falha: não há medição.
 */
export async function estimateGuardianStorage(nav = globalThis.navigator) {
  try {
    if (typeof nav?.storage?.estimate === "function") {
      const est = await nav.storage.estimate();
      return {
        usageMb: Math.round((est.usage || 0) / (1024 * 1024)),
        totalAvailableMb: Math.round((est.quota || 0) / (1024 * 1024)),
      };
    }
  } catch {}
  return null;
}
