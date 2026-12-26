/**
 * @file O lado de quem guarda como a v7.181 o publicou (`identity/guardians.js` e `app/guardians-flow.js` em `da62f26f`): guarda o
 * último pedaço que chega, só confirma o que guarda e apaga na hora a divisão revogada. Serve para provar a convivência de versões.
 */
import * as guardians from "../../client/js/identity/guardians.js";
import { isPlainRecord, ownRecord, readStoredRecord, sealJsonStrict, writeStoredJson } from "../../client/js/identity/keystore.js";

function readHeld() {
  const held = readStoredRecord(guardians.HELD_STORAGE);
  return Object.fromEntries(
    Object.entries(held).filter(([id, entry]) => isPlainRecord(entry) && entry.owner === id && isPlainRecord(entry.sealed)),
  );
}

async function storeHeldShare(share, me, now = Date.now()) {
  const held = readHeld();
  if (share.author === me || (!ownRecord(held, share.author) && Object.keys(held).length >= guardians.MAX_HELD)) return false;
  const sealed = await sealJsonStrict(share).catch(() => null);
  if (!sealed) return false;
  held[share.author] = { owner: share.author, ownerName: String(share.ownerName || ""), splitId: share.splitId, x: share.x, heldAt: now, sealed };
  return writeStoredJson(guardians.HELD_STORAGE, held);
}

function dropHeldShare(owner, splitId = "") {
  const held = readHeld();
  const entry = ownRecord(held, owner);
  if (!entry || (splitId && entry.splitId !== splitId)) return null;
  delete held[owner];
  if (!writeStoredJson(guardians.HELD_STORAGE, held)) return null;
  return { splitId: entry.splitId, x: entry.x };
}

/** Recebe pedaço ou revogação já verificados e devolve o recibo (sem `others`, que a v7.181 não conhece) ou null. */
export async function receiveAsV7181(body, me) {
  if (body.type === guardians.REVOKE_TYPE) {
    dropHeldShare(body.author, body.splitId);
    return null;
  }
  if (!(await storeHeldShare(body, me))) return null;
  return { type: guardians.RECEIPT_TYPE, v: 0, to: body.author, splitId: body.splitId, x: body.x, released: false, heldAt: Date.now() };
}
