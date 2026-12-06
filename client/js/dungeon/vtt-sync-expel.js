/**
 * @file Corte do expulso no host da Mesa (MVP-29/E1): lê `safety.expelled` do documento da campanha, que sobrevive ao F5.
 * Não troca a `roomKey`: com outra conta o expulso ainda pode reentrar pelo convite (rotação fica para depois do piloto).
 * @module dungeon/vtt-sync-expel
 */

/**
 * Diz se o Mestre expulsou esse `routeId` (`SAFETY_EXPEL`).
 * @param {object|null|undefined} campaign Documento da campanha completo.
 * @param {string} routeId Rota do par.
 * @returns {boolean} `true` quando o par está na lista de expulsos.
 */
export function isExpelledIn(campaign, routeId) {
  return (campaign?.safety?.expelled || []).includes(routeId);
}

/**
 * Recusa o `JOIN` (HELLO_SYNC) de um expulso: sai da presença, da fila e dos nomes, e recebe recusa final sem estado.
 * @param {{connectedPlayers: Set<string>, pendingFairplay: Set<string>, peerNames: Map<string, string>, transport: {send: Function}, roomKey: string, onPeerCountChange?: Function}} ctx Contexto do par do Mestre.
 * @param {string} routeId Rota do expulso.
 * @returns {void}
 */
function refuseExpelledJoin(ctx, routeId) {
  ctx.connectedPlayers.delete(routeId);
  ctx.pendingFairplay.delete(routeId);
  ctx.peerNames.delete(routeId);
  ctx.onPeerCountChange?.(ctx.connectedPlayers.size);
  ctx.transport.send(routeId, { kind: "OP_REJECTED", roomKey: ctx.roomKey, opId: "", reason: "revoked" });
}

/**
 * Porteiro das mensagens do Mestre: de expulso nada passa (pedido de blob, op ou nova entrada); o `HELLO_SYNC` dele
 * recebe a recusa final. Quem não foi expulso segue para o tratador normal.
 * @param {object} ctx Contexto do par do Mestre (`store`, `campaignId` e o que `refuseExpelledJoin` usa).
 * @param {{kind?: string, from?: string}} msg Mensagem recebida.
 * @param {(ctx: object, msg: object) => Promise<unknown>} next Tratador normal do Mestre.
 * @returns {Promise<unknown>} Resultado do tratador, ou `undefined` quando o remetente foi expulso.
 */
export async function handleUnlessExpelled(ctx, msg, next) {
  if (!msg.from || !isExpelledIn(await ctx.store.loadCampaign(ctx.campaignId), msg.from)) return next(ctx, msg);
  if (msg.kind === "HELLO_SYNC") refuseExpelledJoin(ctx, msg.from);
  return undefined;
}
