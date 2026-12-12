/**
 * @file Núcleo puro da apuração do voto (RS-03a): a regra de `docs/specs/deliberacao-v0.md` num lugar só.
 *
 * Síncrono, sem DOM, sem IndexedDB, sem rede e sem relógio: nada aqui lê `Date.now()`. A mesma entrada dá a mesma
 * saída em qualquer aparelho e em qualquer ordem do registro. Quem precisa de assinatura (WebCrypto é assíncrono)
 * confere antes e entrega um predicado síncrono `verify`; sem ele a apuração não roda.
 *
 * Esta versão ainda não tem importador: governança, enquete cívica e assembleia passam a usar o núcleo nos PRs
 * seguintes. Por isso não muda o grafo de módulos do boot.
 *
 * Ordem do pipeline (a classificação vem antes do "último vale", para que voto tardio, forjado ou de escolha
 * desconhecida nunca apague o voto válido anterior do mesmo autor):
 * forma → escolha → motivo → assinatura → elegibilidade → janela → só então um voto por autor, pela ordem (ts, id).
 *
 * @module deliberation-tally
 * @see docs/specs/deliberacao-v0.md
 */

/**
 * Voto como o núcleo o lê. Adaptadores traduzem os campos do post para esta forma.
 * @typedef {object} Ballot
 * @property {string} id Identificador único do voto (desempate).
 * @property {string} author Chave do autor: uma chave, um voto.
 * @property {string} choice Escolha (`yes`, `no`, `abstain`, `block` ou um sinônimo em português).
 * @property {number} ts Instante declarado pelo autor, em ms.
 * @property {string} [reason] Motivo, exigido nas escolhas listadas em `rules.reasonFor`.
 */

/**
 * Regras de uma apuração.
 * @typedef {object} Rules
 * @property {string[]|null} [choices] Escolhas aceitas; `null` ou ausente aceita as quatro de `VOTE_CHOICES`.
 * @property {string[]} [reasonFor] Escolhas que exigem `reason` não vazio.
 * @property {"last_wins"|"first_wins"} [mutability] Qual voto do autor vale; padrão `last_wins`.
 * @property {{openedAt: number, closesAt: number}|null} window Janela fechada nos dois extremos; `null` é "sem
 *   prazo" declarado (enquete cívica). Ausente ou inválida torna a apuração inválida.
 * @property {(author: string, ballot: object) => string} [eligibility] Devolve `""` se o autor pode votar, ou o
 *   código do motivo da exclusão.
 */

/** Vocabulário único de escolhas. */
export const VOTE_CHOICES = Object.freeze(["yes", "no", "abstain", "block"]);

/**
 * Predicado `verify` explícito para quem confia no que já foi verificado a montante (feed cívico, onde a entrada
 * pela rede já confere a assinatura). Existe para que essa confiança tenha nome e apareça na leitura do código.
 * @returns {boolean} Sempre `true`.
 */
export function VERIFIED_UPSTREAM() {
  return true;
}

const SINONIMOS = Object.freeze({
  sim: "yes", aprovar: "yes", nao: "no", "não": "no", rejeitar: "no",
  abster: "abstain", abstencao: "abstain", "abstenção": "abstain", bloquear: "block",
});

/**
 * Converte a escolha bruta na escolha canônica.
 * @param {*} raw Escolha bruta (`yes`, `Sim`, `abstenção`...).
 * @returns {string} `yes`, `no`, `abstain`, `block`, ou `""` se desconhecida.
 */
export function normalizeChoice(raw) {
  if (typeof raw !== "string") return "";
  const clean = raw.trim().toLowerCase();
  if (VOTE_CHOICES.includes(clean)) return clean;
  return Object.hasOwn(SINONIMOS, clean) ? SINONIMOS[clean] : "";
}

/**
 * Ordem total dos votos: `ts` como número, depois `id` e `choice` como texto por unidade UTF-16. Nunca usa
 * `localeCompare`: a ordem de localidade muda entre WebView Android e Node e quebraria o determinismo.
 * @param {Ballot} a Primeiro voto.
 * @param {Ballot} b Segundo voto.
 * @returns {number} Negativo se `a` vem antes, positivo se depois, 0 se são o mesmo voto.
 */
export function compareBallots(a, b) {
  if (a.ts !== b.ts) return a.ts < b.ts ? -1 : 1;
  if (a.id !== b.id) return a.id < b.id ? -1 : 1;
  if (a.choice !== b.choice) return a.choice < b.choice ? -1 : 1;
  return 0;
}

/**
 * A janela é utilizável? `openedAt` e `closesAt` finitos, `closesAt` positivo e depois de `openedAt`.
 * `null` é "sem prazo" declarado e é válido.
 * @param {{openedAt: number, closesAt: number}|null|undefined} janela Janela.
 * @returns {string|null} `null` se válida; `"closes_at_invalid"` caso contrário.
 */
