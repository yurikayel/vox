/**
 * @file Mesa do Mestre para os testes de sair do subVersus e voltar: convite real (chave guardada num cofre em memória),
 * hub de sincronia em memória e travas do perfil (Web Locks) em memória.
 */
import { generateTableInvite } from "../../client/js/dungeon/dungeon-scene-actions.js";
import { createDungeonSessionState } from "../../client/js/dungeon/dungeon-state.js";
import { createInMemorySyncHub } from "../../client/js/dungeon/vtt-sync.js";
import { createMemoryVttBackend, createVttStore } from "../../client/js/dungeon/vtt-store.js";
import { cofreEmMemoria } from "./host-key-vault.js";
import { waitUntil } from "./wait-until.js";

/**
 * Travas do perfil (Web Locks) em memória: um pedido por vez por nome, na ordem de chegada.
 * @returns {{request: Function}} Imitação de `navigator.locks`.
 */
export function travasDoPerfil() {
  const tails = new Map();
  return {
    request(name, _opts, fn) {
      const run = (tails.get(name) || Promise.resolve()).then(() => fn({ name }));
      tails.set(name, run.catch(() => {}));
      return run;
    },
  };
}

/**
 * Diz se a trava de anfitrião da mesa está livre: outra aba a pega na hora.
 * @param {{request: Function}} locks Travas de {@link travasDoPerfil}.
 * @param {string} tableId Mesa.
 * @returns {Promise<unknown>} Verdadeiro se a trava foi pega dentro do prazo.
 */
export async function travaLivre(locks, tableId) {
  let got = false;
  locks.request(`vox-vtt-host-${tableId}`, {}, () => { got = true; });
  return waitUntil(() => got, 1000);
}

/**
 * Mesa do Mestre com convite (chave guardada no cofre), sobre um hub em memória e travas do perfil.
 * @returns {Promise<{opts: object, gm: object, href: string, id: string}>} Opções da tela, sessão do Mestre, convite e mesa.
 */
export async function mesaDoMestre() {
  const cofre = cofreEmMemoria();
  const hub = createInMemorySyncHub();
  const opts = { store: createVttStore(createMemoryVttBackend(), { hostKeyVaultFn: () => cofre }), network: { createBroadcast: (_r, id) => hub.connect(id) }, locks: travasDoPerfil(), hostLockWaitMs: 200, minorsBand: false };
  const gm = createDungeonSessionState({ viewerRole: "gm", campaignId: "", syncPeer: null });
  const href = await generateTableInvite(gm, opts);
  return { opts, gm, href, id: gm.campaignId };
}
