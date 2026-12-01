/**
 * @file Quem é a conta dona das DMs que se leem e se guardam agora. As DMs ficam no armazém do aparelho (IndexedDB), e cada
 * uma tem a conta dona (`owner`); quem guarda e lê DM (`cache-node-dm`, `dm-messenger`, `vox-welcome-profile`) pergunta
 * aqui qual é a conta ativa e quais contas o aparelho tem. A fonte vem da conta local (`identity/local-account.js` a registra ao
 * ser carregada), porque esses módulos de base não podem importar a conta (camadas, ciclo). Sem fonte registrada (testes de
 * módulo que não carregam a conta), não há conta: tudo é de um dono só, "", como era antes de as DMs terem dono.
 * @module dm-owner
 */

/** @type {{ activeId: () => string, accountIds: () => string[] }} */
let source = { activeId: () => "", accountIds: () => [] };

/**
 * Registra de onde vêm a conta ativa e as contas do aparelho.
 * @param {{ activeId: () => string, accountIds: () => string[] }} next Leitores síncronos da conta local.
 * @returns {void}
 */
export function registerDmOwnerSource(next) {
  source = next;
}

/**
 * Conta ativa agora (`vx_…`), ou "" se ainda não há.
 * @returns {string} Dono das DMs que se leem e se guardam neste momento.
 */
export function activeDmOwner() {
  return source.activeId() || "";
}

/**
 * Contas deste aparelho: a ativa e as do cofre.
 * @returns {string[]} Rotas (`vx_…`), sem repetir.
 */
export function deviceAccountIds() {
  const ids = new Set(source.accountIds());
  const active = activeDmOwner();
  if (active) ids.add(active);
  return [...ids].filter(Boolean);
}

/** Chave do registro "de quem é a carteira deste aparelho" (`{ address, routeId, how }`). Sai no apagamento do aparelho (prefixo `vox-`). */
export const WALLET_OWNER_KEY = "vox-wallet-owner-v1";

/** Endereços cuja pergunta "de qual conta é esta carteira?" a pessoa respondeu "não sei" nesta sessão: não se pergunta de novo até recarregar. */
const askedNotSure = new Set();

/**
 * Lê o registro do dono da carteira.
 * @returns {{address: string, routeId: string, how: string}|null} Registro bem formado, ou `null`.
 */
function readWalletOwnerRecord() {
  try {
    const rec = JSON.parse(globalThis.localStorage?.getItem(WALLET_OWNER_KEY) || "null");
    return rec && typeof rec.address === "string" && typeof rec.routeId === "string" ? rec : null;
  } catch {
    return null;
  }
}

/**
 * Conta dona de uma carteira. O registro vale só para o endereço em que foi feito e só enquanto a conta ainda existe neste
 * aparelho: carteira trocada ou conta removida voltam a "sem dono".
 * @param {string} address Endereço da carteira (o `from`/`to` das DMs enviadas com ela).
 * @returns {string} Rota (`vx_…`) da dona, ou "" se não há dono registrado.
 */
export function getWalletOwner(address) {
  const rec = readWalletOwnerRecord();
  if (!address || !rec || rec.address !== address) return "";
  return deviceAccountIds().includes(rec.routeId) ? rec.routeId : "";
}

/**
 * Conta registrada como dona da carteira, sem conferir o endereço (serve para limpar o registro quando a conta é removida).
 * @returns {string} Rota (`vx_…`) registrada, ou "".
 */
export function registeredWalletOwnerRoute() {
  return readWalletOwnerRecord()?.routeId || "";
}

/**
 * Registra a dona da carteira. Conta que o aparelho não tem não é registrada.
 * @param {string} address Endereço da carteira.
 * @param {string} routeId Rota (`vx_…`) da conta dona.
 * @param {"auto"|"asked"} [how] Como se soube: sozinho (uma só conta) ou pela resposta da pessoa.
 * @returns {boolean} `true` se gravou.
 */
export function setWalletOwner(address, routeId, how = "asked") {
  if (!address || !deviceAccountIds().includes(routeId)) return false;
  try {
    globalThis.localStorage.setItem(WALLET_OWNER_KEY, JSON.stringify({ address, routeId, how }));
    askedNotSure.delete(address);
    return true;
  } catch {
    return false;
  }
}

/** Esquece o dono registrado da carteira. */
export function clearWalletOwner() {
  try {
    globalThis.localStorage?.removeItem(WALLET_OWNER_KEY);
  } catch {
    /* armazenamento indisponível: nada a esquecer */
  }
}

/**
 * Anota que a pessoa respondeu "não sei": a pergunta não volta nesta sessão (volta ao abrir a carteira numa sessão nova).
 * @param {string} address Endereço da carteira.
 */
export function markWalletOwnerNotSure(address) {
  if (address) askedNotSure.add(address);
}

/**
 * Descobre o dono da carteira e diz se ainda é preciso perguntar. Com uma só conta no aparelho e nenhuma conversa escondida,
 * a dona é ela (registro "auto"). Com escondidas, o aparelho já teve outra conta: quem sobrou não herda sozinha o que era de
 * outra, então pergunta. Com duas ou mais contas e sem registro, a pessoa é quem diz.
 * @param {string} address Endereço da carteira atual, ou "" se não há carteira legível (sem carteira, ou cifrada e travada).
 * @param {number} hiddenDms Quantas DMs escondidas ("?") o aparelho tem; sem número (leitura falhou), não há dono automático.
 * @returns {{routeId: string, ask: boolean}} Dona (ou "") e se a tela deve perguntar.
 */
export function resolveWalletOwner(address, hiddenDms) {
  if (!address) return { routeId: "", ask: false };
  const known = getWalletOwner(address);
  if (known) return { routeId: known, ask: false };
  const accounts = deviceAccountIds();
  if (accounts.length === 1 && hiddenDms === 0 && setWalletOwner(address, accounts[0], "auto")) return { routeId: accounts[0], ask: false };
  return { routeId: "", ask: (accounts.length > 1 || hiddenDms > 0) && !askedNotSure.has(address) };
}

/**
 * Reinicia o que só vive na sessão (para testes).
 * @returns {void}
 */
export function __resetWalletOwnerSession() {
  askedNotSure.clear();
}
