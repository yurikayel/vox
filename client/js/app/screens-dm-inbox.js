/**
 * @file Caixa de entrada de DM: puxa os envelopes selados do relay, abre, grava e apaga a cópia remota.
 * A cópia remota só é apagada depois que o aparelho tratou o envelope. O que não abriu continua lá; o que abriu mas
 * não pôde ser aplicado (v1 antigo com conteúdo que exige prova de remetente) fica retido, com limite e aviso.
 *
 * @module app/screens-dm-inbox
 */
import * as cryptoDm from "../crypto-dm.js";
import * as inbox from "../inbox.js";
import { holdDmEnvelope } from "../dm-envelope-ledger.js";
import { ingestDecryptedEnvelope } from "./dm-wire.js";

/** Aviso mostrado uma vez por envelope retido. */
const HELD_NOTICE = "Chegou uma mensagem de um app em versão antiga que este aparelho não pôde aplicar. Peça para a pessoa atualizar a Vox e mandar de novo.";

/** Mostra o aviso de envelope retido pelo toast do app (sem derrubar o poll se a tela não existir). */
async function defaultNotify(text) {
  try {
    (await import("../share.js")).showToast(text);
  } catch {}
}

/** Denúncias que esperavam a comunidade carregar são avaliadas de novo a cada consulta, sem atrasar as mensagens; sem nenhuma, nada é baixado. */
async function retryReports(user) {
  if (!(globalThis.localStorage?.getItem("vox-report-waiting-v1")?.length > 2)) return;
  await import("./report-dm.js").then((m) => m.retryHeldReports(user)).catch(() => {});
}

/**
 * Abre e trata um envelope; apaga a cópia do relay só se ele foi tratado.
 *
 * @param {string} user Conta dona da caixa.
 * @param {object} env Envelope selado.
 * @param {number} now Instante em ms.
 * @returns {Promise<"done"|"dropped"|"held"|"held-new">} `done`: guardado ou aplicado, e apagado; `dropped`: descartado ou repetido, e apagado; `held`: retido na caixa; `held-new`: retido agora pela primeira vez.
 */
async function handleSealed(user, env, now) {
  const opened = await cryptoDm.openVerified(env, { expectedTo: user });
  const outcome = await ingestDecryptedEnvelope(env, opened.text, opened);
  const hold = outcome === "held" ? holdDmEnvelope(env.id, { now }) : null;
  if (hold?.keep) return hold.isNew ? "held-new" : "held";
  await inbox.deleteSealed(user, env.id, await cryptoDm.openDeleteToken(env).catch(() => null));
  if (outcome === "held") return "held";
  return outcome === false || outcome === "duplicate" ? "dropped" : "done";
}

/**
 * Puxa a caixa de entrada do relay e conta os envelopes que trouxeram algo novo.
 * Envelope que não abre (erro) não é apagado e volta na próxima consulta; envelope retido não entra na conta.
 *
 * @param {string} user Conta dona da caixa.
 * @param {{notify?: (text: string) => void, now?: () => number}} [deps] Aviso à pessoa e relógio (para teste).
 * @returns {Promise<number>} Quantos envelopes foram guardados ou aplicados; o que foi descartado não conta.
 */
export async function pollInboxMessages(user, deps = {}) {
  if (!user) return 0;
  void retryReports(user);
  try {
    const sealedList = await inbox.pullMine(user);
    const tally = { done: 0, dropped: 0, held: 0, "held-new": 0 };
    for (const env of sealedList) {
      if (env?.to && env.to !== user) continue; // selada para outra conta: não é minha
      try {
        tally[await handleSealed(user, env, deps.now?.() ?? Date.now())]++;
      } catch {}
    }
    if (tally["held-new"] > 0) await (deps.notify || defaultNotify)(HELD_NOTICE);
    return tally.done;
  } catch {
    return 0;
  }
}