export function windowError(janela) {
  if (janela === null) return null;
  if (typeof janela !== "object") return "closes_at_invalid";
  const { openedAt, closesAt } = janela;
  const finitos = Number.isFinite(openedAt) && Number.isFinite(closesAt);
  return finitos && closesAt > 0 && closesAt > openedAt ? null : "closes_at_invalid";
}

/**
 * Lê as regras, preenchendo padrões e recusando o que é erro de programação.
 * @param {Rules} rules Regras.
 * @returns {object} Regras completas.
 */
function readRules(rules) {
  const r = rules ?? {};
  const mutability = r.mutability ?? "last_wins";
  if (mutability !== "last_wins" && mutability !== "first_wins") throw new TypeError(`tally: mutability desconhecida: ${mutability}`);
  return {
    choices: r.choices ?? VOTE_CHOICES,
    reasonFor: r.reasonFor ?? [],
    mutability,
    window: r.window,
    eligibility: typeof r.eligibility === "function" ? r.eligibility : () => "",
  };
}

/**
 * Forma mínima do voto: objeto com autor, id e `ts` finito e não negativo.
 * @param {*} b Voto bruto.
 * @returns {string} `""` se bem formado, senão `"malformed"`.
 */
function formError(b) {
  if (b === null || typeof b !== "object") return "malformed";
  if (typeof b.author !== "string" || b.author === "") return "malformed";
  if (typeof b.id !== "string" || b.id === "") return "malformed";
  return Number.isFinite(b.ts) && b.ts >= 0 ? "" : "malformed";
}

/**
 * Escolha conhecida e aceita; motivo presente quando a escolha o exige.
 * @param {Ballot} b Voto.
 * @param {string} choice Escolha já normalizada.
 * @param {object} cfg Regras completas.
 * @returns {string} `""`, `"invalid_choice"` ou `"reason_required"`.
 */
function choiceError(b, choice, cfg) {
  if (!choice || !cfg.choices.includes(choice)) return "invalid_choice";
  const semMotivo = typeof b.reason !== "string" || b.reason.trim() === "";
  return cfg.reasonFor.includes(choice) && semMotivo ? "reason_required" : "";
}

/**
 * Posição do voto em relação à janela.
 * @param {number} ts Instante do voto.
 * @param {{openedAt: number, closesAt: number}|null} janela Janela já validada.
 * @returns {string} `""` se dentro, `"before_open"` ou `"late"`.
 */
function windowReason(ts, janela) {
  if (janela === null) return "";
  if (ts < janela.openedAt) return "before_open";
  return ts > janela.closesAt ? "late" : "";
}

/**
 * Passa um voto pelo pipeline até antes do "último vale".
 * @param {*} b Voto bruto.
 * @param {object} cfg Regras completas.
 * @param {(raw: object) => boolean} verify Predicado de assinatura.
 * @returns {{reason?: string, entry?: {ballot: Ballot, choice: string}}} Motivo da exclusão ou o voto aceito.
 */
function classify(b, cfg, verify) {
  const malformed = formError(b);
  if (malformed) return { reason: malformed };
  const choice = normalizeChoice(b.choice);
  const bad = choiceError(b, choice, cfg);
  if (bad) return { reason: bad };
  if (verify(b) !== true) return { reason: "unverified" };
  const ineligible = cfg.eligibility(b.author, b);
  if (ineligible) return { reason: String(ineligible) };
  const fora = windowReason(b.ts, cfg.window);
  return fora ? { reason: fora } : { entry: { ballot: b, choice } };
}

/**
 * Escolhe entre o voto guardado e o novo do mesmo autor.
 * @param {{ballot: Ballot}} atual Voto guardado.
 * @param {{ballot: Ballot}} novo Voto que chegou.
 * @param {string} mutability `last_wins` ou `first_wins`.
 * @returns {{winner: object, loser: object|null}} Vencedor e perdedor (`null` se são o mesmo voto repetido).
 */
function disputar(atual, novo, mutability) {
  const c = compareBallots({ ...novo.ballot, choice: novo.choice }, { ...atual.ballot, choice: atual.choice });
  if (c === 0) return { winner: atual, loser: null };
  const novoVence = mutability === "first_wins" ? c < 0 : c > 0;
  return novoVence ? { winner: novo, loser: atual } : { winner: atual, loser: novo };
}

/**
 * Um voto por autor, pelo critério de `mutability`.
 * @param {{ballot: Ballot, choice: string}[]} entries Votos aceitos pelo pipeline.
 * @param {string} mutability `last_wins` ou `first_wins`.
 * @returns {{winners: object[], superseded: Ballot[]}} Vencedores e votos substituídos.
 */
