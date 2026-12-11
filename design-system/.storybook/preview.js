/**
 * @file Preview da galeria: carrega os CSS reais do app (sem cópia), alternador de tema e viewports.
 * A ordem de import segue `client/index.html`: style → agora → sv-tokens → sv-agora → sv-estados; `sv-ficha` é da mesa (o app a injeta ao abrir o subVersus).
 */
import "../../client/css/style.css";
import "../../client/css/agora.css";
import "../../client/css/sv-tokens.css";
import "../../client/css/sv-agora.css";
import "../../client/css/sv-estados.css";
import "../../client/css/sv-ficha.css";
import "./galeria.css";
import "./amostra.css";

const TEMAS = { escuro: "dark", claro: "light" };

/**
 * Aplica o tema no `<html>`, o mesmo atributo que `client/js/color-mode.js` usa. `auto` remove o atributo.
 * @param {string} tema Valor do alternador (`escuro`, `claro` ou `auto`).
 * @returns {void}
 */
function aplicarTema(tema) {
  const raiz = document.documentElement;
  if (TEMAS[tema]) raiz.setAttribute("data-color-mode", TEMAS[tema]);
  else raiz.removeAttribute("data-color-mode");
}

/**
 * Decorator: tema global e moldura `.agora-ui` (a mesma classe do layout do app, `render/shell.js`).
 * @param {Function} story Story a decorar.
 * @param {{globals: {tema?: string}}} ctx Contexto do Storybook.
 * @returns {HTMLElement} Moldura com a story dentro.
 */
function moldura(story, ctx) {
  aplicarTema(ctx.globals.tema ?? "escuro");
  const caixa = document.createElement("div");
  caixa.className = "agora-ui ds-pagina";
  const saida = story();
  if (typeof saida === "string") caixa.innerHTML = saida;
  else caixa.append(saida);
  return caixa;
}

/** @type {import("@storybook/html-vite").Preview} */
const preview = {
  decorators: [moldura],
  initialGlobals: { tema: "escuro" },
  globalTypes: {
    tema: {
      description: "Modo de cor",
      toolbar: {
        title: "Tema",
        icon: "mirror",
        dynamicTitle: true,
        items: [
          { value: "escuro", title: "Escuro" },
          { value: "claro", title: "Claro" },
          { value: "auto", title: "Auto (sistema)" },
        ],
      },
    },
  },
  parameters: {
    layout: "fullscreen",
    controls: { disable: true },
    viewport: {
      options: {
        mobile375: { name: "375×667", styles: { width: "375px", height: "667px" } },
        mobile390: { name: "390×844", styles: { width: "390px", height: "844px" } },
      },
    },
    a11y: { test: "todo" },
  },
};

export default preview;
