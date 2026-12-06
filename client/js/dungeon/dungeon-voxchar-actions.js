/** @file Ações da mesa sobre o arquivo e o link da ficha (`.voxchar`): exportar, preparar o link e copiá-lo. */
import { triggerBrowserDownload } from "./dungeon-dom-focus.js";

/**
 * Baixa o arquivo `.voxchar` da ficha ativa; o módulo é carregado só neste clique.
 * @param {object} state Estado da sessão.
 * @param {{onDownload?: Function}} opts Opções do controlador.
 * @returns {Promise<void>} Conclui após o download ou o aviso de falha.
 */
export async function runVoxcharExport(state, opts = {}) {
  const { exportVoxchar } = await import("./voxchar.js");
  const artifact = exportVoxchar(state.sheet);
  if (!artifact) { state.campaignNotice = "Esta ficha não tem pacote de sistema para exportar."; return; }
  triggerBrowserDownload(artifact, opts.onDownload);
  state.campaignNotice = `Ficha exportada: ${artifact.filename}.`;
}

/**
 * Prepara o link só de leitura da ficha ativa: gera e deixa a confirmação pendente (nada é copiado ainda).
 * @param {object} state Estado da sessão.
 * @returns {Promise<void>} Conclui com `state.voxcharLink` preenchido (link pronto ou motivo da recusa).
 */
export async function runVoxcharLinkPrepare(state) {
  const { buildVoxcharLink } = await import("./voxchar-link.js");
  const out = await buildVoxcharLink(state.sheet);
  state.voxcharLink = out.ok ? { href: out.href, size: out.size } : { reason: out.reason };
}

/**
 * Copia o link confirmado para a área de transferência e encerra a confirmação.
 * @param {object} state Estado da sessão.
 * @returns {Promise<void>} Conclui após copiar ou avisar da falha.
 */
export async function runVoxcharLinkCopy(state) {
  const href = state.voxcharLink?.href;
  state.voxcharLink = null;
  if (!href) return;
  const url = `${location.origin}${location.pathname}${href}`;
  try { await navigator.clipboard.writeText(url); state.campaignNotice = "Link da ficha copiado."; } catch { state.campaignNotice = "Não foi possível copiar; use o arquivo .voxchar."; state.noticeError = true; }
}
