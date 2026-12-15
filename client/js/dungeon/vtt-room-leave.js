/**
 * @file Sai da sala da campanha aberta antes de abrir, criar ou excluir outra: fecha o par de sincronização e o
 * condutor Fairplay, solta a trava de anfitrião (`vox-vtt-host-<mesa>`) e limpa da sessão a chave do Mestre, a chave
 * da sala e o convite. Sem isso, o par da campanha anterior seguia ligado e as ops da nova iam para o disco da
 * anterior, e o convite da nova herdava a sala da anterior.
 *
 * Cada saída avança `state._roomEpoch`. O que estava em andamento na sala deixada (retomada do anfitrião, pedido da
 * trava, escolha do transporte) guarda um {@link roomToken} no início e confere {@link stillInRoom} depois de cada
 * `await`: se a sala mudou, desiste sem gravar nada na sessão da campanha nova. Quem só recebe o store (a rolagem pela
 * mesa, que espera o fechamento por minutos) recebe um {@link roomBoundStore}, que recusa ler ou gravar fora da sala.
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
    fairplayPending: {}, // rolagens pela mesa abertas na sala deixada: não aparecem como "rolando com a mesa…" na outra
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
 * Papel da tela fora da sala de convidado: o "player" forçado pelo convite não segue para a próxima campanha; volta o
 * papel de antes do convite (Visão Mestre, ou a Prévia Jogador escolhida).
 * @param {object} state Estado da sessão dungeon, ainda na sala.
 * @returns {object} Campos de papel a aplicar (vazio fora de sala de convidado).
 */
function roleOutsideGuestRoom(state) {
  if (state.joinMode !== "p2p_player") return {};
  return { viewerRole: state._roleBeforeJoin || "gm", _roleBeforeJoin: undefined };
}

/**
 * Fecha a sala da campanha aberta (par, condutor Fairplay e trava de anfitrião) e limpa os campos dela na sessão.
 * A sessão gravada do anfitrião (chave e sala no aparelho) fica: reabrir a campanha retoma a mesma sala.
 * @param {object} state Estado da sessão dungeon.
 * @returns {object} O mesmo estado, sem sala.
 */
export function leaveCampaignRoom(state) {
  state._roomEpoch = (state._roomEpoch || 0) + 1; // antes de fechar: o que estava em andamento já se vê fora da sala
  try { state.fairplayDriver?.close?.(); } catch { /* condutor já parado */ }
  try { state.syncPeer?.close?.(); } catch { /* conexão já caída */ }
  state._hostLockRelease?.(); // trava pega sem par ligado (sem transporte) não é solta pelo `close` do par
  Object.assign(state, { _hostLockRelease: null, _hostLockTable: "" });
  return Object.assign(state, roleOutsideGuestRoom(state), roomlessFields());
}

/**
 * Marca da sala aberta agora: a campanha e a quantidade de saídas até aqui.
 * @param {object} state Estado da sessão dungeon.
 * @param {string} [tableId] Mesa que quem chama pretende usar (padrão: a campanha aberta).
 * @returns {{epoch: number, tableId: string}} Marca a conferir com {@link stillInRoom}.
 */
export function roomToken(state, tableId = state.campaignId) {
  return { epoch: state._roomEpoch || 0, tableId };
}

/**
 * A sessão segue na sala da marca? Falso depois de qualquer saída ou com outra campanha aberta.
 * @param {object} state Estado da sessão dungeon.
 * @param {{epoch: number, tableId: string}} token Marca de {@link roomToken}.
 * @returns {boolean} `true` quando ainda é a mesma sala.
 */
export function stillInRoom(state, token) {
  return (state._roomEpoch || 0) === token.epoch && state.campaignId === token.tableId;
}

/**
 * Sai da sala aberta quando a campanha pedida é outra ou quando a sessão está nela como convidada: reabrir a mesma
 * campanha não derruba a sala de anfitrião dela, mas o Mestre que abriu o próprio convite nesta aba e volta para a
 * campanha pela lista (ou pela restauração) sai da sala de convidado, cujo store é em memória, e retoma a de anfitrião.
 * @param {object} state Estado da sessão dungeon.
 * @param {string} nextCampaignId Campanha que vai ser aberta.
 * @returns {object} O mesmo estado.
 */
export function leaveRoomUnlessSame(state, nextCampaignId) {
  return state.campaignId === nextCampaignId && state.joinMode !== "p2p_player" ? state : leaveCampaignRoom(state);
}

const ROOM_LEFT_NOTICE = "A campanha mudou antes de a rolagem pela mesa terminar. Role de novo nesta campanha.";

/**
 * Store preso à sala aberta agora: `loadCampaign` confere a sala antes e depois de ler, e `assertRoom` (conferido por
 * `dispatchCampaignOp`) recusa a op depois de a sessão sair da sala. Os outros métodos são os do store original.
 * @param {object} store Store da mesa.
 * @param {object} state Estado da sessão dungeon.
 * @returns {object} Store com `assertRoom`; fora da sala, lança erro com `code: "sala_deixada"`.
 */
export function roomBoundStore(store, state) {
  const room = roomToken(state);
  const assertRoom = () => {
    if (!stillInRoom(state, room)) throw Object.assign(new Error(ROOM_LEFT_NOTICE), { code: "sala_deixada" });
  };
  const loadCampaign = async (id) => {
    assertRoom();
    const doc = await store.loadCampaign(id);
    assertRoom();
    return doc;
  };
  return Object.assign(Object.create(store), { assertRoom, loadCampaign });
}

/**
 * Converte a recusa de {@link roomBoundStore} no resultado de uma rolagem que não aconteceu; outros erros seguem.
 * @param {Error} err Erro da rolagem.
 * @returns {{ok: false, error: string, roomLeft: true}} Rolagem desistida, sem nada gravado.
 * @throws {Error} O próprio `err` quando não é de sala deixada.
 */
export function roomLeftAsResult(err) {
  if (err?.code !== "sala_deixada") throw err;
  return { ok: false, error: err.message, roomLeft: true };
}
