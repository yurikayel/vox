/**
 * @file Invariantes da apuração do voto (RS-02): propriedades com semente e a tabela de casos da spec.
 *
 * Regras em `docs/specs/deliberacao-v0.md`. Cada propriedade roda com `QTD_SEMENTES` sementes (mulberry32, sem
 * dependência nova). Falha imprime a semente e o comando para repetir só ela: `VOX_SEMENTE=<n> node --test tests/governanca-invariantes.test.js`.
 *
 * Os casos que o código de hoje viola levam `todo` do `node:test` com o motivo e "RS-13". O CI não fica vermelho e o
 * defeito continua visível na saída. A correção (RS-13) tira o `todo`; não se afrouxa a asserção.
 * Contrato novo que a spec propõe e a base ainda ignora: `computeTally({ ..., verify })`, com `verify(item) → boolean`,
 * e no resultado `provisional` e `lateVotes`. Decisão do mantenedor de 2026-12-11: a abstenção conta no quórum e fica
 * fora da maioria; a janela do voto é `[createdAt, closesAt]`, fechada nos dois extremos.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { computeTally } from "../client/js/governance.js";
import { tally, estadoEm } from "../client/js/deliberation-tally.js";

const SEMENTE_BASE = 0x52533032;
const QTD_SEMENTES = 1000;
const SPEC = fileURLToPath(new URL("../docs/specs/deliberacao-v0.md", import.meta.url));

/**
 * Gerador pseudoaleatório de 32 bits (mulberry32): mesma semente, mesma sequência.
 * @param {number} semente Semente inteira.
 * @returns {() => number} Função que devolve números em [0, 1).
 */
