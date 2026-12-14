/**
 * @file Armazenamento e agregação de mensagens diretas (DMs) no cache persistente IndexedDB. Cada DM tem uma conta dona
 * (`owner`, o `vx_…` da conta ativa quando ela foi guardada): com mais de uma conta no aparelho, as telas e o backup só leem
 * as da conta ativa. O armazém inteiro só é lido por {@link getAllDmMessagesOnDevice}, para conferir id repetido.
 */

import { openDB, DM_STORE_NAME, awaitTxCommit, reportStorageFailure } from "./cache-node-db.js";
import { readDmReadMap } from "./dm-messenger.js";
import { activeDmOwner, deviceAccountIds } from "./dm-owner.js";
import { withoutUnproven } from "./dm-envelope-ledger.js";

/**
 * Dono de uma DM antiga que nenhuma conta reconhece. Fica guardada, mas nenhuma conta a lê: nem a mostra, nem a leva no backup.
 * @type {string}
 */
export const DM_OWNER_UNKNOWN = "?";

/** Avisa a shell (contador de não lidas em Mensagens) que as conversas mudaram. */
export function notifyDmChanged() {
  try {
    if (typeof window !== "undefined" && typeof CustomEvent === "function") {
      window.dispatchEvent(new CustomEvent("vox:dm-changed"));
    }
  } catch {}
}

/**
 * Monta o registro guardado de uma mensagem de DM, com os valores padrão.
 * @param {object} msg Mensagem (ver {@link saveDmMessage}).
 * @returns {object} Registro para o armazém.
 */
function buildDmRecord(msg) {
  return {
    id: msg.id,
    owner: typeof msg.owner === "string" ? msg.owner : activeDmOwner(),
    peerAddress: msg.peerAddress,
    from: msg.from || "",
    to: msg.to || "",
    text: msg.text || "",
    ts: msg.ts || Date.now(),
    status: msg.status || "delivered",
    replyTo: msg.replyTo || null,
    contextCard: msg.contextCard || null,
    reactions: msg.reactions || {},
    mediaDataUrl: msg.mediaDataUrl || "",
    // a marca da readoção sobrevive a quem regrava a DM (leitura, reação, status): sem ela "Trocar dono" não a devolveria
    ...(msg.ownerVia ? { ownerVia: msg.ownerVia } : {}),
    // remetente não provado (DM v1 antiga): a conversa mostra "não verificada"; nunca vira `true` depois
    ...(msg.unverified ? { unverified: true } : {}),
  };
}

/**
 * Guarda (ou substitui) uma mensagem de DM e avisa a shell que as conversas mudaram.
 * @param {{id: string, peerAddress: string, owner?: string, from?: string, to?: string, text?: string, ts?: number, status?: string, replyTo?: string, contextCard?: object, reactions?: object, mediaDataUrl?: string}} msg
 *   Mensagem; sem `id` ou `peerAddress`, nada é gravado. Sem `owner`, a dona é a conta ativa.
 * @returns {Promise<boolean>} Verdadeiro se gravou; falso sem `id`/`peerAddress` ou se a gravação falhar (a interface é avisada).
 */
export async function saveDmMessage(msg) {
  if (!msg?.id || !msg?.peerAddress) return false;
  try {
    const db = await openDB();
    const tx = db.transaction(DM_STORE_NAME, "readwrite");
    const store = tx.objectStore(DM_STORE_NAME);
    store.put(buildDmRecord(msg));
    await awaitTxCommit(tx);
    notifyDmChanged();
    return true;
  } catch {
    reportStorageFailure("dm");
    return false;
  }
}

/**
 * De quem é uma DM guardada antes de ela ter dono. Com uma só conta no aparelho, é dela. Com mais de uma, só se a mensagem
 * cita (`from` ou `to`) exatamente uma delas; qualquer outro caso (nenhuma, as duas, ou o endereço da carteira, que é do
 * aparelho e não de uma conta) fica {@link DM_OWNER_UNKNOWN}: oculta para todas, em vez de mostrar a conversa de uma
 * pessoa a outra. As escondidas só voltam a uma conta por {@link readoptWalletDms}, que a pessoa confirma.
 * @param {{from?: string, to?: string}} m Mensagem sem dono.
 * @param {string[]} accounts Contas do aparelho.
 * @returns {string} Rota da dona, {@link DM_OWNER_UNKNOWN}, ou "" se o aparelho ainda não tem conta.
 */
export function legacyDmOwner(m, accounts) {
  if (accounts.length === 0) return "";
  if (accounts.length === 1) return accounts[0];
  const cited = accounts.filter((id) => id === m.from || id === m.to);
  return cited.length === 1 ? cited[0] : DM_OWNER_UNKNOWN;
}

/** Marca da DM escondida que uma conta recebeu pela carteira (permite desfazer só ela). */
export const OWNER_VIA_WALLET = "carteira";