function dedupeByAuthor(entries, mutability) {
  const porAutor = new Map();
  const superseded = [];
  for (const entry of entries) {
    const atual = porAutor.get(entry.ballot.author);
    if (!atual) {
      porAutor.set(entry.ballot.author, entry);
      continue;
    }
    const { winner, loser } = disputar(atual, entry, mutability);
    porAutor.set(entry.ballot.author, winner);
    if (loser) superseded.push(loser.ballot);
  }
  return { winners: [...porAutor.values()], superseded };
}

/**
 * Resultado de uma apuração que não rodou.
 * @param {string} error Código do erro.
 * @returns {object} Resultado com `ok: false` e tudo vazio.
 */
function failed(error) {
  return { ok: false, error, counts: { yes: 0, no: 0, abstain: 0, block: 0 }, winners: [], excluded: [], lateVotes: [], superseded: [] };
}

/**
 * Apura um registro de votos de um escopo só (uma proposta, uma enquete, uma pauta).
 * Os votos contados, os tardios e os substituídos saem na ordem (ts, id): o resultado não depende da ordem do
 * `log`. `excluded` mantém a ordem de chegada.
 * @param {Ballot[]} log Votos do escopo, em qualquer ordem.
 * @param {Rules} rules Regras da apuração.
 * @param {{verify: (raw: object) => boolean}} deps `verify` é obrigatório e só vale se devolver `true`.
 * @returns {{ok: boolean, error: string|null, counts: {yes: number, no: number, abstain: number, block: number},
 *   winners: Ballot[], excluded: {ballot: *, reason: string}[], lateVotes: Ballot[], superseded: Ballot[]}} Resultado.
 */
export function tally(log, rules, deps) {
  if (typeof deps?.verify !== "function") throw new TypeError("tally: deps.verify é obrigatório");
  if (!Array.isArray(log)) throw new TypeError("tally: log deve ser uma lista");
  const cfg = readRules(rules);
  const error = windowError(cfg.window);
  if (error) return failed(error);
  const excluded = [];
  const aceitos = [];
  for (const b of log) {
    const { reason, entry } = classify(b, cfg, deps.verify);
    if (entry) aceitos.push(entry);
    else excluded.push({ ballot: b, reason });
  }
  const { winners, superseded } = dedupeByAuthor(aceitos, cfg.mutability);
  const counts = { yes: 0, no: 0, abstain: 0, block: 0 };
  for (const w of winners) counts[w.choice] += 1;
  const lateVotes = excluded.filter((x) => x.reason === "late").map((x) => x.ballot);
  return {
    ok: true,
    error: null,
    counts,
    winners: winners.map((w) => w.ballot).sort(compareBallots),
    excluded,
    lateVotes: lateVotes.sort(compareBallots),
    superseded: superseded.sort(compareBallots),
  };
}

/**
 * Quórum exigido: `minQuorum` finito e maior ou igual a 1; ausente, 0 ou inválido vale 1.
 * @param {*} minQuorum Valor declarado na proposta.
 * @returns {number} Quórum efetivo.
 */
function quorumOf(minQuorum) {
  const n = Number(minQuorum);
  return Number.isFinite(n) && n >= 1 ? n : 1;
}

/**
 * Estado da proposta num instante `now`. O `now` só decide aberta ou encerrada; a contagem não depende dele.
 * Fechada quando `now >= closesAt`. Quórum = sim + não + abstenção; piso de votos decisivos: sim + não >=
 * ceil(quórum / 2); sem quórum ou sem piso é `expired`. Maioria = sim > não (empate rejeita; a abstenção não entra
 * na maioria). Depois do prazo o resultado é sempre provisório: o encerramento assinado
 * (`governance-close`) está só reservado na spec.
 * @param {{ok: boolean, counts: {yes: number, no: number, abstain: number}}} result Resultado de `tally`.
 * @param {{closesAt?: number, minQuorum?: number, window?: {closesAt: number}|null}} rules Prazo e quórum.
 * @param {number} now Instante atual, injetado por quem chama (obrigatório, sem padrão).
 * @returns {{state: "open"|"merged"|"rejected"|"expired"|"invalid", provisional: boolean}} Estado.
 */
export function estadoEm(result, rules, now) {
  if (!Number.isFinite(now)) throw new TypeError("estadoEm: now é obrigatório e deve ser finito");
  const closesAt = rules?.closesAt ?? rules?.window?.closesAt;
  if (!result?.ok || !Number.isFinite(closesAt) || closesAt <= 0) return { state: "invalid", provisional: false };
  if (now < closesAt) return { state: "open", provisional: false };
  const { yes, no, abstain } = result.counts;
  const quorum = quorumOf(rules.minQuorum);
  const semQuorum = yes + no + abstain < quorum;
  const semPiso = yes + no < Math.ceil(quorum / 2);
  if (semQuorum || semPiso) return { state: "expired", provisional: true };
  return { state: yes > no ? "merged" : "rejected", provisional: true };
}