function mulberry32(semente) {
  let s = semente >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const inteiro = (rng, min, max) => min + Math.floor(rng() * (max - min + 1));
const sortear = (rng, lista) => lista[inteiro(rng, 0, lista.length - 1)];

/**
 * Embaralha sem alterar a lista original (Fisher-Yates com o gerador dado).
 * @param {() => number} rng Gerador.
 * @param {any[]} lista Lista de entrada.
 * @returns {any[]} Cópia embaralhada.
 */
function embaralhar(rng, lista) {
  const out = [...lista];
  for (let i = out.length - 1; i > 0; i--) {
    const j = inteiro(rng, 0, i);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * Sementes de uma propriedade: as 1000 padrão, ou só a de `VOX_SEMENTE` para repetir uma falha.
 * @returns {number[]} Sementes.
 */
function sementes() {
  if (process.env.VOX_SEMENTE) return [Number(process.env.VOX_SEMENTE)];
  return Array.from({ length: QTD_SEMENTES }, (_, i) => SEMENTE_BASE + i);
}

/**
 * Roda a verificação para cada semente; na primeira falha lança `AssertionError` que diz a semente.
 * @param {(rng: () => number, semente: number) => void} verificar Verificação de uma semente.
 */
function paraCadaSemente(verificar) {
  for (const semente of sementes()) {
    try {
      verificar(mulberry32(semente), semente);
    } catch (erro) {
      const detalhe = String(erro?.message ?? erro).split("\n")[0];
      throw new assert.AssertionError({
        message: `semente=${semente} (repetir: VOX_SEMENTE=${semente} node --test tests/governanca-invariantes.test.js) :: ${detalhe}`,
        actual: erro?.actual,
        expected: erro?.expected,
        operator: erro?.operator ?? "paraCadaSemente",
      });
    }
  }
}

/* ---------- modelo do cenário ---------- */

const CRIADA = 1000;
const PRAZO = 2000;
const AGORA_ENCERRADA = 3000;

/**
 * Assinatura de teste: amarra a chave a todos os campos que a apuração lê. Trocar `choice` depois invalida.
 * @param {object} item Voto ou adesão.
 * @returns {string} Assinatura válida para esse conteúdo.
 */
const assinar = (item) => `sig:${item.id}|${item.author}|${item.choice ?? ""}|${item.ts}|${item.proposalId ?? ""}`;
const confere = (item) => item?.sig === assinar(item);

/**
 * Monta um voto assinado.
 * @param {object} campos Campos do voto; `sig` ausente gera assinatura válida.
 * @returns {object} Voto.
 */
function voto({ id, author, choice = "yes", ts, proposalId = "P", sig }) {
  const v = { id, type: "governance-vote", proposalId, author, owner: author, choice, ts };
  v.sig = sig ?? assinar(v);
  return v;
}

/**
 * Monta uma adesão assinada.
 * @param {object} campos Campos da adesão; `sig` ausente gera assinatura válida.
 * @returns {object} Adesão.
 */
function adesao({ author, ts, id = `m_${author}_${ts}`, sig }) {
  const m = { id, type: "membership", communityId: "c1", author, ts };
  m.sig = sig ?? assinar(m);
  return m;
}

/**
 * Proposta do cenário fixo, com campos substituíveis.
 * @param {object} [extra] Campos que trocam os padrões.
 * @returns {object} Proposta.
 */
const proposta = (extra = {}) => ({ id: "P", communityId: "c1", createdAt: CRIADA, closesAt: PRAZO, minQuorum: 1, state: "open", ...extra });

const MEMBROS = [adesao({ author: "A", ts: 500 }), adesao({ author: "B", ts: 800 }), adesao({ author: "C", ts: 1000 }), adesao({ author: "D", ts: 1500 })];
/** Círculo maior para os casos de `minQuorum` alto: A, B, C do cenário fixo mais G e H, todos admitidos antes de `createdAt`. */
const MEMBROS_5 = [...MEMBROS.slice(0, 3), adesao({ author: "G", ts: 600 }), adesao({ author: "H", ts: 700 })];

/**
 * Chama a apuração de produção com o predicado de assinatura que a spec propõe.
 * @param {object} caso Proposta, votos, adesões e `now`.
 * @returns {object} Resultado de `computeTally`.
 */
function apurarHoje({ proposal = proposta(), votes = [], memberships = MEMBROS, now = AGORA_ENCERRADA }) {
  return computeTally({ proposal, votes, memberships, now, verify: confere });
}

/**
 * Reduz um resultado ao que a spec promete: contagem e estado.
 * @param {object} t Resultado de `computeTally`.
 * @returns {{yes: number, no: number, abstain: number, state: string}} Resumo.
 */
const resumo = (t) => ({ yes: t.yes, no: t.no, abstain: t.abstain, state: t.state });
/** Só a contagem (não depende de `now`). */
const contagem = (t) => ({ yes: t.yes, no: t.no, abstain: t.abstain });

const ESCOLHAS = { yes: "yes", no: "no", abstain: "abstain" };
const prazoValido = (p) => Number.isFinite(Number(p.closesAt)) && Number(p.closesAt) > Number(p.createdAt) && Number(p.closesAt) > 0;

/**
 * Primeira entrada válida de cada autor (menor `ts` entre as adesões com assinatura que confere).
 * @param {object[]} memberships Adesões.
 * @returns {Map<string, number>} `ts` de entrada por autor.
 */
function entradaPorAutor(memberships) {
  const entrada = new Map();
  for (const m of memberships.filter(confere)) entrada.set(m.author, Math.min(entrada.get(m.author) ?? Infinity, Number(m.ts)));
  return entrada;
}

/**
 * O voto conta para a proposta? Mesma proposta, assinatura, escolha conhecida, `ts` finito dentro da janela e autor
 * admitido até o marco de corte (spec, seções 4.2 a 4.6).
 * @param {object} v Voto.
 * @param {object} proposal Proposta.
 * @param {Map<string, number>} entrada Entrada por autor.
 * @returns {boolean} `true` se entra na disputa do "último vale".
 */
function votoValido(v, proposal, entrada) {
  if (v.proposalId !== proposal.id || !confere(v) || !ESCOLHAS[v.choice]) return false;
  if (!Number.isFinite(v.ts) || v.ts < proposal.createdAt || v.ts > proposal.closesAt) return false;
  return entrada.get(v.author) <= proposal.createdAt;
}

/**
 * Implementação de referência, escrita direto da spec (seção 4), sem reaproveitar `governance.js`.
 * @param {{proposal: object, votes: object[], memberships: object[], now: number}} caso Entrada.
 * @returns {{yes: number, no: number, abstain: number, state: string}} Resultado esperado.
 */
function referencia({ proposal, votes, memberships, now }) {
  const c = { yes: 0, no: 0, abstain: 0 };
  if (!prazoValido(proposal)) return { ...c, state: "invalid" };
  const entrada = entradaPorAutor(memberships);
  const ultimo = new Map();
  for (const v of votes.filter((x) => votoValido(x, proposal, entrada))) {
    const atual = ultimo.get(v.author);
    if (!atual || v.ts > atual.ts || (v.ts === atual.ts && v.id > atual.id)) ultimo.set(v.author, v);
  }
  for (const v of ultimo.values()) c[v.choice] += 1;
  if (now < proposal.closesAt) return { ...c, state: "open" };
  const minQuorum = Number(proposal.minQuorum) || 1;
  const semQuorum = c.yes + c.no + c.abstain < minQuorum;
  const semPiso = c.yes + c.no < Math.ceil(minQuorum / 2);
  if (semQuorum || semPiso) return { ...c, state: "expired" };
  return { ...c, state: c.yes > c.no ? "merged" : "rejected" };
}

/* ---------- gerador de registros ---------- */

const AUTORES = ["A", "B", "C", "D", "E", "F"];

/**
 * Um voto do registro aleatório, com os defeitos que `opcoes` liga.
 * @param {() => number} rng Gerador.
 * @param {number} i Posição do voto.
 * @param {object[]} anteriores Votos já gerados.
 * @param {object} opcoes Defeitos ligados (ver `gerarCaso`).
 * @returns {object} Voto assinado (ou forjado).
 */
function gerarVoto(rng, i, anteriores, opcoes) {
  const usados = new Set(anteriores.map((v) => v.ts));
  let ts = inteiro(rng, 1001, 1999);
  while (usados.has(ts) && !opcoes.empate) ts = inteiro(rng, 1001, 1999);
  let author = sortear(rng, AUTORES);
  if (opcoes.empate && i > 0 && rng() < 0.6) ({ author, ts } = anteriores[0]);
  if (opcoes.tardio && rng() < 0.4) ts = rng() < 0.75 ? inteiro(rng, 2001, 2600) : inteiro(rng, 1, 999);
  const dados = { id: `v${i}`, author, choice: sortear(rng, ["yes", "no", "abstain"]), ts, proposalId: opcoes.outraProposta && rng() < 0.4 ? "P2" : "P" };
  const assinado = voto(dados);
  if (opcoes.forjado && rng() < 0.4) assinado.sig = rng() < 0.5 ? "forjada" : assinar({ ...dados, choice: "no" });
  return assinado;
}

/**
 * Registro aleatório de até 6 votos. Sem defeitos injetados por padrão: todos os votos são válidos, com `ts`
 * distintos, dentro do prazo. Cada opção liga um defeito.
 * @param {() => number} rng Gerador.
 * @param {object} [opcoes] `empate`, `tardio`, `forjado`, `outraProposta`, `adesoesRepetidas`.
 * @returns {{proposal: object, votes: object[], memberships: object[], now: number}} Caso.
 */
function gerarCaso(rng, opcoes = {}) {
  const adesoes = AUTORES.filter((a) => a !== "E").map((author) => adesao({ author, ts: sortear(rng, [300, 800, 1000, 1000, 1500, 1900]) }));
  if (opcoes.adesoesRepetidas) adesoes.push(adesao({ author: "B", ts: 800 }), adesao({ author: "B", ts: 1700 }));
  const votes = [];
  for (let i = 0, n = inteiro(rng, 1, 6); i < n; i++) votes.push(gerarVoto(rng, i, votes, opcoes));
  return { proposal: proposta({ minQuorum: inteiro(rng, 1, 5) }), votes, memberships: adesoes, now: sortear(rng, [1500, AGORA_ENCERRADA, 9000]) };
}

/**
 * Adaptador de teste do núcleo: traduz o cenário da spec para `tally` + `estadoEm` e devolve o formato de
 * `computeTally`. O filtro por proposta e a regra de adesão (menor `ts` entre as assinadas, corte `<=` `createdAt`)
 * ficam aqui porque são do adaptador, não do núcleo; o adaptador de produção virá no RS-03b.
 * @param {{proposal: object, votes: object[], memberships: object[], now: number}} caso Entrada.
 * @returns {object} `yes`, `no`, `abstain`, `state`, `provisional`, `lateVotes`, `votesDetail`.
 */
function apurarNucleo({ proposal = proposta(), votes = [], memberships = MEMBROS, now = AGORA_ENCERRADA }) {
  const entrada = entradaPorAutor(memberships);
  const eligibility = (autor) => {
    if (!entrada.has(autor)) return "não é membro da comunidade";
    return entrada.get(autor) <= proposal.createdAt ? "" : "adesão posterior ao marco de corte (anti-brigading)";
  };
  const regras = { window: { openedAt: proposal.createdAt, closesAt: proposal.closesAt }, eligibility };
  const r = tally(votes.filter((v) => v.proposalId === proposal.id), regras, { verify: confere });
  const { state, provisional } = estadoEm(r, { closesAt: proposal.closesAt, minQuorum: proposal.minQuorum }, now);
  const motivos = { before_open: "antes da abertura (ts anterior a createdAt)", late: "fora do prazo", unverified: "assinatura inválida", invalid_choice: "escolha desconhecida" };
  const votesDetail = [
    ...r.winners.map((v) => ({ author: v.author, eligible: true, reason: "" })),
    ...r.excluded.map((x) => ({ author: x.ballot?.author, eligible: false, reason: motivos[x.reason] ?? x.reason })),
  ];
  return { ...r.counts, state, provisional, lateVotes: r.lateVotes, votesDetail };
}

/* ---------- tabela de casos da spec (seção 8) ---------- */

const V = voto;
const E = (autor, choice, ts, id, extra = {}) => V({ id, author: autor, choice, ts, ...extra });

/**
 * Casos da tabela da spec. `hoje: "viola"` leva `todo`. `esperado` é o resumo `{yes, no, abstain, state}`;
 * `variantes` roda o mesmo caso com o registro embaralhado.
 */
const CASOS = [
  { id: "C01", votes: [E("A", "yes", 1500, "v1")], esperado: { yes: 1, no: 0, abstain: 0, state: "merged" } },
  { id: "C02", votes: [E("A", "yes", 1200, "v1"), E("A", "no", 1300, "v2")], esperado: { yes: 0, no: 1, abstain: 0, state: "rejected" } },
  { id: "C03", votes: [E("A", "no", 1300, "v2"), E("A", "yes", 1200, "v1")], esperado: { yes: 0, no: 1, abstain: 0, state: "rejected" } },
  { id: "C04", votes: [E("A", "yes", 1200, "v1"), E("A", "no", 1200, "v2")], esperado: { yes: 0, no: 1, abstain: 0, state: "rejected" }, viola: "empate de ts do mesmo autor depende da ordem do array" },
  { id: "C05", votes: [E("A", "yes", 1200, "v1"), E("A", "yes", 1200, "v1")], esperado: { yes: 1, no: 0, abstain: 0, state: "merged" } },
  { id: "C06", votes: [E("A", "yes", 2001, "v1")], esperado: { yes: 0, no: 0, abstain: 0, state: "expired" }, foraDoPrazo: ["A"], viola: "voto posterior a closesAt conta e não aparece em lateVotes" },
  { id: "C07", votes: [E("A", "yes", 1500, "v1"), E("A", "no", 2500, "v2")], esperado: { yes: 1, no: 0, abstain: 0, state: "merged" }, viola: "voto tardio vira o último voto do autor" },
  { id: "C08", votes: [E("A", "yes", 2000, "v1")], esperado: { yes: 1, no: 0, abstain: 0, state: "merged" } },
  { id: "C09", votes: [E("A", "yes", 1500, "v1", { sig: "forjada" })], esperado: { yes: 0, no: 0, abstain: 0, state: "expired" }, viola: "assinatura não é conferida" },
  { id: "C10", votes: [{ ...E("A", "yes", 1500, "v1"), choice: "no" }], esperado: { yes: 0, no: 0, abstain: 0, state: "expired" }, viola: "voto adulterado depois de assinado conta" },
  { id: "C11", votes: [E("A", "yes", 1200, "v1"), E("A", "no", 1300, "v2", { sig: "forjada" })], esperado: { yes: 1, no: 0, abstain: 0, state: "merged" }, viola: "voto forjado apaga o voto válido anterior" },
  { id: "C12", votes: [E("E", "yes", 1500, "v1")], esperado: { yes: 0, no: 0, abstain: 0, state: "expired" }, inelegivel: ["E", "não é membro"] },
  { id: "C13", votes: [E("D", "yes", 1600, "v1")], esperado: { yes: 0, no: 0, abstain: 0, state: "expired" }, inelegivel: ["D", "marco de corte"] },
  { id: "C14", votes: [E("C", "yes", 1500, "v1")], esperado: { yes: 1, no: 0, abstain: 0, state: "merged" } },
  { id: "C15", votes: [E("F", "yes", 1500, "v1")], memberships: [...MEMBROS, adesao({ author: "F", ts: 900, sig: "forjada" })], esperado: { yes: 0, no: 0, abstain: 0, state: "expired" }, viola: "adesão com assinatura inválida vale" },
  { id: "C16", votes: [E("B", "yes", 1500, "v1")], memberships: [adesao({ author: "A", ts: 500 }), adesao({ author: "B", ts: 800 }), adesao({ author: "B", ts: 1700 })], ordensDeAdesao: true, esperado: { yes: 1, no: 0, abstain: 0, state: "merged" }, viola: "a última adesão do array vale, não a de menor ts" },
  { id: "C17", votes: [E("A", "yes", 1500, "v1", { proposalId: "P2" })], esperado: { yes: 0, no: 0, abstain: 0, state: "expired" }, viola: "voto de outra proposta conta" },
  { id: "C18", proposal: { closesAt: 0 }, votes: [E("A", "yes", 1500, "v1")], esperado: { yes: 0, no: 0, abstain: 0, state: "invalid" }, viola: "closesAt = 0 deixa a proposta aberta para sempre" },
  ...[undefined, Number.NaN, -5, "abc"].map((closesAt, i) => ({ id: `C19.${i + 1}`, grupo: "C19", proposal: { closesAt }, votes: [E("A", "yes", 1500, "v1")], esperado: { yes: 0, no: 0, abstain: 0, state: "invalid" }, viola: "closesAt sem valor utilizável não invalida a proposta" })),
  { id: "C20", proposal: { closesAt: 1000 }, votes: [E("A", "yes", 500, "v1")], esperado: { yes: 0, no: 0, abstain: 0, state: "invalid" }, viola: "closesAt igual a createdAt não invalida a proposta" },
  { id: "C21", proposal: { minQuorum: 2 }, votes: [E("A", "yes", 1500, "v1")], esperado: { yes: 1, no: 0, abstain: 0, state: "expired" } },
  { id: "C22", proposal: { minQuorum: 2 }, votes: [E("A", "yes", 1500, "v1"), E("B", "yes", 2500, "v2")], esperado: { yes: 1, no: 0, abstain: 0, state: "expired" }, viola: "voto tardio completa o quórum" },
  { id: "C23", proposal: { minQuorum: 2 }, votes: [E("A", "yes", 1500, "v1"), E("B", "abstain", 1500, "v2")], esperado: { yes: 1, no: 0, abstain: 1, state: "merged" }, viola: "a abstenção não completa o quórum" },
  { id: "C24", votes: [E("A", "yes", 1500, "v1"), E("B", "no", 1500, "v2")], esperado: { yes: 1, no: 1, abstain: 0, state: "rejected" } },
  { id: "C26", now: 1500, votes: [E("A", "yes", 1200, "v1")], esperado: { yes: 1, no: 0, abstain: 0, state: "open" } },
  { id: "C28", proposal: { state: "merged" }, votes: [], esperado: { yes: 0, no: 0, abstain: 0, state: "expired" }, viola: "resolveProposalState devolve proposal.state sem apurar: proposta gravada como merged aparece aprovada com 0 votos" },
  { id: "C29", votes: [E("A", "yes", 999, "v1")], esperado: { yes: 0, no: 0, abstain: 0, state: "expired" }, antesDaAbertura: ["A"], viola: "voto com ts anterior a createdAt conta" },
  { id: "C30", proposal: { minQuorum: 2 }, votes: [E("A", "abstain", 1500, "v1"), E("B", "abstain", 1500, "v2")], esperado: { yes: 0, no: 0, abstain: 2, state: "expired" } },
  { id: "C32", proposal: { minQuorum: 5 }, memberships: MEMBROS_5, votes: [E("A", "abstain", 1500, "v1"), E("B", "abstain", 1500, "v2"), E("C", "abstain", 1500, "v3"), E("G", "abstain", 1500, "v4"), E("H", "yes", 1500, "v5")], esperado: { yes: 1, no: 0, abstain: 4, state: "expired" } },
  { id: "C33", proposal: { minQuorum: 5 }, memberships: MEMBROS_5, votes: [E("A", "abstain", 1500, "v1"), E("B", "abstain", 1500, "v2"), E("C", "yes", 1500, "v3"), E("G", "yes", 1500, "v4"), E("H", "yes", 1500, "v5")], esperado: { yes: 3, no: 0, abstain: 2, state: "merged" }, viola: "a abstenção não completa o quórum" },
  { id: "C34", proposal: { minQuorum: 5 }, memberships: MEMBROS_5, votes: [E("A", "abstain", 1500, "v1"), E("B", "yes", 1500, "v2"), E("C", "yes", 1500, "v3"), E("G", "yes", 1500, "v4")], esperado: { yes: 3, no: 0, abstain: 1, state: "expired" } },
  { id: "C35", proposal: { minQuorum: 5 }, memberships: MEMBROS_5, votes: [E("A", "yes", 1500, "v1"), E("B", "yes", 1500, "v2"), E("C", "yes", 1500, "v3"), E("G", "no", 1500, "v4"), E("H", "no", 1500, "v5")], esperado: { yes: 3, no: 2, abstain: 0, state: "merged" } },
  { id: "C36", proposal: { minQuorum: 5 }, memberships: MEMBROS_5, votes: [E("A", "abstain", 1500, "v1"), E("B", "abstain", 1500, "v2"), E("C", "abstain", 1500, "v3"), E("G", "abstain", 1500, "v4"), E("H", "no", 1500, "v5")], esperado: { yes: 0, no: 1, abstain: 4, state: "expired" } },
  { id: "C37", proposal: { minQuorum: 3 }, votes: [E("A", "yes", 1500, "v1"), E("B", "yes", 1500, "v2"), E("C", "abstain", 1500, "v3")], esperado: { yes: 2, no: 0, abstain: 1, state: "merged" }, viola: "a abstenção não completa o quórum" },
  { id: "C27", votes: [E("A", "yes", 1200, "v1"), E("A", "talvez", 1300, "v2")], esperado: { yes: 1, no: 0, abstain: 0, state: "merged" }, viola: "escolha desconhecida no último voto apaga o voto válido" },
];

/**
 * Registro do caso com `proposal`, adesões e `now` preenchidos com o cenário fixo.
 * @param {object} c Linha de `CASOS`.
 * @param {object} [troca] Campos que substituem os do caso.
 * @returns {object} Argumento de `apurar`.
 */
const montar = (c, troca = {}) => ({ proposal: proposta(c.proposal), votes: c.votes, memberships: c.memberships ?? MEMBROS, now: c.now ?? AGORA_ENCERRADA, ...troca });

/**
 * Confere o resumo da produção contra a referência da spec.
 * @param {(caso: object) => object} apurar Apuração em teste.
 * @param {object} caso Caso gerado.
 */
function igualReferencia(apurar, caso) {
  assert.deepEqual(resumo(apurar(caso)), referencia(caso), `votos=${JSON.stringify(caso.votes.map((v) => [v.id, v.author, v.choice, v.ts, v.proposalId, v.sig === assinar(v)]))}`);
}

/**
 * Confere só a contagem (sim, não, abstenção) contra a referência; o estado (quórum, prazo) fica para `igualReferencia`.
 * @param {(caso: object) => object} apurar Apuração em teste.
 * @param {object} caso Caso gerado.
 */
function igualContagem(apurar, caso) {
  const { yes, no, abstain } = referencia(caso);
  assert.deepEqual(contagem(apurar(caso)), { yes, no, abstain });
}

function definirPropriedadesBase(rotulo, apurar, pendente) {
  /* ---------- propriedades (P1 a P8 da spec) ---------- */

  test(`[${rotulo}] P1 permutação: votos e adesões válidos, em qualquer ordem, dão o mesmo resultado`, () => {
    paraCadaSemente((rng) => {
      const caso = gerarCaso(rng);
      const base = resumo(apurar(caso));
      for (let i = 0; i < 4; i++) {
        const permutado = { ...caso, votes: embaralhar(rng, caso.votes), memberships: embaralhar(rng, caso.memberships) };
        assert.deepEqual(resumo(apurar(permutado)), base);
      }
    });
  });

  test(`[${rotulo}] P1 permutação com empate de ts do mesmo autor: desempata por id, não pela ordem do array`, pendente("computeTally desempata só por ts e o empate depende da ordem do array; falta o desempate por id (RS-13)"), () => {
    paraCadaSemente((rng) => {
      const caso = gerarCaso(rng, { empate: true });
      const base = resumo(apurar(caso));
      for (let i = 0; i < 6; i++) {
        assert.deepEqual(resumo(apurar({ ...caso, votes: embaralhar(rng, caso.votes) })), base);
      }
      assert.deepEqual(base, referencia(caso));
    });
  });

  test(`[${rotulo}] P2 duplicata: repetir o mesmo voto (mesmo id) não muda o resultado`, () => {
    paraCadaSemente((rng) => {
      const caso = gerarCaso(rng);
      const base = resumo(apurar(caso));
      const repetidos = caso.votes.flatMap((v) => (rng() < 0.5 ? [v, v, { ...v }] : [v]));
      assert.deepEqual(resumo(apurar({ ...caso, votes: embaralhar(rng, repetidos) })), base);
    });
  });

  test(`[${rotulo}] P3 uma chave, um voto: por autor conta o de maior ts e a soma não passa do número de autores`, () => {
    paraCadaSemente((rng) => {
      const caso = gerarCaso(rng);
      const t = apurar(caso);
      const autores = new Set(caso.votes.map((v) => v.author));
      assert.ok(t.yes + t.no + t.abstain <= autores.size, `contou ${t.yes + t.no + t.abstain} votos para ${autores.size} autores`);
      igualContagem(apurar, caso);
    });
  });

}

function definirPropriedadesRegras(rotulo, apurar, pendente) {
  test(`[${rotulo}] P1 permutação com adesões repetidas do mesmo autor: vale a menor, não a última do array`, pendente("buildMembershipTimestampMap fica com a última adesão do array em vez da de menor ts (RS-13)"), () => {
    paraCadaSemente((rng) => {
      const caso = gerarCaso(rng, { adesoesRepetidas: true });
      const base = resumo(apurar(caso));
      for (let i = 0; i < 6; i++) {
        assert.deepEqual(resumo(apurar({ ...caso, memberships: embaralhar(rng, caso.memberships) })), base);
      }
      assert.deepEqual(base, referencia(caso));
    });
  });

  test(`[${rotulo}] P4 janela: voto com ts > closesAt ou ts < createdAt não conta nem apaga o voto anterior`, pendente("computeTally não filtra a janela do voto: o tardio e o anterior à abertura contam e viram o último voto do autor (RS-13)"), () => {
    paraCadaSemente((rng) => {
      const caso = gerarCaso(rng, { tardio: true });
      igualReferencia(apurar, caso);
    });
  });

  test(`[${rotulo}] P5 assinatura: voto com assinatura inválida ou adulterada depois de assinar não conta`, pendente("computeTally não confere assinatura nem aceita o verify injetado (RS-13)"), () => {
    paraCadaSemente((rng) => {
      const caso = gerarCaso(rng, { forjado: true });
      igualReferencia(apurar, caso);
    });
  });

  test(`[${rotulo}] P5 assinatura: adesão com assinatura inválida não faz de ninguém membro`, pendente("computeTally não confere a assinatura da adesão (RS-13)"), () => {
    paraCadaSemente((rng) => {
      const caso = gerarCaso(rng);
      const forjadas = caso.memberships.map((m) => (rng() < 0.4 ? { ...m, sig: "forjada" } : m));
      igualReferencia(apurar, { ...caso, memberships: forjadas });
    });
  });

}

function definirPropriedadesElegibilidade(rotulo, apurar, pendente) {
  test(`[${rotulo}] P6 elegibilidade: não-membro e adesão posterior ao corte não contam`, () => {
    paraCadaSemente((rng) => {
      const caso = gerarCaso(rng);
      const extra = [voto({ id: "vE", author: "E", ts: inteiro(rng, 1001, 1999) }), voto({ id: "vD", author: "D", ts: inteiro(rng, 1501, 1999) })];
      const com = { ...caso, votes: embaralhar(rng, [...caso.votes, ...extra]), memberships: [...caso.memberships.filter((m) => m.author !== "D"), adesao({ author: "D", ts: 1500 })] };
      assert.deepEqual(contagem(apurar(com)), contagem(apurar({ ...com, votes: com.votes.filter((v) => v.author !== "E" && v.author !== "D") })));
      igualContagem(apurar, com);
    });
  });

  test(`[${rotulo}] P6 elegibilidade: voto de outra proposta não conta`, pendente("computeTally não filtra por proposalId; voto de outra proposta soma (RS-13)"), () => {
    paraCadaSemente((rng) => {
      igualReferencia(apurar, gerarCaso(rng, { outraProposta: true }));
    });
  });

  test(`[${rotulo}] P7 relógio: a contagem não depende de now; só o rótulo de estado depende`, () => {
    paraCadaSemente((rng) => {
      const caso = gerarCaso(rng);
      const esperada = contagem(apurar({ ...caso, now: 1500 }));
      for (const now of [0, 999, 1999, 2000, 3000, 1e12]) assert.deepEqual(contagem(apurar({ ...caso, now })), esperada, `now=${now}`);
    });
  });

  test(`[${rotulo}] P8 referência: caso geral sem defeitos bate com a implementação da spec, estado incluído`, pendente("computeTally soma só sim e não no quórum e não tem o piso de votos decisivos (RS-13)"), () => {
    paraCadaSemente((rng) => igualReferencia(apurar, gerarCaso(rng)));
  });

}

function definirCasos(rotulo, apurar, pendente) {
  for (const c of CASOS) {
    const opcoes = c.viola ? pendente(`${c.viola} (RS-13)`) : {};
    test(`[${rotulo}] ${c.id} caso da spec: ${JSON.stringify(c.esperado)}`, opcoes, () => {
      assert.deepEqual(resumo(apurar(montar(c))), c.esperado);
      assert.deepEqual(resumo(apurar(montar(c, { votes: [...c.votes].reverse() }))), c.esperado, "ordem inversa dos votos");
      if (c.ordensDeAdesao) assert.deepEqual(resumo(apurar(montar(c, { memberships: [...(c.memberships ?? MEMBROS)].reverse() }))), c.esperado, "ordem inversa das adesões");
      const detalhe = apurar(montar(c)).votesDetail;
      if (c.inelegivel) {
        const d = detalhe.find((x) => x.author === c.inelegivel[0]);
        assert.equal(d?.eligible, false);
        assert.ok(d.reason.includes(c.inelegivel[1]), d.reason);
      }
      const tardios = apurar(montar(c)).lateVotes ?? [];
      for (const autor of c.foraDoPrazo ?? []) assert.ok(tardios.some((x) => x.author === autor), `voto tardio de ${autor} deve aparecer em lateVotes: ${JSON.stringify(tardios)}`);
      for (const autor of c.antesDaAbertura ?? []) {
        const d = detalhe.find((x) => x.author === autor);
        assert.ok(d && d.eligible === false && /abertura/.test(d.reason), `voto de ${autor} anterior à abertura deve aparecer como tal: ${JSON.stringify(d)}`);
      }
    });
  }

  test(`[${rotulo}] C25 relógio local: o mesmo registro com now diferente dá a mesma contagem, e só o estado muda`, () => {
    const votes = [E("A", "yes", 1500, "v1")];
    const aberto = apurar({ votes, now: 1500 });
    const encerrado = apurar({ votes, now: 3000 });
    assert.deepEqual(contagem(aberto), contagem(encerrado));
    assert.equal(aberto.state, "open");
    assert.equal(encerrado.state, "merged");
  });

  test(`[${rotulo}] C31 resultado provisório: depois do prazo vem marcado provisório; antes, não`, pendente("computeTally não devolve provisional (RS-13)"), () => {
    const votes = [E("A", "yes", 1500, "v1")];
    assert.equal(apurar({ votes, now: 3000 }).provisional, true);
    assert.equal(apurar({ votes, now: 1500 }).provisional, false);
  });

}

function definirSuite(rotulo, apurar, pendente) {
  definirPropriedadesBase(rotulo, apurar, pendente);
  definirPropriedadesRegras(rotulo, apurar, pendente);
  definirPropriedadesElegibilidade(rotulo, apurar, pendente);
  definirCasos(rotulo, apurar, pendente);
}

definirSuite("núcleo", apurarNucleo, () => ({}));
definirSuite("governance.js hoje", apurarHoje, (motivo) => ({ todo: motivo }));

test("a tabela da spec (seção 8) e os casos deste arquivo têm os mesmos IDs", () => {
  const markdown = fs.readFileSync(SPEC, "utf8");
  const secao = markdown.split(/^## 8\./m)[1].split(/^## 9\./m)[0];
  const naSpec = [...secao.matchAll(/^\| (C\d\d) \|/gm)].map((m) => m[1]).sort();
  const noTeste = [...new Set([...CASOS.map((c) => c.grupo ?? c.id), "C25", "C31"])].sort();
  assert.deepEqual(noTeste, naSpec);
});
