/** Republicar PROFILE_CARD local quando opt-in (V-MESH). */

import * as localAccount from "./identity/index.js";
import * as profileCard from "./profile-card.js";
import * as profileDirectory from "./profile-directory.js";
import { markProfileCardSeen, seenStamp } from "./peers-gossip-profile.js";
import * as profileNote from "./profile-note.js";
import * as peers from "./peers.js";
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

/**
 * Sincroniza ou revoga o cartão de perfil local e propaga a atualização pela malha. Cartão segurado (conta que voltou
 * e ainda não achou o seu) não sai nem é gravado por cima do diretório; a revogação sempre sai.
 * @returns {Promise<object|null>} Cartão assinado, registro de revogação emitido ou `null` se está segurado.
 */
export async function syncMeshProfileCard() {
  if ((localAccount.getMeshDiscoverable() && isAllowed("discoverable"))) {
    if (profileDirectory.isOwnCardHeld()) return null;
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
  const revoke = await profileCard.buildRevokeProfileCard();
  applyLocalCardFromSigned(revoke);
  peers.broadcastProfileCardUpdate(revoke);
  return revoke;
}
