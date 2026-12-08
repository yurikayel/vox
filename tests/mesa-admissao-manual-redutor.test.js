/**
 * @file M1, admissão manual no redutor: `SAFETY_EXPEL` fecha a porta e monta `safety.admitted` a partir do
 * `fairplay.admitted` do documento; quem não está na lista não tem op aceita; só o Mestre altera a lista.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { reduceCampaign, isAuthorizedVttOp } from "../client/js/dungeon/vtt-reducer.js";
import { createCampaign, createVttOp } from "../client/js/dungeon/vtt-schema.js";
import { MAX_SAFETY_ROUTES } from "../client/js/dungeon/vtt-safety-reducer.js";
import { filterOpForPlayer } from "../client/js/dungeon/vtt-sync-filter.js";

const [GM, ANA, BETO, NOVO] = ["vx_mestre", "vx_ana", "vx_beto", "vx_novo"];
let lamport = 0;
const op = (actor, type, payload = {}) => createVttOp({ type, payload, actor, lamport: (lamport += 1) });
const aplica = (state, ...ops) => ops.reduce((s, o) => reduceCampaign(s, o), state);

/** Mesa com Ana e Beto registrados no documento (`FAIRPLAY_ADMIT`), como o host faz na entrada de cada um. */
function mesaComDois() {
  const base = createCampaign({ id: "m", name: "Mesa", gmRouteId: GM });
  return aplica(base, op(GM, "FAIRPLAY_ADMIT", { actor: ANA }), op(GM, "FAIRPLAY_ADMIT", { actor: BETO }));
}

test("mesa nova nasce com a admissão automática e listas vazias", () => {
  const { safety } = createCampaign({ id: "m", name: "Mesa", gmRouteId: GM });
  assert.equal(safety.admission, "auto");
  assert.deepEqual([safety.admitted, safety.refused], [[], []]);
});

test("SAFETY_EXPEL liga a admissão manual e monta os admitidos de fairplay.admitted, sem o expulso", () => {
  const depois = aplica(mesaComDois(), op(GM, "SAFETY_EXPEL", { routeId: BETO }));
  assert.equal(depois.safety.admission, "manual");
  assert.deepEqual(depois.safety.admitted, [ANA]);
  assert.deepEqual(depois.safety.expelled, [BETO]);
});

test("com a admissão manual, op de quem não foi admitido é recusada no redutor; a de quem ficou segue valendo", () => {
  const fechada = aplica(mesaComDois(), op(GM, "SAFETY_EXPEL", { routeId: BETO }));
  const intruso = op(NOVO, "CHRONICLE_APPEND", { text: "entrei pela janela" });
  assert.equal(isAuthorizedVttOp(fechada, intruso), false);
  assert.equal(reduceCampaign(fechada, intruso), fechada, "o documento não muda");
  assert.equal(isAuthorizedVttOp(fechada, op(ANA, "CHRONICLE_APPEND", { text: "sigo aqui" })), true);
  assert.equal(isAuthorizedVttOp(fechada, op(NOVO, "SAFETY_XCARD")), false, "nem a carta X: quem não entrou não está na mesa");
});

test("só o Mestre altera a lista: SAFETY_ADMIT, SAFETY_REFUSE e SAFETY_ADMISSION_SET de jogador não mudam nada", () => {
  const fechada = aplica(mesaComDois(), op(GM, "SAFETY_EXPEL", { routeId: BETO }));
  for (const autor of [NOVO, ANA]) {
    const tentativas = [op(autor, "SAFETY_ADMIT", { routeId: NOVO }), op(autor, "SAFETY_REFUSE", { routeId: ANA }), op(autor, "SAFETY_ADMISSION_SET", { admission: "manual" })];
    assert.equal(aplica(fechada, ...tentativas), fechada, `op de ${autor} não altera a admissão`);
  }
});

