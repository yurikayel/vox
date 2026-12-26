/**
 * @file Fachada sob demanda (PM-01) das telas de rede, steward e contas vinculadas.
 *
 * As telas (`screens-network-view.js` e os submódulos `network-screen-*`) carregam por
 * `import()` na primeira visita à rota e ficam fora do grafo de boot. O carregador lembra só o
 * sucesso: sem conexão a tela mostra "Tentar de novo" e a próxima visita importa de novo (`lazy-module.js`).
 * A view e o `export-html-backup.js` entram no precache (`SHELL_ASSETS`) para as telas abrirem offline.
 * `syncIdentity` segue estático: roda no boot e em telas comuns.
 *
 * @module app/screens-network
 * @see client/js/app/screens-network-view.js
 */
import * as localAccount from "../identity/index.js";
import * as cryptoDm from "../crypto-dm.js";
import * as peers from "../peers.js";
import { myPeerId } from "../peers-base.js";
import { buildDmPubProof } from "../dm-pub-proof.js";
import { pactComplete } from "../central-memory-directory.js";
import { isAllowed } from "../age-gate.js";
import { lazyModule } from "./lazy-module.js";

/**
 * Sincroniza identidade com relays e diretório.
 *
 * @returns {Promise<void>}
 */
export async function syncIdentity() {
  const routeId = await localAccount.getRouteId();
  if (!routeId) return;
  const dmPub = await cryptoDm.getPublicJwk();
  const proof = await buildDmPubProof(localAccount.signPayload, dmPub, myPeerId);
  const enrich = pactComplete() ? localAccount.getProfileEnrichment() || {} : {}; // sem a idade confirmada o anúncio não leva nome nem foto
  const displayName = pactComplete() ? localAccount.getDisplayName() || enrich.displayName || "" : "";
  const avatarUrl = isAllowed("media") && enrich.avatarUrl && enrich.avatarUrl.length <= 512 ? enrich.avatarUrl : "";
  peers.announceIdentity(routeId, { ...dmPub, displayName, avatarUrl, proof });
}

/**
 * Carregador da implementação das telas de rede: lembra só o sucesso; na falha mostra "Tentar de novo".
 * Exportado para os testes trocarem o `import()` (`useLoaderForTests`).
 */
export const networkView = lazyModule(() => import("./screens-network-view.js"));

/**
 * Monta configurações de rede e liga o botão de backup HTML offline.
 *
 * @returns {Promise<void>}
 */
export async function showNetworkSettings() {
  return networkView.open((view) => view.showNetworkSettings());
}

/**
 * Abre o assistente steward.
 *
 * @returns {Promise<void>}
 */
export async function showStewardWizard() {
  return networkView.open((view) => view.showStewardWizard());
}

/**
 * Abre a tela de contas vinculadas.
 *
 * @returns {Promise<void>}
 */
export async function showLinkedAccounts() {
  return networkView.open((view) => view.showLinkedAccounts());
}
