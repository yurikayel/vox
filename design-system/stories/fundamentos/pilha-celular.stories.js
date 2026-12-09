/**
 * @file Pilha da base do celular: barra de navegação, faixa fixa (conta local ou "ler antes de entrar") e toast de status,
 * com as classes e os tokens reais (`--nav-bottom-h`, `--faixa-h`, `--toast-bottom`). O quadro usa `transform` para que
 * os elementos fixos se prendam a ele em vez da janela da galeria.
 */
import { ladoALado } from "../_lib.js";

export default { title: "Fundamentos/Pilha do celular" };

const ITENS = ["Início", "Vote", "Comunidades", "Mensagens", "Perfil"];
const BARRA = `<nav class="app-sidebar tab-bar" aria-label="Navegação principal" style="position:absolute">${ITENS
  .map((nome, i) => `<a href="#/" class="tab-item${i === 4 ? " active" : ""}"${i === 4 ? ' aria-current="page"' : ""}><span class="tab-label">${nome}</span></a>`)
  .join("")}</nav>`;
const FAIXA_CONTA = `<div class="account-exit-banner" role="region" aria-label="Sua conta ainda não tem cópia de segurança" style="position:absolute">
  <p class="banner-text"><strong>Esta conta só existe neste navegador.</strong></p>
  <div class="banner-actions"><a class="agora-btn agora-btn--primary" href="#/frase">Salvar cópia de segurança</a><button type="button" class="banner-dismiss">Agora não</button></div></div>`;
const FAIXA_LER = `<div class="read-first-banner" role="region" aria-label="Você está lendo a Vox" style="position:absolute">
  <span>Para curtir ou responder, entre.</span><button type="button" class="btn btn-primary btn-sm">Entrar na Vox</button></div>`;
const TOAST = `<div class="vox-toast visible" style="position:absolute" role="presentation">Rascunho salvo neste aparelho. <button type="button" class="vox-toast-undo">Desfazer</button></div>`;

/**
 * Quadro de celular com a pilha montada de baixo para cima.
 * @param {string} faixa HTML da faixa fixa.
 * @param {string} altura Altura da faixa em `--faixa-h` (a conta local é medida pelo app; a de leitura é fixa).
 * @returns {string} HTML do quadro.
 */
function quadro(faixa, altura) {
  return `<div class="ds-quadro" style="height:560px;position:relative;transform:translateZ(0);overflow:hidden;--faixa-h:${altura}">
    <p style="padding:1rem">Perfil: o conteúdo da tela fica aqui, sem nada por cima do cabeçalho.</p>${BARRA}${faixa}${TOAST}</div>`;
}

/** Faixa de conta local: barra embaixo, faixa acima dela e o toast acima das duas. */
export const ComFaixaDeConta = { render: () => quadro(FAIXA_CONTA, "7rem"), globals: { viewport: { value: "mobile375" } } };

/** Faixa "ler antes de entrar": a mesma ordem, com a faixa de uma linha. */
export const ComFaixaDeLeitura = { render: () => quadro(FAIXA_LER, "3.75rem"), globals: { viewport: { value: "mobile375" } } };

/** Só a barra e o toast. */
export const SoBarra = { render: () => quadro("", "0px"), globals: { viewport: { value: "mobile375" } } };

/** Claro e escuro lado a lado. */
export const ClaroEEscuro = { render: () => ladoALado("fundamentos-pilha-do-celular--com-faixa-de-conta") };
