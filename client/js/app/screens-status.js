/**
 * @file Fachada sob demanda (PM-01) para a tela `#/status`.
 * Mantém a implementação da tela (`screens-status-view.js`) fora do grafo estático de boot
 * e do precache (`SHELL_ASSETS`), preservando `buildStatusDiagnosticReport` síncrono.
 */
import * as signalingTelemetry from "../signaling-telemetry.js";
import * as availabilityMetrics from "../availability-metrics.js";
import { lazyModule } from "./lazy-module.js";

/** Implementação da tela `#/status`: `import()` que lembra só o sucesso; sem rede na 1ª vez mostra "Tentar de novo". */
export const statusView = lazyModule(() => import("./screens-status-view.js"));

/**
 * Monta o relatório local de diagnóstico (sinalização PM-18 + disponibilidade offline PM-75).
 *
 * @param {object} [options={}]
 * @param {string} [options.swVersion=""] Versão do cache do Service Worker.
 * @param {object} [options.signalingStats] Resumo local de sinalização.
 * @param {object} [options.availabilityReport] Resumo local de disponibilidade offline.
 * @returns {string}
 */
export function buildStatusDiagnosticReport({
  swVersion = "",
  signalingStats = signalingTelemetry.getSignalingTelemetrySummary(),
  availabilityReport = availabilityMetrics.getAvailabilityMetricsSummary(),
} = {}) {
  const signalingPart = signalingTelemetry.formatSignalingReport(signalingStats, { swVersion });
  const availabilityPart = availabilityMetrics.formatAvailabilityReport(availabilityReport);
  return `${signalingPart}\n\n${availabilityPart}`;
}

/**
 * Abre o painel de status sob demanda.
 *
 * @returns {Promise<void>}
 */
export function showStatus() {
  return statusView.open((view) => view.showStatus());
}
