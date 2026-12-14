/**
 * LAN-14 — limite de taxa por chave na malha (sem servidor, sem ranking pago).
 *
 * Cada aparelho conta, por autor (chave pública), quantos posts NOVOS aceitou do gossip
 * numa janela deslizante. Acima do teto, o item é descartado e não é repassado —
 * o spam morre no primeiro salto honesto. A contagem só vale depois de verificar a
 * assinatura, para ninguém esgotar a cota de outra pessoa.
 *
 * Parâmetros (ajuste aqui e em docs/strategy/backlog-lancamento-publico-2026-11.md):
 *   GOSSIP_WINDOW_MS = 10 min · GOSSIP_MAX_PER_WINDOW = 20 posts por autor.
 *
 * Votos, propostas, adesões e registros de comunidade (tipos estruturais) têm um teto próprio e maior,
 * `GOSSIP_STRUCTURAL_MAX_PER_WINDOW`, contado à parte: quem volta da rede depois de votar e propor bastante não
 * perde a apuração, e o flood de itens estruturais continua barrado no teto deles sem gastar a cota dos posts comuns.
 */

/** Janela deslizante do limitador de gossip em milissegundos (10 min). */
export const GOSSIP_WINDOW_MS = 10 * 60 * 1000;
/** Máximo de posts novos aceitos por autor dentro da janela de gossip. */
export const GOSSIP_MAX_PER_WINDOW = 20;
/**
 * Máximo de itens estruturais aceitos por autor dentro da janela de gossip. 200 cobre o recorte inteiro de uma
 * sincronia (128 posts) mais o que chega ao vivo, para um círculo de 10 a 30 pessoas; flood segue barrado acima disso.
 */
export const GOSSIP_STRUCTURAL_MAX_PER_WINDOW = 200;
const STRUCTURAL_TYPES = new Set([
  "community",
  "community_update",
  "membership",
  "membership_leave",
  "governance-proposal",
  "governance-vote",
  "vote",
]);
const MAX_TRACKED_KEYS = 5000;

/**
 * Cria um limitador de taxa em memória com janela deslizante por chave.
 * @param {{ windowMs?: number, max?: number, now?: () => number }} [options={}] Parâmetros da janela.
 * @returns {{ allow: (key: string) => boolean, size: () => number }} Instância do limitador.
 */
export function createRateLimiter({ windowMs = GOSSIP_WINDOW_MS, max = GOSSIP_MAX_PER_WINDOW, now = () => Date.now() } = {}) {
  const hits = new Map();

  /**
   * Remove da lista os instantes que já saíram da janela.
   * @param {number[]} list Instantes registrados
   * @param {number} t Instante atual (ms)
   */
  function prune(list, t) {
    while (list.length && t - list[0] >= windowMs) list.shift();
  }

  /** true se o autor ainda pode publicar nesta janela (e registra a tentativa aceita). */
  function allow(key) {
    if (!key) return false;
    const t = now();
    const list = hits.get(key) || [];
    prune(list, t);
    if (list.length >= max) {
      hits.set(key, list);
      return false;
    }
    list.push(t);
    hits.delete(key);
    hits.set(key, list);
    if (hits.size > MAX_TRACKED_KEYS) hits.delete(hits.keys().next().value);
    return true;
  }

  return { allow, size: () => hits.size };
}

const gossipLimiter = createRateLimiter();
const structuralLimiter = createRateLimiter({ max: GOSSIP_STRUCTURAL_MAX_PER_WINDOW });

/**
 * Diz se o tipo de post forma a comunidade ou a apuração (voto, proposta, adesão, registro da comunidade).
 * @param {string} [type] Tipo do post.
 * @returns {boolean} `true` para tipos estruturais.
 */
export function isStructuralType(type) {
  return STRUCTURAL_TYPES.has(type);
}

/**
 * Verifica e contabiliza se o autor ainda pode propagar um item novo de gossip nesta janela.
 * Tipos estruturais usam o teto próprio e maior; os demais ficam no teto comum.
 * @param {string} author Identificador/chave pública do autor.
 * @param {string} [type] Tipo do item recebido.
 * @returns {boolean} `true` quando dentro do limite.
 */
export function allowGossipFromAuthor(author, type) {
  return (isStructuralType(type) ? structuralLimiter : gossipLimiter).allow(author);
}
