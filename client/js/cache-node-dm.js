/**
 * @file Armazenamento e agregação de mensagens diretas (DMs) no cache persistente IndexedDB. Cada DM tem uma conta dona
 * (`owner`, o `vx_…` da conta ativa quando ela foi guardada): com mais de uma conta no aparelho, as telas e o backup só leem
 * as da conta ativa. O armazém inteiro só é lido por {@link getAllDmMessagesOnDevice}, para conferir id repetido.
 */

import { openDB, DM_STORE_NAME } from "./cache-node-db.js";
import { readDmReadMap } from "./dm-messenger.js";
import { activeDmOwner, deviceAccountIds, getWalletOwner } from "./dm-owner.js";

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
 * Guarda (ou substitui) uma mensagem de DM e avisa a shell que as conversas mudaram.
 * @param {{id: string, peerAddress: string, owner?: string, from?: string, to?: string, text?: string, ts?: number, status?: string, replyTo?: string, contextCard?: object, reactions?: object, mediaDataUrl?: string}} msg
 *   Mensagem; sem `id` ou `peerAddress`, nada é gravado. Sem `owner`, a dona é a conta ativa.
 * @returns {Promise<void>} Resolve depois da gravação (ou da falha).
 */
export async function saveDmMessage(msg) {
  if (!msg?.id || !msg?.peerAddress) return;
  try {
    const db = await openDB();
    await new Promise((resolve) => {
      const tx = db.transaction(DM_STORE_NAME, "readwrite");
      const store = tx.objectStore(DM_STORE_NAME);
      store.put({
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
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
    notifyDmChanged();
  } catch {}
}

/**
 * De quem é uma DM guardada antes de ela ter dono. Com uma só conta no aparelho, é dela. Com mais de uma, só se a mensagem
 * cita (`from` ou `to`) exatamente uma delas, ou o endereço de uma carteira cuja dona está registrada; qualquer outro caso
 * (nenhuma, as duas, ou a carteira sem dona, que é do aparelho e não de uma conta) fica {@link DM_OWNER_UNKNOWN}: oculta
 * para todas, em vez de mostrar a conversa de uma pessoa a outra.
 * @param {{from?: string, to?: string}} m Mensagem sem dono.
 * @param {string[]} accounts Contas do aparelho.
 * @returns {string} Rota da dona, {@link DM_OWNER_UNKNOWN}, ou "" se o aparelho ainda não tem conta.
 */
export function legacyDmOwner(m, accounts) {
  if (accounts.length === 0) return "";
  if (accounts.length === 1) return accounts[0];
  const cited = new Set(accounts.filter((id) => id === m.from || id === m.to));
  for (const address of [m.from, m.to]) {
    const walletOwner = getWalletOwner(address);
    if (walletOwner) cited.add(walletOwner);
  }
  return cited.size === 1 ? [...cited][0] : DM_OWNER_UNKNOWN;
}

/**
 * Dona de uma DM escondida ({@link DM_OWNER_UNKNOWN}) que cita o endereço de uma carteira com dona registrada. Só esse
 * caso reaproveita a mensagem: citar uma conta, ou citar carteiras de donas diferentes, não basta.
 * @param {{from?: string, to?: string}} m Mensagem escondida.
 * @returns {string} Rota da dona, ou "" se a mensagem não se reaproveita.
 */
function walletOwnerOfHidden(m) {
  const owners = new Set([getWalletOwner(m.from), getWalletOwner(m.to)].filter(Boolean));
  return owners.size === 1 ? [...owners][0] : "";
}

/**
 * Dá dono às DMs que ainda não têm (guardadas por versões antigas) e grava o dono no armazém. As escondidas que citam o
 * endereço de uma carteira com dona registrada passam a ser dela.
 * @param {IDBDatabase} db Banco aberto.
 * @param {object[]} all Todas as mensagens do aparelho.
 * @returns {Promise<object[]>} As mesmas mensagens, as antigas já com dono.
 */
async function adoptOwnerless(db, all) {
  const accounts = deviceAccountIds();
  const needsOwner = all.some((m) => !m.owner || (m.owner === DM_OWNER_UNKNOWN && walletOwnerOfHidden(m)));
  if (!accounts.length || !needsOwner) return all;
  const adopted = all.map((m) => {
    if (m.owner === DM_OWNER_UNKNOWN) {
      const owner = walletOwnerOfHidden(m);
      return owner ? { ...m, owner } : m;
    }
    return m.owner ? m : { ...m, owner: legacyDmOwner(m, accounts) };
  });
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
 * Todas as DMs da conta ativa, numa leitura só.
 * @returns {Promise<Array<object>>} Mensagens, sem ordem.
 */
export async function getAllDmMessages() {
  const me = activeDmOwner();
  return (await readDeviceRecords()).filter((m) => (m.owner || "") === me);
}

/**
 * Mensagens de uma conversa da conta ativa, da mais antiga para a mais nova.
 * @param {string} peerAddress Conta do outro lado.
 * @returns {Promise<object[]>} Mensagens; vazio sem conta.
 */
export async function getDmMessages(peerAddress) {
  if (!peerAddress) return [];
  return (await getAllDmMessages()).filter((m) => m.peerAddress === peerAddress).sort((a, b) => (a.ts || 0) - (b.ts || 0));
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
 * Lista de conversas da conta ativa: a última mensagem de cada uma e quantas recebidas ainda não foram lidas.
 * @returns {Promise<{peerAddress: string, lastText: string, lastTs: number, lastStatus: string, unreadCount: number}[]>}
 *   Conversas, mais recentes primeiro; vazio se a leitura falhar.
 */
export async function getDmConversations() {
  return aggregateDmConversations(await getAllDmMessages());
}

/**
 * Apaga todas as mensagens de uma conversa da conta ativa neste aparelho.
 * @param {string} peerAddress Conta do outro lado.
 * @returns {Promise<void>} Resolve depois de apagar (ou da falha).
 */
export async function deleteDmThread(peerAddress) {
  if (!peerAddress) return;
  try {
    const db = await openDB();
    const msgs = await getDmMessages(peerAddress);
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