/**
 * Dá dono às DMs que ainda não têm (guardadas por versões antigas) e grava o dono no armazém.
 * @param {IDBDatabase} db Banco aberto.
 * @param {object[]} all Todas as mensagens do aparelho.
 * @returns {Promise<object[]>} As mesmas mensagens, as antigas já com dono.
 */
async function adoptOwnerless(db, all) {
  const accounts = deviceAccountIds();
  if (!accounts.length || all.every((m) => m.owner)) return all;
  const adopted = all.map((m) => (m.owner ? m : { ...m, owner: legacyDmOwner(m, accounts) }));
  await new Promise((resolve) => {
    const tx = db.transaction(DM_STORE_NAME, "readwrite");
    adopted.forEach((m, i) => { if (m !== all[i]) tx.objectStore(DM_STORE_NAME).put(m); });
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
  return adopted;
}

/**
 * Lê o armazém inteiro, de todas as contas, dando dono às antigas.
 * @param {boolean} [strict] Com `true`, a falha de leitura é lançada em vez de virar "nenhuma mensagem".
 * @returns {Promise<object[]>} Mensagens do aparelho, sem ordem.
 */
async function readDeviceRecords(strict = false) {
  try {
    const db = await openDB();
    const all = await new Promise((resolve, reject) => {
      const req = db.transaction(DM_STORE_NAME, "readonly").objectStore(DM_STORE_NAME).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => (strict ? reject(req.error) : resolve([]));
    });
    return await adoptOwnerless(db, all);
  } catch (err) {
    if (strict) throw err;
    return [];
  }
}

/**
 * Todas as DMs do aparelho, de todas as contas. Só serve para conferir id repetido (o id é a chave do armazém inteiro) e
 * para saber se uma conta tem conversa antes de apagá-la: nunca mostre nem exporte o que sai daqui.
 * @param {{strict?: boolean}} [opts] `strict`: lança se o armazém não puder ser lido (quem decide apagar algo não pode
 *   tratar "não consegui ler" como "está vazio").
 * @returns {Promise<Array<object>>} Mensagens, sem ordem.
 */
export async function getAllDmMessagesOnDevice({ strict = false } = {}) {
  return readDeviceRecords(strict);
}

/**
 * Regrava várias DMs numa transação só: ou todas entram, ou nenhuma (falha lança, não vira "ok").
 * @param {IDBDatabase} db Banco aberto.
 * @param {object[]} records Mensagens já alteradas.
 * @returns {Promise<void>} Resolve ao confirmar; rejeita se a transação falhar ou for abortada.
 */
function putAllAtomically(db, records) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DM_STORE_NAME, "readwrite");
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error("gravação das conversas falhou"));
    tx.onabort = () => reject(tx.error || new Error("gravação das conversas cancelada"));
    try {
      for (const m of records) tx.objectStore(DM_STORE_NAME).put(m);
    } catch (err) {
      try { tx.abort(); } catch { /* a transação já terminou */ }
      reject(err);
    }
  });
}

/**
 * Escondidas que citam o endereço da carteira (`from` ou `to` igual ao endereço, exato) e ainda não foram readotadas.
 * @param {object[]} all Mensagens do aparelho (leitura estrita).
 * @param {string} address Endereço da carteira atual.
 * @returns {object[]} As escondidas que a carteira cita.
 */
function hiddenCitingWallet(all, address) {
  return all.filter((m) => m.owner === DM_OWNER_UNKNOWN && (m.from === address || m.to === address));
}

/**
 * Quantas conversas escondidas citam o endereço da carteira (o número que a tela mostra antes de a pessoa confirmar), e
 * quantas escondidas existem no aparelho no total. A leitura é estrita: falha lança.
 * @param {string} address Endereço da carteira atual.
 * @returns {Promise<{citing: number, hidden: number}>} Contagens.
 */
export async function countHiddenDms(address) {
  const all = await readDeviceRecords(true);
  return { citing: address ? hiddenCitingWallet(all, address).length : 0, hidden: all.filter((m) => m.owner === DM_OWNER_UNKNOWN).length };
}

/**
 * Passa à conta dona as escondidas que citam o endereço da carteira, numa transação só, deixando em cada uma a marca
 * {@link OWNER_VIA_WALLET} para poder desfazer. Rodar de novo não muda nada. Falha lança e nada é gravado pela metade.
 * @param {string} address Endereço da carteira atual.
 * @param {string} routeId Conta dona.
 * @returns {Promise<number>} Quantas passaram à conta.
 */
export async function readoptWalletDms(address, routeId) {
  if (!address || !routeId) return 0;
  const picked = hiddenCitingWallet(await readDeviceRecords(true), address);
  if (!picked.length) return 0;
  await putAllAtomically(await openDB(), picked.map((m) => ({ ...m, owner: routeId, ownerVia: OWNER_VIA_WALLET })));
  return picked.length;
}

