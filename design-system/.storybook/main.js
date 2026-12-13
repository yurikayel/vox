/**
 * @file Configuração do Storybook da galeria do design system do Vox.
 * Isolada do app: nada aqui entra em `client/`, no precache nem no deploy.
 */
import { fileURLToPath } from "node:url";
import path from "node:path";

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const RAIZ_REPO = path.resolve(AQUI, "..", "..");

/** @type {import("@storybook/html-vite").StorybookConfig} */
const config = {
  stories: ["../stories/**/*.stories.js"],
  addons: ["@storybook/addon-a11y", "@storybook/addon-docs"],
  framework: { name: "@storybook/html-vite", options: {} },
  core: { disableTelemetry: true },
  /** Retratos da Frase do dia, servidos em `/images/autores/` como no app (`client/images/autores/`). */
  staticDirs: [{ from: "../../client/images/autores", to: "/images/autores" }],
  /**
   * Libera a leitura dos CSS reais em `client/css/` (fora da pasta da galeria).
   * @param {object} cfg Configuração do Vite.
   * @returns {object} Configuração ajustada.
   */
  viteFinal(cfg) {
    cfg.server = { ...cfg.server, fs: { allow: [RAIZ_REPO] } };
    return cfg;
  },
};

export default config;
