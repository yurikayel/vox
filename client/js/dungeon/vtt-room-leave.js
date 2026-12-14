/**
 * @file Sai da sala da campanha aberta antes de abrir, criar ou excluir outra: fecha o par de sincronização e o
 * condutor Fairplay, solta a trava de anfitrião (`vox-vtt-host-<mesa>`) e limpa da sessão a chave do Mestre, a chave
 * da sala e o convite. Sem isso, o par da campanha anterior seguia ligado e as ops da nova iam para o disco da
 * anterior, e o convite da nova herdava a sala da anterior.
 * @module dungeon/vtt-room-leave
 */

/**
 * Campos da sessão que pertencem à sala aberta e não seguem para outra campanha.
 * @returns {object} Valores de sessão sem sala.
 */
function roomlessFields() {
  return {
    syncPeer: null,
    fairplayDriver: null,
    vttKeypair: null,
    roomKey: "",
    inviteHref: "",
    vttConnection: null,
    connectedPeersCount: 0,
    tablePendingPeers: [],
    fairplayPendingPeers: [],
    fairplayNames: {},
    hostElsewhere: false,
    hostSessionUnsaved: false,
    joinMode: undefined,
    syncStatus: undefined,
    tableAccess: undefined,
    _hostResumeTried: "", // voltar a uma campanha deixada tenta de novo retomar a sessão do anfitrião dela
  };
}

/**
 * Fecha a sala da campanha aberta (par, condutor Fairplay e trava de anfitrião) e limpa os campos dela na sessão.
 * A sessão gravada do anfitrião (chave e sala no aparelho) fica: reabrir a campanha retoma a mesma sala.
 * @param {object} state Estado da sessão dungeon.
 * @returns {object} O mesmo estado, sem sala.
 */
export function leaveCampaignRoom(state) {
  try { state.fairplayDriver?.close?.(); } catch { /* condutor já parado */ }
  try { state.syncPeer?.close?.(); } catch { /* conexão já caída */ }
  state._hostLockRelease?.(); // trava pega sem par ligado (sem transporte) não é solta pelo `close` do par
  state._hostLockRelease = null;
  return Object.assign(state, roomlessFields());
}

/**
 * Sai da sala aberta só quando a campanha pedida é outra: reabrir a mesma campanha não derruba a sala dela.
 * @param {object} state Estado da sessão dungeon.
 * @param {string} nextCampaignId Campanha que vai ser aberta.
 * @returns {object} O mesmo estado.
 */
export function leaveRoomUnlessSame(state, nextCampaignId) {
  return state.campaignId === nextCampaignId ? state : leaveCampaignRoom(state);
}
