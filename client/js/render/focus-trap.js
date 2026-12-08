/**
 * @file Porta da camada de render para o preso de foco (WCAG 2.1.2). A implementação mora em `shared/focus-trap.js`,
 * para que também as camadas base e laboratório (que não importam `render/`) a usem.
 * @module render/focus-trap
 */
export { createFocusTrap, focusableIn } from "../shared/focus-trap.js";
