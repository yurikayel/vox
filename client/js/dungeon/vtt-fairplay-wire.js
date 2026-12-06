/**
 * @file Liga o condutor Fairplay (ADR-040) ao par de sincronização da mesa, só com a flag de laboratório
 * `vox.lab.fairplay` ligada. Sem a flag, nada muda: nenhuma chave de sessão é criada e nada vai para o log.
 * Toda operação do condutor passa pelo gate de faixa da mesa antes de ir ao par: aparelho com a escrita bloqueada
 * (13 a 17 sem vínculo válido) não envia `FAIRPLAY_KEY` nem as demais operações do Fairplay.
 * @module dungeon/vtt-fairplay-wire
 */
import { createFairplayDriver } from "./vtt-fairplay-driver.js";
import { isFairplayLabEnabled } from "./vtt-fairplay-selo.js";
import { assertTableWrite } from "./table-age-gate.js";

/**
 * Cria e inicia o condutor deste aparelho, guardando-o em `state.fairplayDriver`.
 * @param {object} state Estado da sessão dungeon (recebe `fairplayDriver`).
 * @param {{peer: object, peerId: string, store: object, campaignId: string, storage?: Storage, onStatus?: (status: string) => void, ageGate?: object}} opts
 *   Par de sincronização, identidade do aparelho na mesa, store da campanha, armazenamento da flag e opções do gate de faixa (`tableWriteBlock`).
 * @returns {object|null} Condutor criado, ou `null` com a flag desligada ou se `peerId` não for o `routeId` do par.
 */
export function wireFairplayDriver(state, opts) {
  state.fairplayDriver?.close();
  state.fairplayDriver = null;
  if (!isFairplayLabEnabled(opts.storage)) return null;
  if (opts.peer?.routeId && opts.peer.routeId !== opts.peerId) return null; // o peerId é sempre o routeId da chave que assina
  const driver = createFairplayDriver({
    peerId: opts.peerId,
    dispatchOp: async (op) => {
      assertTableWrite(opts.ageGate); // conferido a cada operação: o vínculo pode vencer no meio da sessão
      return opts.peer.dispatchOp(op);
    },
    loadCampaign: () => opts.store.loadCampaign(opts.campaignId),
    onStatus: opts.onStatus,
  });
  state.fairplayDriver = driver;
  driver.start().catch(() => { state.fairplayDriver = null; });
  return driver;
}
