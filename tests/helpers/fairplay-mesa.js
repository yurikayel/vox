/**
 * @file Documento de campanha com a rolagem pela mesa (Fairplay) em cada estágio, montado pelas ops reais: chaves dos
 * pares admitidos, e a rolagem aberta até fechar ("done"), anulada no compromisso ("aborted") ou ainda não aberta ("keys").
 */
import { createCampaign, createVttOp } from "../../client/js/dungeon/vtt-schema.js";
import { reduceCampaign } from "../../client/js/dungeon/vtt-reducer.js";
import { createFairplaySessionKey, fairplayShareHash, sealFairplayShare } from "../../client/js/dungeon/vtt-fairplay-cipher.js";
import { createFairplayRollOffer } from "../../client/js/dungeon/vtt-fairplay-roll.js";
import { fairplayQuorum } from "../../client/js/dungeon/vtt-fairplay-log.js";

const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

/** Cada par sela as partes do próprio número para os outros pares, como o condutor faz na mesa. */
async function sealedShares(p, peers, ctx) {
  const others = peers.filter((o) => o !== p);
  const shares = [];
  for (const [i, share] of ctx.offers[p].shares.entries()) {
    const to = others[i % others.length];
    const sealed = await sealFairplayShare({ share, rollId: ctx.rollId, fromPeer: p, toPeer: to, privateKey: ctx.keys[p].privateKey, recipientJwk: ctx.keys[to].publicKeyJwk });
    shares.push({ to, share: sealed, shareHash: await fairplayShareHash(share) });
  }
  return shares;
}

/** Abre a rolagem e a leva até `stage`: "aborted" para no compromisso de um par só; "done" revela todos os números. */
async function playRoll(push, peers, ctx, stage) {
  const q = fairplayQuorum(peers.length);
  for (const p of peers) ctx.offers[p] = await createFairplayRollOffer({ peerId: p, rollId: ctx.rollId, ...q });
  push("FAIRPLAY_OPEN", peers[0], { rollId: ctx.rollId, sides: 20, formula: "1d20" }, 1000);
  if (stage === "aborted") {
    push("FAIRPLAY_COMMIT", "ana", { rollId: ctx.rollId, commit: ctx.offers.ana.commit });
    push("FAIRPLAY_CLOSE", "ana", { rollId: ctx.rollId, phase: "commit" }, 60_000);
    return;
  }
  for (const p of peers) push("FAIRPLAY_COMMIT", p, { rollId: ctx.rollId, commit: ctx.offers[p].commit });
  for (const p of peers) push("FAIRPLAY_SHARES", p, { rollId: ctx.rollId, shares: await sealedShares(p, peers, ctx) });
  for (const p of peers) push("FAIRPLAY_REVEAL", p, { rollId: ctx.rollId, seedHex: hex(ctx.offers[p].secret.seedBytes) });
}

/**
 * Mesa com os pares admitidos e com chave; `stage` decide até onde a rolagem anda.
 * @param {"done"|"aborted"|"keys"} stage Estágio da rolagem.
 * @param {{id: string, rollId: string, peers?: string[], name?: string}} spec Mesa, rolagem e pares (o primeiro abre).
 * @returns {Promise<object>} `CampaignDoc` reduzido.
 */
export async function fairplayDoc(stage, { id, rollId, peers = ["ana", "bia", "gm"], name = "Mesa" }) {
  let lamport = 0;
  let doc = createCampaign({ id, name, gmRouteId: "gm" });
  const push = (type, actor, payload, ts = 0) => {
    lamport += 1;
    doc = reduceCampaign(doc, createVttOp({ type, actor, payload, lamport, ts }));
  };
  const ctx = { rollId, keys: {}, offers: {} };
  for (const p of peers) {
    ctx.keys[p] = await createFairplaySessionKey();
    push("FAIRPLAY_ADMIT", "gm", { actor: p });
    push("FAIRPLAY_KEY", p, { publicKeyJwk: ctx.keys[p].publicKeyJwk });
  }
  if (stage !== "keys") await playRoll(push, peers, ctx, stage);
  return doc;
}
