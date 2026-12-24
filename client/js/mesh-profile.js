/** Republicar PROFILE_CARD local quando opt-in (V-MESH). */

import * as localAccount from "./identity/index.js";
import * as profileCard from "./profile-card.js";
import * as profileDirectory from "./profile-directory.js";
import { markProfileCardSeen, seenStamp } from "./peers-gossip-profile.js";
import * as profileNote from "./profile-note.js";
import * as peers from "./peers.js";
import * as centralMemory from "./central-memory.js";
import { ensureOwnExit, ownExitStatus } from "./central-memory-directory.js";
import * as featureFlags from "./feature-flags.js";
import { isAllowed } from "./age-gate.js";

/**
 * Aplica ao diretório local o cartão de um perfil assinado.
 * @param {object} signed Perfil assinado
 */
function applyLocalCardFromSigned(signed) {
  if (!signed?.routeId) return;
  markProfileCardSeen(signed);
  if (!signed.discoverable) {
    profileDirectory.removeProfileCard(signed.routeId);
    return;
  }
  profileDirectory.setProfileCard(signed.routeId, {
    name: signed.displayName || "",
    avatarUrl: signed.avatarUrl || "",
    bio: signed.bio || "",
    pronouns: signed.pronouns || "",
    gender: signed.gender || "",
    orientation: signed.orientation || "",
    discoverable: true,
    ...seenStamp(signed),
  });
  if (signed.note) {
    profileNote.ingestRemoteNote(signed.routeId, signed.note, signed.noteAt || signed.editedAt);
  }
}

/** Publicação disparada quando o cartão segurado foi solto. @type {Promise<object|null>} */
let releasedPublish = Promise.resolve(null);
profileDirectory.registerOwnCardReleasedSink(() => {
  releasedPublish = syncMeshProfileCard().catch(() => null);
});

/**
 * Cartão segurado: pergunta ao servidor de memória pelo cartão público da conta. A resposta solta e publica.
 * @returns {Promise<object|null>} Cartão publicado, ou `null` se ninguém respondeu e ele segue segurado.
 */
async function publishHeldCard() {
  const res = await centralMemory.joinOrStartSync().catch(() => null);
  // A sincronização em curso pode ter saído antes de a conta voltar, sem pedir tudo: pergunta mais uma vez.
  if (res?.ok && profileDirectory.isOwnCardHeld()) await centralMemory.joinOrStartSync().catch(() => null);
  return profileDirectory.isOwnCardHeld() ? null : releasedPublish;
}

/**
 * Sincroniza ou revoga o cartão de perfil local e propaga a atualização pela malha. Cartão segurado (conta que voltou
 * e ainda não achou o seu) só sai depois que um servidor responde; a retirada da busca sempre sai.
 * @returns {Promise<object|null>} Cartão assinado, registro de revogação emitido ou `null` se está segurado.
 */
export async function syncMeshProfileCard() {
  if ((localAccount.getMeshDiscoverable() && isAllowed("discoverable"))) {
    if (profileDirectory.isOwnCardHeld()) return publishHeldCard();
    const signed = await profileCard.buildSignedProfileCard();
    applyLocalCardFromSigned(signed);
    // Sem nome escolhido o cartão fica só aqui: não vai para a malha nem para o Arweave.
    if (profileDirectory.hasChosenCardName({ name: signed.displayName, routeId: signed.routeId })) {
      peers.broadcastProfileCard(signed);
      if (featureFlags.isFeatureEnabled("arweaveUpload")) {
        void profileCard.publishProfileCardOnChain(signed);
      }
    }
    return signed;
  }
  // Quem desligou a busca tem a retirada guardada, para ir também ao servidor; a trava de idade só tira o cartão da malha.
  const revoke = localAccount.getMeshDiscoverable() ? await profileCard.buildRevokeProfileCard() : await ensureOwnExit();
  applyLocalCardFromSigned(revoke);
  peers.broadcastProfileCardUpdate(revoke);
  return revoke;
}

/**
 * Entrega a retirada da busca a um servidor agora. Até três idas: a sincronização em curso pode ter saído sem ela, e o
 * servidor pode ter um cartão mais novo, que pede outra assinatura. Sem rede, o ciclo normal tenta de novo.
 * @returns {Promise<boolean>} `true` se um servidor confirmou que a pessoa saiu.
 */
export async function deliverOwnExit() {
  for (let i = 0; i < 3 && ownExitStatus() === "pending"; i += 1) {
    const res = await centralMemory.joinOrStartSync().catch(() => null);
    if (!res?.ok) break;
  }
  return ownExitStatus() === "left";
}
