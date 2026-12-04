/**
 * @file Módulos que o precache pode guardar por serem o fechamento estático das telas offline (`OFFLINE_LAZY_ROOTS`) e da mesa (`OFFLINE_MESA_ROOTS`):
 * os testes PM-01 de "tela sob demanda fica fora do `SHELL_ASSETS`" abrem exceção só para eles.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { OFFLINE_LAZY_ROOTS, OFFLINE_MESA_ROOTS } from "../../scripts/shell-closure-lib.mjs";
import { staticModules } from "../../scripts/shell-graph.mjs";

const clientDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "client");

/** Caminhos `./js/...` do fechamento estático das telas offline (as próprias raízes incluídas). */
export const OFFLINE_CLOSURE = new Set([...staticModules(clientDir, [...OFFLINE_LAZY_ROOTS, ...OFFLINE_MESA_ROOTS].map((root) => root.slice(2)))].map((rel) => `./${rel}`));
