/**
 * @file Botão: família `.btn` (style.css:4635), com estados padrão, foco, desativado, pequeno, alvo de toque e claro/escuro.
 */
import { vitrine, anexarRelatorioAlvos, focarPorTeclado, ladoALado } from "../_lib.js";

export default { title: "Componentes/Botão" };

const VARIANTES = [
  ["btn", "Padrão"],
  ["btn btn-primary", "Primário"],
  ["btn btn-secondary", "Secundário"],
  ["btn btn-outline", "Contorno"],
  ["btn btn-danger", "Perigo"],
];

/**
 * Gera uma linha de botões da família.
 * @param {string} extra Atributos extras (ex.: `disabled`).
 * @param {string} [sufixo] Classe adicional (ex.: `btn-sm`).
 * @returns {string} HTML da grade.
 */
function linha(extra = "", sufixo = "") {
  return vitrine(VARIANTES.map(([cls, nome]) => [cls, `<button type="button" class="${cls} ${sufixo}" ${extra}>${nome}</button>`]));
}

/** Variantes da família no tema atual. */
export const Padrao = { render: () => linha(), play: ({ canvasElement }) => anexarRelatorioAlvos(canvasElement) };

/** Foco por teclado no primeiro botão (`outline: 2px solid var(--accent)`). */
export const Foco = { render: () => linha(), play: ({ canvasElement }) => focarPorTeclado(canvasElement) };

/** Desativado sem `opacity` (sv-tokens.css): fundo, texto e contorno de token. */
export const Desativado = { render: () => linha("disabled") };

/** Tamanho pequeno `.btn-sm`: fica bem abaixo de 44px (achado). */
export const Pequeno = { render: () => linha("", "btn-sm"), play: ({ canvasElement }) => anexarRelatorioAlvos(canvasElement) };

/** Viewport 375×667. */
export const Mobile375 = { render: () => linha(), globals: { viewport: { value: "mobile375" } }, play: ({ canvasElement }) => anexarRelatorioAlvos(canvasElement) };

/** Viewport 390×844. */
export const Mobile390 = { render: () => linha(), globals: { viewport: { value: "mobile390" } } };

/** Mesmo componente nos dois temas lado a lado. */
export const ClaroEEscuro = { render: () => ladoALado("componentes-botão--padrao") };

/** Variantes `.agora-btn` e `.dungeon-btn`, que repetem o papel com outro nome (achado: três famílias de botão). */
export const OutrasFamilias = {
  render: () => vitrine([
    [".agora-btn", `<button type="button" class="agora-btn">Agora</button>`],
    [".agora-btn disabled", `<button type="button" class="agora-btn" disabled>Agora</button>`],
    [".dungeon-btn", `<button type="button" class="dungeon-btn">Mesa</button>`],
    [".dungeon-btn-primary", `<button type="button" class="dungeon-btn dungeon-btn-primary">Mesa</button>`],
    [".dungeon-btn disabled", `<button type="button" class="dungeon-btn" disabled>Mesa</button>`],
  ]),
  play: ({ canvasElement }) => anexarRelatorioAlvos(canvasElement),
};

/** Ações do próprio perfil (`.profile-grid-actions`): "Editar perfil" principal em linha inteira, as outras quatro em 2×2. */
export const AcoesDoPerfil = {
  render: () => `<div class="profile-grid-actions" style="max-width:340px">
    <a class="profile-grid-btn profile-grid-btn-primary profile-grid-btn-main" href="#editar">Editar perfil</a>
    <a class="profile-grid-btn profile-grid-btn-outline" href="#redes">🔗 Redes</a>
    <button type="button" class="profile-grid-btn profile-grid-btn-outline">Compartilhar</button>
    <button type="button" class="profile-grid-btn profile-grid-btn-outline">Copiar link de conexão</button>
    <button type="button" class="profile-grid-btn profile-grid-btn-outline">QR deste link</button>
  </div>`,
  play: ({ canvasElement }) => anexarRelatorioAlvos(canvasElement),
  globals: { viewport: { value: "mobile375" } },
};
