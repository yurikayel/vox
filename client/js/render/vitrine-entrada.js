/**
 * @file Vitrine de boas-vindas da Praça: cartão compacto e dispensável com a cena do deserto (só CSS) e as três
 * portas de entrada (criar conta, já tenho conta, continuar sem conta).
 *
 * Só desenha HTML e lembra, neste aparelho, que a pessoa dispensou o cartão. Quem decide se ele aparece e o que
 * cada botão faz é `app/home-vitrine.js`. O cartão nunca é modal e nunca impede a leitura (PM-54: ler antes de entrar).
 * Texto estático, sem rede e sem fonte externa; funciona offline.
 *
 * @module render/vitrine-entrada
 * @see app/home-vitrine.js
 */

import { renderVitrineCenaHtml } from "./genesis-entry.js";

/**
 * Chave em `localStorage` que guarda que a pessoa dispensou a vitrine. Fica só neste aparelho e nunca sai dele.
 * @type {string}
 */
export const VITRINE_DISPENSADA_KEY = "vox-vitrine-entrada-dispensada";

/**
 * Id do cartão no DOM.
 * @type {string}
 */
export const VITRINE_ID = "vitrine-entrada";

/**
 * Ações que o cartão oferece, no atributo `data-vitrine`.
 * @type {Readonly<{CRIAR: string, TENHO: string, CONTINUAR: string}>}
 */
export const VITRINE_ACOES = Object.freeze({ CRIAR: "criar", TENHO: "tenho", CONTINUAR: "continuar" });

/**
 * Diz se a pessoa já dispensou a vitrine neste aparelho. Armazenamento indisponível conta como "não dispensou".
 *
 * @param {Storage|null|undefined} [storage=globalThis.localStorage] Armazenamento lido.
 * @returns {boolean} `true` se a dispensa está gravada.
 */
export function isVitrineDispensada(storage = globalThis.localStorage) {
  try {
    return storage?.getItem(VITRINE_DISPENSADA_KEY) === "1";
  } catch {
    return false;
  }
}

/**
 * Grava que a pessoa dispensou a vitrine. Se o navegador recusar gravar, segue sem erro: o cartão some desta tela
 * e pode voltar no próximo carregamento.
 *
 * @param {Storage|null|undefined} [storage=globalThis.localStorage] Armazenamento escrito.
 * @returns {boolean} `true` se a dispensa ficou gravada.
 */
export function dispensarVitrine(storage = globalThis.localStorage) {
  try {
    storage?.setItem(VITRINE_DISPENSADA_KEY, "1");
    return storage?.getItem(VITRINE_DISPENSADA_KEY) === "1";
  } catch {
    return false;
  }
}

/**
 * HTML do cartão da vitrine: cena, título, uma frase sobre a Vox, as três portas, "O que isso significa?" e o atalho
 * do subVersus.
 *
 * @returns {string} Marcação pronta para a Praça.
 */
export function renderVitrineEntradaHtml() {
  const { CRIAR, TENHO, CONTINUAR } = VITRINE_ACOES;
  return `
    <section class="vitrine-entrada" id="${VITRINE_ID}" aria-labelledby="vitrine-entrada-titulo">
      ${renderVitrineCenaHtml()}
      <div class="vitrine-entrada__corpo">
      <h2 class="vitrine-entrada__titulo" id="vitrine-entrada-titulo">Boas-vindas à Vox</h2>
      <p class="vitrine-entrada__texto">A Vox é uma rede social de comunidades, sem anúncios. Ler é livre: entre só se quiser participar.</p>
      <div class="vitrine-entrada__acoes">
        <button type="button" class="agora-btn agora-btn--primary" data-vitrine="${CRIAR}">Criar conta</button>
        <button type="button" class="agora-btn agora-btn--secondary" data-vitrine="${TENHO}">Já tenho conta</button>
        <button type="button" class="agora-btn agora-btn--ghost" data-vitrine="${CONTINUAR}">Continuar sem conta</button>
      </div>
      <details class="vitrine-entrada__detalhe">
        <summary>O que isso significa?</summary>
        <p>Na Vox você não precisa de CPF nem de cadastro. Sua conta é uma chave guardada neste aparelho. Sem conta você lê tudo; para publicar, curtir ou responder, crie uma quando quiser.</p>
      </details>
      <a class="vitrine-entrada__atalho" href="#/dungeon">Conhecer o subVersus, as mesas de RPG</a>
      </div>
    </section>`;
}
