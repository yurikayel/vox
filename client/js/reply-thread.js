/** @file Árvore de respostas (pura, sem DOM): agrupamento por parentId e achatamento com profundidade limitada. */

/** Profundidade visual máxima ao achatar respostas aninhadas. */
export const MAX_THREAD_DEPTH = 4;

/**
 * Agrupa respostas por pai. Órfãs (parentId ausente no conjunto) sobem para a raiz,
 * para nunca sumirem quando o pai foi moderado ou ainda não chegou via gossip.
 * @param {object[]} [replies=[]] Lista de respostas de um tópico.
 * @returns {{ tops: object[], byParent: Record<string, object[]> }} Raízes e mapa de filhos por `parentId`.
 */
export function groupRepliesForThread(replies = []) {
  if (!Array.isArray(replies)) return { tops: [], byParent: {} };
  const ids = new Set(replies.map((r) => r?.id).filter(Boolean));
  const byParent = Object.create(null); // sem protótipo: id de fora como `constructor` ou `__proto__` é só uma chave
  const tops = [];
  for (const r of replies) {
    if (!r) continue;
    const pid = r.parentId || "";
    if (pid && pid !== r.id && ids.has(pid)) {
      (byParent[pid] ||= []).push(r);
    } else {
      tops.push(r);
    }
  }
  return { tops, byParent };
}

/**
 * Achata respostas em ordem de leitura (DFS cronológico) com profundidade visual limitada.
 * @param {object[]} [replies=[]] Lista de respostas do tópico.
 * @param {number} [maxDepth=MAX_THREAD_DEPTH] Profundidade visual máxima.
 * @returns {{ reply: object, depth: number }[]} Sequência ordenada para renderização.
 */
export function flattenReplyThread(replies = [], maxDepth = MAX_THREAD_DEPTH) {
  if (!Array.isArray(replies)) return [];
  const { tops, byParent } = groupRepliesForThread(replies);
  /**
   * Compara respostas pelo horário, da mais antiga à mais nova.
   * @param {object} a Primeira resposta
   * @param {object} b Segunda resposta
   * @returns {number} Diferença de horário.
   */
  const byTs = (a, b) => (Number(a?.ts || a?.createdAt) || 0) - (Number(b?.ts || b?.createdAt) || 0);
  const out = [];
  const seen = new Set();
  const stack = [...tops].sort(byTs).reverse().map((reply) => ({ reply, depth: 0 }));
  while (stack.length) {
    const { reply, depth } = stack.pop();
    if (!reply?.id || seen.has(reply.id)) continue;
    seen.add(reply.id);
    out.push({ reply, depth: Math.min(depth, maxDepth) });
    const kids = [...(byParent[reply.id] || [])].sort(byTs).reverse();
    for (const child of kids) stack.push({ reply: child, depth: depth + 1 });
  }
  // Ciclos de parentId (dados malformados): sobra vai para a raiz, nunca some.
  for (const r of replies) {
    if (r?.id && !seen.has(r.id)) {
      seen.add(r.id);
      out.push({ reply: r, depth: 0 });
    }
  }
  return out;
}
