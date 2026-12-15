/**
 * @file Citações guardadas na aba Salvos do próprio perfil (spec do post memento, "Decisões do construtor"): o post
 * memento guarda `memento:<id>` na mesma lista local dos posts, e esta seção mostra cada citação guardada como post
 * memento, acima dos posts salvos.
 *
 * Carrega por `import()` quando a aba Salvos abre (`app/screens-profile.js`), fora do boot e fora do precache até o
 * corte, como o perfil memento: sem rede na primeira vez, a aba mostra só os posts. A folha do perfil memento
 * (`css/sv-memento-perfil.css`) traz o título e a largura da seção.
 * @module app/memento-salvos
 */
import { FRASES } from "../data/frases-dominio-publico.js";
import { getSavedPostIds } from "../social.js";
import { renderMementoPost } from "../render/frase-do-dia.js";
import { observarMementos } from "../render/memento-fit.js";
import { garantirFolha } from "./screens-memento.js";

const PREFIXO = "memento:";

/** Desliga o encaixe da seção desenhada antes. */
let pararEncaixe = () => {};

/**
 * HTML da seção "Citações guardadas": um post memento por id `memento:<id>` conhecido, na ordem da lista.
 *
 * @param {string[]} [ids] Ids guardados (padrão: a lista local).
 * @returns {string} HTML da `section.sv-memento-salvos`, ou "" se nenhuma citação está guardada.
 */
export function renderMementosSalvos(ids = getSavedPostIds()) {
  const lista = ids
    .filter((id) => id.startsWith(PREFIXO))
    .map((id) => FRASES.find((f) => f.id === id.slice(PREFIXO.length)))
    .filter(Boolean);
  if (!lista.length) return "";
  const cartoes = lista.map((f) => renderMementoPost(f, { saved: true })).join("");
  return `<section class="sv-memento-salvos" aria-labelledby="sv-memento-salvos-titulo"><h2 id="sv-memento-salvos-titulo">Citações guardadas</h2>${cartoes}</section>`;
}

/**
 * Põe a seção no topo do conteúdo da aba, se a aba Salvos ainda é a aberta, e encaixa as citações.
 *
 * @param {HTMLElement} slot Conteúdo da aba (`#profile-tab-content`).
 * @returns {void}
 */
export function mostrarMementosSalvos(slot) {
  pararEncaixe();
  pararEncaixe = () => {};
  const aberta = slot.isConnected && slot.ownerDocument.querySelector('.profile-grid-tab[data-tab="saved"][aria-current="page"]');
  const html = aberta ? renderMementosSalvos() : "";
  if (!html) return;
  garantirFolha(slot.ownerDocument);
  slot.querySelector(".sv-memento-salvos")?.remove();
  slot.insertAdjacentHTML("afterbegin", html);
  pararEncaixe = observarMementos(slot.firstElementChild);
}