test("SAFETY_ADMIT do Mestre deixa entrar; expulso não é readmitido; uma segunda expulsão preserva os aprovados", () => {
  const fechada = aplica(mesaComDois(), op(GM, "SAFETY_EXPEL", { routeId: BETO }));
  const comNovo = aplica(fechada, op(GM, "SAFETY_ADMIT", { routeId: NOVO }), op(GM, "SAFETY_ADMIT", { routeId: BETO }));
  assert.deepEqual(comNovo.safety.admitted, [ANA, NOVO]);
  assert.equal(isAuthorizedVttOp(comNovo, op(NOVO, "CHRONICLE_APPEND", { text: "oi" })), true);
  const semAna = aplica(comNovo, op(GM, "SAFETY_EXPEL", { routeId: ANA }));
  assert.deepEqual(semAna.safety.admitted, [NOVO], "a lista aprovada pelo Mestre não é refeita do Fairplay");
});

test("SAFETY_REFUSE grava o recusado; SAFETY_ADMIT posterior o tira da lista de recusados", () => {
  const fechada = aplica(mesaComDois(), op(GM, "SAFETY_EXPEL", { routeId: BETO }));
  const recusado = aplica(fechada, op(GM, "SAFETY_REFUSE", { routeId: NOVO }));
  assert.deepEqual(recusado.safety.refused, [NOVO]);
  const admitido = aplica(recusado, op(GM, "SAFETY_ADMIT", { routeId: NOVO }));
  assert.deepEqual([admitido.safety.refused, admitido.safety.admitted], [[], [ANA, NOVO]]);
});

test("SAFETY_ADMISSION_SET só fecha a porta: 'manual' liga, qualquer outro valor não reabre", () => {
  const fechada = aplica(mesaComDois(), op(GM, "SAFETY_ADMISSION_SET", { admission: "manual" }));
  assert.equal(fechada.safety.admission, "manual");
  assert.deepEqual(fechada.safety.admitted, [ANA, BETO], "quem já estava registrado na mesa segue admitido");
  assert.equal(aplica(fechada, op(GM, "SAFETY_ADMISSION_SET", { admission: "auto" })).safety.admission, "manual");
});

test("o filtro de envio não manda op a quem não foi admitido (nem o que seguiria como está)", () => {
  const fechada = aplica(mesaComDois(), op(GM, "SAFETY_EXPEL", { routeId: BETO }));
  const pausa = op(GM, "SAFETY_PAUSE_SET", { paused: true });
  assert.equal(filterOpForPlayer(fechada, pausa, NOVO), null);
  assert.equal(filterOpForPlayer(fechada, pausa, ANA), pausa);
});

test("lista cheia: a admissão e a expulsão novas entram (saem as mais antigas) e o expulso segue fora", () => {
  const rotas = Array.from({ length: MAX_SAFETY_ROUTES + 5 }, (_, i) => `vx_jogador_${i}`);
  const base = createCampaign({ id: "m", name: "Mesa", gmRouteId: GM });
  const fechada = aplica(base, op(GM, "SAFETY_ADMISSION_SET", { admission: "manual" }));
  const cheia = aplica(fechada, ...rotas.map((routeId) => op(GM, "SAFETY_ADMIT", { routeId })));
  assert.equal(cheia.safety.admitted.length, MAX_SAFETY_ROUTES);
  assert.equal(cheia.safety.admitted.at(-1), rotas.at(-1), "o último admitido entrou");
  const expulsos = aplica(cheia, ...rotas.map((routeId) => op(GM, "SAFETY_EXPEL", { routeId })));
  assert.equal(expulsos.safety.expelled.at(-1), rotas.at(-1), "a última expulsão foi gravada");
  assert.equal(expulsos.safety.admitted.includes(rotas.at(-1)), false);
  assert.equal(isAuthorizedVttOp(expulsos, op(rotas.at(-1), "CHRONICLE_APPEND", { text: "x" })), false);
});
