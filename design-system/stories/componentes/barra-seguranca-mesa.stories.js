/**
 * @file Barra de segurança da mesa: `.dungeon-segregation-strip` (agora.css:4097; marcação de `client/js/dungeon/dungeon-chrome.js`).
 * Escura nos dois temas de propósito; link e selo usam tokens próprios medidos em `sv-tokens.css`.
 */
import { anexarRelatorioAlvos, focarPorTeclado, ladoALado } from "../_lib.js";

export default { title: "Componentes/Barra de segurança da mesa" };

const SETA = `<svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2"><path d="M19 12H5M12 19l-7-7 7-7"/></svg>`;

/**
 * Marcação da barra, igual à do app.
 * @returns {string} HTML da barra.
 */
function barra() {
  return `<div class="dungeon-segregation-strip" role="note">
    <a class="dungeon-exit-link" href="#/">${SETA}<span>Sair do Subversus · Voltar ao Vox</span></a>
    <span class="dungeon-fiction-badge">DEMONSTRAÇÃO · ROTEIRO FIXO, SEM IA E SEM REDE (ISOLADO DO FEED CÍVICO)</span>
    <span class="sr-only">Subversus VTT · Lab AI Social Dungeon</span>
  </div>`;
}

/** Padrão, com relatório de alvo (o link declara `min-height: 40px`: achado). */
export const Padrao = { render: barra, play: ({ canvasElement }) => anexarRelatorioAlvos(canvasElement) };

/** Foco por teclado no link de saída (contorno teal claro sobre fundo escuro). */
export const Foco = { render: barra, play: ({ canvasElement }) => focarPorTeclado(canvasElement, "a") };

/** Viewport 375×667: a barra quebra em duas linhas; o selo deve continuar legível. */
export const Mobile375 = { render: barra, globals: { viewport: { value: "mobile375" } } };

/** Viewport 390×844. */
export const Mobile390 = { render: barra, globals: { viewport: { value: "mobile390" } } };

/** Claro e escuro: deve ficar igual (a barra é escura nos dois temas). */
export const ClaroEEscuro = { render: () => ladoALado("componentes-barra-de-segurança-da-mesa--padrao") };
