/**
 * @file Armazenamento durável no aparelho (PM-72, parte do REV-14): a chave da conta mora no navegador,
 * e o navegador pode apagar os dados de um site sem avisar (pouco espaço; no Safari, 7 dias sem uso numa aba comum).
 *
 * Para quem já tem conta neste aparelho:
 * - pede ao navegador que não apague os dados da Vox (`navigator.storage.persist`);
 * - no Safari em aba comum, mostra uma vez a faixa que ensina a pôr a Vox na Tela de Início.
 *
 * Quem só está lendo não vê nada disso: ainda não há chave a proteger. Lógica de detecção em `storage-persistence.js`.
 *
 * @module app/storage-durability-flow
 */
import * as storagePersistence from "../storage-persistence.js";
import { claimMesaTabLock } from "../shared/mesa-tab-lock.js";

/** @type {string} Id do elemento da faixa do Safari, para não montar duas vezes. */
export const SAFARI_BANNER_ID = "safariHomeBanner";

/**
 * Monta a faixa "Adicionar à Tela de Início" e liga o botão que a dispensa de vez.
 * @param {Document} doc Documento da página.
 * @param {object} [persistence] Módulo de persistência (trocável em teste).
 * @returns {boolean} Verdadeiro se a faixa foi montada agora.
 */
export function mountSafariHomeBanner(doc, persistence = storagePersistence) {
  if (!doc?.body || doc.getElementById(SAFARI_BANNER_ID)) return false;
  const holder = doc.createElement("div");
  holder.innerHTML = persistence.renderSafariHomeBannerHtml();
  const banner = holder.firstElementChild;
  doc.body.appendChild(banner);
  doc.getElementById("btnDismissSafariBanner")?.addEventListener("click", () => {
    persistence.dismissSafariHomePrompt();
    banner.remove();
  });
  return true;
}

/**
 * Protege os dados de quem tem conta neste aparelho. Não faz nada para quem só está lendo.
 * @param {object} opts Dependências.
 * @param {Document} [opts.doc] Documento da página.
 * @param {function(): boolean} opts.hasAccount Diz se a pessoa já entrou (tem chave a proteger).
 * @param {object} [opts.persistence] Módulo de persistência (trocável em teste).
 * @returns {Promise<{asked: boolean, persisted: boolean, banner: boolean}>} O que foi feito: se pediu, se o navegador concedeu e se a faixa apareceu.
 */
export async function startStorageDurability({ doc = globalThis.document, hasAccount, persistence = storagePersistence }) {
  if (!hasAccount()) return { asked: false, persisted: false, banner: false };
  const already = await persistence.checkPersistence();
  const persisted = already || (await persistence.requestPersistence()).persisted;
  const banner = Boolean(doc) && persistence.shouldShowSafariHomePrompt() && mountSafariHomeBanner(doc, persistence);
  return { asked: !already, persisted, banner: Boolean(banner) };
}

/** Anotação de último uso de um par de jogador (a mesma de `vtt-sync-codec`, sem importar o módulo no boot) mais velha que 30 dias. */
function pairsExpired(local, now = Date.now()) {
  const seen = Number(local?.getItem("vox-vtt-keys-seen"));
  return seen > 0 && now - seen > 30 * 24 * 3600 * 1000;
}

/**
 * Faxina na abertura do app: se o "Sair rápido" deixou abas de mesa por esquecer, ou se algum par de jogador passou de 30
 * dias sem uso, carrega o módulo da mesa e apaga os pares de chave órfãos. Sem nada a apagar, não carrega nada (o módulo
 * fica fora do boot).
 * @param {{local?: Storage|null, load?: () => Promise<{sweepForgottenTabKeys: Function}>}} [opts] `localStorage` e carregador do módulo (trocáveis em teste).
 * @returns {Promise<number>} Quantas abas esquecidas foram tratadas.
 */
export async function sweepForgottenMesaTabs({ local = globalThis.localStorage, load = () => import("../dungeon/vtt-sync-codec.js") } = {}) {
  try {
    if (!local?.getItem("vox-vtt-tab-forget") && !pairsExpired(local)) return 0;
    return await (await load()).sweepForgottenTabKeys({ local });
  } catch {
    return 0;
  }
}

/**
 * Na abertura do app, a aba que já tem id de jogador (`vox-vtt-tab` no `sessionStorage`, a mesma chave de
 * `vtt-sync-codec`) pega a trava dele, mesmo fora da Mesa: uma aba nova que abre o mesmo convite não toma o id desta.
 * @param {{storage?: Storage|null, locks?: object|null}} [opts] `sessionStorage` e travas (trocáveis em teste).
 * @returns {Promise<boolean>} Verdadeiro quando esta página segura a trava do id da aba.
 */
export async function holdMesaTabLock({ storage = globalThis.sessionStorage, locks = globalThis.navigator?.locks } = {}) {
  let tabId = "";
  try { tabId = storage?.getItem("vox-vtt-tab") || ""; } catch { /* sem armazenamento: a aba não tem id a segurar */ }
  return claimMesaTabLock(locks, tabId);
}
