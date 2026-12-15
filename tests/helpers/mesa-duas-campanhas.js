/**
 * @file Mesa com duas campanhas no mesmo disco para os testes de isolamento entre salas: a campanha A já tem convite,
 * par do Mestre ligado e trava de anfitrião; a B está só gravada. Traz também a trava entre abas mínima, a sonda da trava
 * e a conferência de que A ficou intacta no disco.
 */
import assert from "node:assert/strict";
import { createDungeonSessionState } from "../../client/js/dungeon/dungeon-state.js";
import { generateTableInvite } from "../../client/js/dungeon/dungeon-scene-actions.js";
import { createAndSelectCampaign } from "../../client/js/dungeon/dungeon-persistence.js";
import { createMemoryVttBackend, createVttStore } from "../../client/js/dungeon/vtt-store.js";
import { createInMemorySyncHub } from "../../client/js/dungeon/vtt-sync.js";
import { cofreEmMemoria } from "./host-key-vault.js";
import { waitUntil } from "./wait-until.js";

/**
 * Trava entre abas mínima: quem pede uma trava ocupada espera até ela ser solta. `antes(name)` roda antes de conceder
 * cada pedido (os testes de corrida trocam de campanha ali, com o pedido ainda pendente).
 * @param {(name: string) => unknown} [antes] Gancho antes da concessão.
 * @returns {{request: Function}} Gerenciador de travas.
 */
export function travasDoPerfil(antes = () => {}) {
  const tails = new Map();
  return {
    request(name, _opts, fn) {
      const prev = tails.get(name) || Promise.resolve();
      const run = prev.then(() => antes(name)).then(() => fn({ name }));
      tails.set(name, run.catch(() => {}));
      return run;
    },
  };
}

/**
 * Duas campanhas no mesmo disco; a primeira (A) já tem convite, par do Mestre ligado e trava de anfitrião.
 * @param {object} [extra] Opções que substituem as da mesa (`network`, `locks`).
 * @returns {Promise<{state: object, opts: object, store: object, hub: object, a: string, b: string, aAntes: object}>} Peças da mesa.
 */
export async function duasCampanhasComAHospedada(extra = {}) {
  const hub = createInMemorySyncHub();
  const cofre = cofreEmMemoria();
  const store = createVttStore(createMemoryVttBackend(), { hostKeyVaultFn: () => cofre });
  const network = { createBroadcast: (_r, id) => hub.connect(id) };
  const opts = { store, network, locks: travasDoPerfil(), hostLockWaitMs: 20, ...extra };
  const state = createDungeonSessionState({ viewerRole: "gm", campaignId: "", syncPeer: null });
  const b = (await createAndSelectCampaign(state, "Campanha B", { store })).id;
  const a = (await createAndSelectCampaign(state, "Campanha A", { store })).id;
  await generateTableInvite(state, opts);
  assert.ok(state.vttKeypair, "A tem convite");
  return { state, opts, store, hub, a, b, aAntes: await store.loadCampaign(a) };
}

/**
 * A trava de anfitrião da sala está livre? Pede a trava pelo mesmo gerenciador e vê se entra logo.
 * @param {{request: Function}} locks Gerenciador de travas da mesa.
 * @param {string} id Mesa.
 * @returns {Promise<boolean>} `true` quando outra aba conseguiria hospedar a sala.
 */
export async function travaLivre(locks, id) {
  let entrou = false;
  locks.request(`vox-vtt-host-${id}`, {}, () => { entrou = true; });
  return Boolean(await waitUntil(() => entrou, 300));
}

/**
 * A campanha A no disco segue como estava antes da troca (nenhuma op da outra sala caiu nela).
 * @param {{store: object, a: string, aAntes: object}} mesa Peças da mesa.
 * @returns {Promise<void>} Resolve depois das asserções.
 */
export async function assertAIntacta({ store, a, aAntes }) {
  const aDepois = await store.loadCampaign(a);
  assert.equal(aDepois.rolls.length, aAntes.rolls.length, "nenhuma rolagem da outra sala caiu em A");
  assert.equal(aDepois.lamport, aAntes.lamport);
  assert.equal(aDepois.name, "Campanha A");
}

/**
 * Conta as chamadas de `close` de um objeto sem mudar o que ele faz.
 * @param {{close: Function}} alvo Par ou condutor.
 * @returns {{vezes: number}} Contador vivo.
 */
export function espiarClose(alvo) {
  const contador = { vezes: 0 };
  const close = alvo.close;
  alvo.close = (...args) => { contador.vezes += 1; return close?.apply(alvo, args); };
  return contador;
}