/**
 * Desfaz a readoção: as DMs que a conta recebeu pela carteira (e só elas, pela marca) voltam a escondidas. As que a conta
 * recebeu de fato ficam como estão.
 * @param {string} routeId Conta que as recebeu pela carteira.
 * @returns {Promise<number>} Quantas voltaram a escondidas.
 */
export async function releaseWalletDms(routeId) {
  if (!routeId) return 0;
  const marked = (await readDeviceRecords(true)).filter((m) => m.owner === routeId && m.ownerVia === OWNER_VIA_WALLET);
  if (!marked.length) return 0;
  await putAllAtomically(await openDB(), marked.map(({ ownerVia: _via, ...m }) => ({ ...m, owner: DM_OWNER_UNKNOWN })));
  return marked.length;
}

/**
 * Todas as DMs da conta ativa, numa leitura só.
 * @returns {Promise<Array<object>>} Mensagens, sem ordem.
 */
export async function getAllDmMessages() {
  const me = activeDmOwner();
  return (await readDeviceRecords()).filter((m) => (m.owner || "") === me);
}

/**
 * Todas as mensagens guardadas de uma conversa da conta ativa, inclusive as que as telas não mostram.
 * @param {string} peerAddress Conta do outro lado.
 * @returns {Promise<object[]>} Mensagens, sem ordem.
 */
async function storedThread(peerAddress) {
  return (await getAllDmMessages()).filter((m) => m.peerAddress === peerAddress);
}

/**
 * Mensagens de uma conversa da conta ativa, da mais antiga para a mais nova. Em conta que exige remetente provado
 * (`dm-envelope-ledger.js`), as "não verificadas" ficam de fora: mostrá-las no fio já as atribuiria a quem dizem ser.
 * @param {string} peerAddress Conta do outro lado.
 * @returns {Promise<object[]>} Mensagens; vazio sem conta.
 */
export async function getDmMessages(peerAddress) {
  if (!peerAddress) return [];
  return withoutUnproven(await storedThread(peerAddress)).sort((a, b) => (a.ts || 0) - (b.ts || 0));
}

/**
 * Preenche o mapa com a última mensagem de cada conversa.
 * @param {object[]} all Mensagens
 * @param {Map<string, object>} map Conversas por contato
 */
function populateLatestMessages(all, map) {
  for (const m of all) {
    const existing = map.get(m.peerAddress);
    if (!existing || (m.ts || 0) > (existing.lastTs || 0)) {
      map.set(m.peerAddress, {
        peerAddress: m.peerAddress,
        lastText: m.text,
        lastTs: m.ts || 0,
        lastStatus: m.status,
        unreadCount: 0,
      });
    }
  }
}

/**
 * Conta as mensagens não lidas de cada conversa.
 * @param {object[]} all Mensagens
 * @param {Map<string, object>} map Conversas por contato
 */
function countUnreadDmMessages(all, map) {
  const readMap = readDmReadMap();
  for (const m of all) {
    const item = map.get(m.peerAddress);
    const lastRead = Number(readMap[m.peerAddress]) || 0;
    if (item && m.status === "received" && (m.ts || 0) > lastRead) {
      item.unreadCount = (item.unreadCount || 0) + 1;
    }
  }
}

/**
 * Agrega as mensagens em conversas, com última mensagem e não lidas.
 * @param {object[]} all Mensagens
 * @returns {object[]} Conversas.
 */
function aggregateDmConversations(all) {
  const map = new Map();
  populateLatestMessages(all, map);
  countUnreadDmMessages(all, map);
  return Array.from(map.values()).sort((a, b) => b.lastTs - a.lastTs);
}

/**
 * Lista de conversas da conta ativa: a última mensagem de cada uma e quantas recebidas ainda não foram lidas. Em conta
 * que exige remetente provado, as "não verificadas" não contam (ver {@link getDmMessages}).
 * @returns {Promise<{peerAddress: string, lastText: string, lastTs: number, lastStatus: string, unreadCount: number}[]>}
 *   Conversas, mais recentes primeiro; vazio se a leitura falhar.
 */
export async function getDmConversations() {
  return aggregateDmConversations(withoutUnproven(await getAllDmMessages()));
}

/**
 * Apaga todas as mensagens de uma conversa da conta ativa neste aparelho, inclusive as que as telas não mostram.
 * @param {string} peerAddress Conta do outro lado.
 * @returns {Promise<void>} Resolve depois de apagar (ou da falha).
 */
export async function deleteDmThread(peerAddress) {
  if (!peerAddress) return;
  try {
    const db = await openDB();
    const msgs = await storedThread(peerAddress);
    await new Promise((resolve) => {
      const tx = db.transaction(DM_STORE_NAME, "readwrite");
      const store = tx.objectStore(DM_STORE_NAME);
      for (const m of msgs) {
        store.delete(m.id);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {}
}
