/**
 * @file Campo de formulário: `.form-group` + `.form-control` (style.css:4723) em estados padrão, foco, erro, desativado.
 */
import { vitrine, anexarRelatorioAlvos, focarPorTeclado, ladoALado } from "../_lib.js";

export default { title: "Componentes/Campo" };

/**
 * Campo rotulado.
 * @param {string} id Id do campo.
 * @param {string} rotulo Texto do rótulo.
 * @param {string} extra Atributos do input.
 * @param {string} [ajuda] Texto de ajuda ou erro.
 * @returns {string} HTML do grupo.
 */
function campo(id, rotulo, extra = "", ajuda = "") {
  return `<div class="form-group"><label for="${id}">${rotulo}</label><input id="${id}" class="form-control" type="text" ${extra}>${ajuda}</div>`;
}

/** Campo padrão com valor e vazio. */
export const Padrao = {
  render: () => vitrine([["vazio", campo("c1", "Nome", `placeholder="Seu nome"`)], ["preenchido", campo("c2", "Nome", `value="Ada Lovelace"`)], ["área de texto", `<div class="form-group"><label for="c3">Mensagem</label><textarea id="c3" class="form-control" rows="3"></textarea></div>`]]),
  play: ({ canvasElement }) => anexarRelatorioAlvos(canvasElement),
};

/** Foco por teclado: só borda e brilho (`--accent`); sem `outline`. */
export const Foco = { render: () => campo("f1", "Nome", `placeholder="Seu nome"`), play: ({ canvasElement }) => focarPorTeclado(canvasElement, "input") };

/** Erro: o sistema não tem classe de erro para `.form-control`; usa `aria-invalid` + mensagem (achado: estado sem estilo próprio). */
export const Erro = {
  render: () => campo("e1", "E-mail", `value="sem-arroba" aria-invalid="true" aria-describedby="e1-msg"`, `<p id="e1-msg" role="alert" style="color:var(--danger);margin:0.3rem 0 0;font-size:0.8rem">Informe um e-mail válido.</p>`),
};

/** Desativado: `.form-control` não tem regra de `:disabled` (achado: cai no estilo do navegador). */
export const Desativado = { render: () => campo("d1", "Nome", `value="Somente leitura" disabled`) };

/** Viewport 375×667. */
export const Mobile375 = { render: () => campo("m1", "Nome", `placeholder="Seu nome"`), globals: { viewport: { value: "mobile375" } }, play: ({ canvasElement }) => anexarRelatorioAlvos(canvasElement) };

/** Claro e escuro lado a lado. */
export const ClaroEEscuro = { render: () => ladoALado("componentes-campo--padrao") };
