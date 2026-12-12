/**
 * @file Testes do núcleo puro da apuração (`client/js/deliberation-tally.js`, RS-03a).
 *
 * Cada teste nomeia o mutante que mata (M4, M8, M11, M17 da matriz de mutantes). As invariantes da spec rodam contra
 * o núcleo em `tests/governanca-invariantes.test.js`; aqui ficam as bordas que só o núcleo expõe.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { tally, estadoEm, compareBallots, normalizeChoice, windowError, VERIFIED_UPSTREAM, VOTE_CHOICES } from "../client/js/deliberation-tally.js";

const JANELA = { openedAt: 1000, closesAt: 2000 };
const REGRAS = { window: JANELA };
const todos = () => true;
const b = (id, author, choice, ts, extra = {}) => ({ id, author, choice, ts, ...extra });
const apurar = (log, rules = REGRAS, verify = todos) => tally(log, rules, { verify });
const ids = (lista) => lista.map((x) => x.id);

test("M17 verify é obrigatório: sem função, tally lança TypeError", () => {
  assert.throws(() => tally([b("v1", "A", "yes", 1500)], REGRAS), TypeError);
  assert.throws(() => tally([b("v1", "A", "yes", 1500)], REGRAS, {}), TypeError);
  assert.throws(() => tally([b("v1", "A", "yes", 1500)], REGRAS, { verify: "sim" }), TypeError);
});

test("verify só vale se devolver exatamente true (uma Promise esquecida não verifica ninguém)", () => {
  const r = apurar([b("v1", "A", "yes", 1500)], REGRAS, async () => true);
  assert.equal(r.counts.yes, 0);
  assert.equal(r.excluded[0].reason, "unverified");
  assert.equal(apurar([b("v1", "A", "yes", 1500)], REGRAS, () => 1).counts.yes, 0);
});

test("verify recebe o voto bruto por referência: id forjado não herda a verificação de outro voto", () => {
  const bom = b("v1", "A", "yes", 1500);
  const clone = { ...bom };
  const verificados = new WeakSet([bom]);
  const r = apurar([clone], REGRAS, (raw) => verificados.has(raw));
  assert.equal(r.counts.yes, 0);
  assert.equal(apurar([bom], REGRAS, (raw) => verificados.has(raw)).counts.yes, 1);
});

test("M4 desempate é binário, nunca localeCompare: 'a' > 'B' e 'é' > 'f' em UTF-16", () => {
  assert.ok("a".localeCompare("B") < 0 && "é".localeCompare("f") < 0, "pré-condição: a localidade ordena diferente do binário");
  for (const [menor, maior] of [["B", "a"], ["f", "é"], ["v10", "v9"]]) {
    const log = [b(menor, "A", "no", 1500), b(maior, "A", "yes", 1500)];
    for (const ordem of [log, [...log].reverse()]) {
      const r = apurar(ordem);
      assert.equal(r.winners[0].id, maior, `${menor} vs ${maior}`);
      assert.deepEqual(ids(r.superseded), [menor]);
    }
  }
  assert.ok(compareBallots(b("a", "A", "yes", 1), b("B", "A", "yes", 1)) > 0);
});

test("compareBallots: ts como número, depois id, depois escolha; 0 só para o mesmo voto", () => {
  assert.ok(compareBallots(b("z", "A", "yes", 9), b("a", "A", "yes", 10)) < 0, "9 < 10 como número, não como texto");
  assert.ok(compareBallots(b("a", "A", "no", 5), b("a", "A", "yes", 5)) < 0);
  assert.equal(compareBallots(b("a", "A", "yes", 5), b("a", "A", "yes", 5)), 0);
});

test("M8 estadoEm: now == closesAt já é encerrada; um instante antes ainda é aberta", () => {
  const r = apurar([b("v1", "A", "yes", 1500)]);
  const regras = { closesAt: 2000, minQuorum: 1 };
  assert.deepEqual(estadoEm(r, regras, 1999), { state: "open", provisional: false });
  assert.deepEqual(estadoEm(r, regras, 2000), { state: "merged", provisional: true });
  assert.deepEqual(estadoEm(r, regras, 2001), { state: "merged", provisional: true });
});

test("estadoEm: quórum A (abstenção conta), maioria sem abstenção, empate rejeita, só abstenções rejeita", () => {
  const regras = { closesAt: 2000, minQuorum: 2 };
  const quando = (log) => estadoEm(apurar(log), regras, 3000).state;
  assert.equal(quando([b("v1", "A", "yes", 1500)]), "expired");
  assert.equal(quando([b("v1", "A", "yes", 1500), b("v2", "B", "abstain", 1500)]), "merged");
  assert.equal(quando([b("v1", "A", "yes", 1500), b("v2", "B", "no", 1500)]), "rejected");
  assert.equal(quando([b("v1", "A", "abstain", 1500), b("v2", "B", "abstain", 1500)]), "expired", "só abstenções: sem piso");
  assert.equal(quando([b("v1", "A", "yes", 1500), b("v2", "B", "yes", 2500)]), "expired", "o tardio não completa o quórum");
});

test("estadoEm: piso de votos decisivos ceil(minQuorum/2): sem piso é expired para os dois lados; no limite passa", () => {
  const quando = (minQuorum, escolhas) => estadoEm(apurar(escolhas.map((c, i) => b(`v${i}`, `A${i}`, c, 1500))), { closesAt: 2000, minQuorum }, 3000).state;
  assert.equal(quando(5, ["abstain", "abstain", "abstain", "abstain", "yes"]), "expired");
  assert.equal(quando(5, ["abstain", "abstain", "abstain", "abstain", "no"]), "expired");
  assert.equal(quando(5, ["abstain", "yes", "yes", "yes"]), "expired", "piso ok, quórum 4 < 5");
  assert.equal(quando(5, ["abstain", "abstain", "yes", "yes", "yes"]), "merged");
  assert.equal(quando(3, ["yes", "yes", "abstain"]), "merged", "piso ceil(3/2)=2 no limite");
  assert.equal(quando(3, ["yes", "abstain", "abstain"]), "expired", "um abaixo do piso");
  assert.equal(quando(1, ["no"]), "rejected");
});

test("estadoEm: minQuorum ausente, 0, negativo ou texto vale 1; aceita as regras da apuração (window)", () => {
  const um = apurar([b("v1", "A", "yes", 1500)]);
  const zero = apurar([]);
  for (const minQuorum of [undefined, 0, -3, "x", NaN]) {
    assert.equal(estadoEm(um, { closesAt: 2000, minQuorum }, 3000).state, "merged", String(minQuorum));
    assert.equal(estadoEm(zero, { closesAt: 2000, minQuorum }, 3000).state, "expired", String(minQuorum));
  }
  assert.equal(estadoEm(um, { window: JANELA }, 3000).state, "merged");
});

test("estadoEm: resultado inválido ou closesAt sem valor vira invalid; now é obrigatório", () => {
  const ruim = apurar([b("v1", "A", "yes", 1500)], { window: { openedAt: 1000, closesAt: 0 } });
  assert.deepEqual(estadoEm(ruim, { closesAt: 0 }, 3000), { state: "invalid", provisional: false });
  const bom = apurar([b("v1", "A", "yes", 1500)]);
  for (const closesAt of [undefined, NaN, -1, 0, "2000"]) assert.equal(estadoEm(bom, { closesAt }, 3000).state, "invalid", String(closesAt));
  assert.throws(() => estadoEm(bom, { closesAt: 2000 }), TypeError);
  assert.throws(() => estadoEm(bom, { closesAt: 2000 }, NaN), TypeError);
});

test("janela: fronteira exata fechada nos dois extremos (openedAt-1 fora, openedAt e closesAt dentro, closesAt+1 tardio)", () => {
  const r = apurar([b("a", "A", "yes", 999), b("b", "B", "yes", 1000), b("c", "C", "yes", 2000), b("d", "D", "yes", 2001)]);
  assert.deepEqual(ids(r.winners), ["b", "c"]);
  assert.deepEqual(ids(r.lateVotes), ["d"]);
  assert.deepEqual(r.excluded.map((x) => [x.ballot.id, x.reason]), [["a", "before_open"], ["d", "late"]]);
});

test("tardio e anterior à abertura não apagam o voto anterior válido do mesmo autor", () => {
  const r = apurar([b("v1", "A", "yes", 1500), b("v2", "A", "no", 2500), b("v3", "A", "no", 900)]);
  assert.deepEqual(r.counts, { yes: 1, no: 0, abstain: 0, block: 0 });
  assert.deepEqual(ids(r.lateVotes), ["v2"], "o tardio fica visível, o anterior à abertura só em excluded");
});

test("M11 escolha desconhecida posterior não substitui o voto válido anterior", () => {
  const r = apurar([b("v1", "A", "yes", 1200), b("v2", "A", "talvez", 1300), b("v3", "A", 7, 1400), b("v4", "A", undefined, 1500)]);
  assert.deepEqual(r.counts, { yes: 1, no: 0, abstain: 0, block: 0 });
  assert.deepEqual(r.excluded.map((x) => x.reason), ["invalid_choice", "invalid_choice", "invalid_choice"]);
  assert.deepEqual(ids(r.superseded), []);
});

test("voto forjado e voto inelegível posteriores não apagam o voto válido anterior", () => {
  const forjado = b("v2", "A", "no", 1300, { forjado: true });
  const r = apurar([b("v1", "A", "yes", 1200), forjado], REGRAS, (raw) => !raw.forjado);
  assert.equal(r.counts.yes, 1);
  assert.equal(r.excluded[0].reason, "unverified");
  const so = apurar([b("v1", "A", "yes", 1200), b("v2", "A", "no", 1300)], { ...REGRAS, eligibility: (_a, x) => (x.id === "v2" ? "nao_membro" : "") });
  assert.equal(so.counts.yes, 1);
  assert.equal(so.excluded[0].reason, "nao_membro");
});

test("janela inválida (0, NaN, negativa, igual à abertura, ausente) devolve ok:false closes_at_invalid e nada conta", () => {
  const invalidas = [
    { openedAt: 1000, closesAt: 0 }, { openedAt: -5, closesAt: 0 }, { openedAt: 1000, closesAt: NaN }, { openedAt: 1000, closesAt: -5 },
    { openedAt: 1000, closesAt: 1000 }, { openedAt: 1000, closesAt: 500 }, { openedAt: NaN, closesAt: 2000 }, { openedAt: 1000, closesAt: "2000" },
    { openedAt: 1000 }, undefined, "x",
  ];
  for (const window of invalidas) {
    const r = apurar([b("v1", "A", "yes", 1500)], { window });
    assert.equal(r.ok, false, JSON.stringify(window));
    assert.equal(r.error, "closes_at_invalid");
    assert.equal(r.counts.yes, 0);
    assert.equal(windowError(window), "closes_at_invalid");
  }
  assert.equal(apurar([b("v1", "A", "yes", 1500)], {}).ok, false, "regras sem window: 'sem prazo' precisa ser declarado com null");
});

test("window: null é 'sem prazo' declarado: todo voto bem formado entra, sem tardio", () => {
  const r = apurar([b("v1", "A", "yes", 5), b("v2", "B", "no", 9e12)], { window: null });
  assert.equal(r.ok, true);
  assert.deepEqual(r.counts, { yes: 1, no: 1, abstain: 0, block: 0 });
  assert.deepEqual(r.lateVotes, []);
  assert.equal(windowError(null), null);
});

test("mutabilidade: last_wins (padrão) fica com o maior (ts, id); first_wins com o menor", () => {
  const log = [b("v2", "A", "no", 1300), b("v1", "A", "yes", 1200), b("v3", "A", "abstain", 1400)];
  assert.equal(apurar(log).winners[0].id, "v3");
  const primeiro = apurar(log, { ...REGRAS, mutability: "first_wins" });
  assert.equal(primeiro.winners[0].id, "v1");
  assert.deepEqual(ids(primeiro.superseded), ["v2", "v3"]);
  assert.throws(() => apurar(log, { ...REGRAS, mutability: "qualquer" }), TypeError);
});

test("duplicata exata (inclusive com sinônimo em português) conta uma vez e não aparece como substituída", () => {
  const v = b("v1", "A", "yes", 1500);
  const r = apurar([v, { ...v }, b("v1", "A", "Sim", 1500), v]);
  assert.equal(r.counts.yes, 1);
  assert.deepEqual(r.superseded, []);
});

test("block exige motivo quando a regra pede; sem motivo vai para excluded", () => {
  const regras = { window: JANELA, reasonFor: ["block"] };
  const r = apurar([b("v1", "A", "block", 1500), b("v2", "B", "block", 1500, { reason: "  " }), b("v3", "C", "block", 1500, { reason: "fere o estatuto" })], regras);
  assert.deepEqual(r.counts, { yes: 0, no: 0, abstain: 0, block: 1 });
  assert.deepEqual(r.excluded.map((x) => x.reason), ["reason_required", "reason_required"]);
});

test("choices restringe o vocabulário: com ['yes','no','abstain'] o block é escolha inválida", () => {
  const r = apurar([b("v1", "A", "block", 1500, { reason: "x" })], { window: JANELA, choices: ["yes", "no", "abstain"] });
  assert.equal(r.excluded[0].reason, "invalid_choice");
});

test("forma: voto sem autor, sem id, com ts não finito ou negativo, ou que não é objeto fica em excluded", () => {
  const log = [null, "x", b("", "A", "yes", 1500), b("v1", "", "yes", 1500), b("v2", "A", "yes", NaN), b("v3", "A", "yes", -1), b("v4", "A", "yes", "1500"), b("v5", "A", "yes", Infinity)];
  const r = apurar(log);
  assert.equal(r.counts.yes, 0);
  assert.equal(r.excluded.length, log.length);
  assert.ok(r.excluded.every((x) => x.reason === "malformed"));
});

test("elegibilidade: o código devolvido vira o motivo; vazio é elegível", () => {
  const regras = { window: JANELA, eligibility: (autor) => (autor === "E" ? "nao_membro" : "") };
  const r = apurar([b("v1", "A", "yes", 1500), b("v2", "E", "yes", 1500)], regras);
  assert.equal(r.counts.yes, 1);
  assert.deepEqual(r.excluded.map((x) => [x.ballot.author, x.reason]), [["E", "nao_membro"]]);
});

test("normalizeChoice: canônicas, sinônimos em português, caixa e espaços; o resto é vazio", () => {
  for (const [bruto, esperado] of [["yes", "yes"], [" Sim ", "yes"], ["APROVAR", "yes"], ["não", "no"], ["nao", "no"], ["rejeitar", "no"], ["abstenção", "abstain"], ["abster", "abstain"], ["block", "block"], ["talvez", ""], ["", ""], [null, ""], [undefined, ""], [1, ""], ["constructor", ""], ["__proto__", ""]]) {
    assert.equal(normalizeChoice(bruto), esperado, String(bruto));
  }
  assert.deepEqual([...VOTE_CHOICES], ["yes", "no", "abstain", "block"]);
});

test("sinônimo em português conta como a escolha canônica", () => {
  const r = apurar([b("v1", "A", "Sim", 1500), b("v2", "B", "abstenção", 1500)]);
  assert.deepEqual(r.counts, { yes: 1, no: 0, abstain: 1, block: 0 });
});

test("VERIFIED_UPSTREAM é um predicado que confia no que já foi verificado", () => {
  assert.equal(VERIFIED_UPSTREAM({ qualquer: true }), true);
  assert.equal(apurar([b("v1", "A", "yes", 1500)], REGRAS, VERIFIED_UPSTREAM).counts.yes, 1);
});

test("entrada não é alterada e a saída é independente da ordem do registro", () => {
  const log = [b("v1", "A", "yes", 1200), b("v2", "A", "no", 1300), b("v3", "B", "abstain", 1500), b("v4", "C", "yes", 2500)];
  const copia = JSON.parse(JSON.stringify(log));
  const direto = apurar(log);
  assert.deepEqual(log, copia);
  const invertido = apurar([...log].reverse());
  for (const campo of ["counts", "winners", "lateVotes", "superseded"]) assert.deepEqual(invertido[campo], direto[campo], campo);
});

test("tally recusa log que não é lista", () => {
  assert.throws(() => apurar("v1"), TypeError);
});

test("pureza: o módulo não lê relógio nem faz I/O (sem Date.now, Math.random, import, fetch, localStorage)", () => {
  const fonte = fs.readFileSync(fileURLToPath(new URL("../client/js/deliberation-tally.js", import.meta.url)), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  for (const proibido of [/Date\.now/, /new Date/, /Math\.random/, /\bimport\b/, /\bfetch\b/, /localStorage|indexedDB|document\.|window\./, /localeCompare/, /\bawait\b|\basync\b/]) {
    assert.doesNotMatch(fonte, proibido, String(proibido));
  }
});
