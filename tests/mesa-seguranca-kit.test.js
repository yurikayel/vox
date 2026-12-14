/**
 * @file MVP-29 / E1 — kit de segurança da mesa: carta X, linhas e véus, pausa, silenciar/expulsar e denúncia dentro da mesa.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { createCampaign } from "../client/js/dungeon/vtt-schema.js";
import { reduceCampaign, classifyVttOpType } from "../client/js/dungeon/vtt-reducer.js";
import { filterOpForPlayer } from "../client/js/dungeon/vtt-sync-filter.js";
import { createVttOp } from "../client/js/dungeon/vtt-schema.js";
import { renderSafetyBar, renderSafetyGmPanel } from "../client/js/dungeon/screen-table-safety.js";
import { fileMesaReport } from "../client/js/dungeon/mesa-report.js";
import { OFFICIAL_CHANNELS_PT } from "../client/js/report.js";

const GM = "route_gm";
const P1 = "route_p1";
const P2 = "route_p2";
let seq = 0;
const mesa = () => createCampaign({ id: "mesa-seg", gmRouteId: GM });
const op = (type, actor, payload = {}, ts = 10_000) => createVttOp({ type, actor, payload, lamport: ++seq, ts, opId: `op-${seq}` });
const run = (state, ...ops) => ops.reduce((s, o) => reduceCampaign(s, o), state);

test("MVP-29 carta X: qualquer jogador aciona e o estado salvo não guarda o autor", () => {
  const s = run(mesa(), op("SAFETY_XCARD", P1));
  assert.equal(s.safety.xCard.count, 1);
  assert.ok(!JSON.stringify(s.safety).includes(P1));
  assert.equal(classifyVttOpType("SAFETY_XCARD"), "player_free");
});

test("MVP-29 carta X: o ts escolhido pelo remetente não silencia a carta X de outra pessoa", () => {
  const s = run(mesa(), op("SAFETY_XCARD", P2, {}, 9e15), op("SAFETY_XCARD", P1, {}, 10_000), op("SAFETY_XCARD", P1, {}, 20_000));
  assert.equal(s.safety.xCard.count, 3);
});

test("MVP-29 carta X: a op segue ao jogador sem o autor e o rastro do autor não entra no estado", () => {
  const out = filterOpForPlayer(mesa(), op("SAFETY_XCARD", P1), P2);
  assert.equal(out.type, "SAFETY_XCARD");
  assert.equal(out.actor, GM, "quem repassa é o Mestre");
  assert.ok(!JSON.stringify(out).includes(P1));
});

test("MVP-29 linhas e véus: só o Mestre edita, com limite e saneamento", () => {
  const lines = [{ kind: "linha", text: "  Violência contra crianças " }, { kind: "veu", text: "Cenas de luto" }, { kind: "x", text: "ruim" }, { kind: "linha", text: "" }];
  const doNot = run(mesa(), op("SAFETY_LINES_SET", P1, { lines }));
  assert.deepEqual(doNot.safety.lines, []);
  const s = run(mesa(), op("SAFETY_LINES_SET", GM, { lines }));
  assert.deepEqual(s.safety.lines.map((l) => [l.kind, l.text]), [["linha", "Violência contra crianças"], ["veu", "Cenas de luto"]]);
  const many = Array.from({ length: 40 }, (_, i) => ({ kind: "linha", text: `t${i}` }));
  assert.equal(run(mesa(), op("SAFETY_LINES_SET", GM, { lines: many })).safety.lines.length, 20);
});

test("MVP-29 pausa: jogador não pausa; pausada, só a carta X passa; o Mestre retoma", () => {
  assert.equal(run(mesa(), op("SAFETY_PAUSE_SET", P1, { paused: true })).safety.paused, false);
  const p = run(mesa(), op("SAFETY_PAUSE_SET", GM, { paused: true }));
  assert.equal(p.safety.paused, true);
  const talk = op("CHRONICLE_APPEND", P1, { speaker: "P1", text: "oi" });
  assert.equal(run(p, talk).chronicle.length, 0);
  assert.equal(run(p, op("SAFETY_XCARD", P1)).safety.xCard.count, 1);
  assert.equal(run(p, op("SAFETY_PAUSE_SET", GM, { paused: false })).safety.paused, false);
});

test("MVP-29 silenciar: o jogador silenciado não escreve na crônica, mas o resto segue; reverte", () => {
  const m = run(mesa(), op("SAFETY_MUTE_SET", GM, { routeId: P1, muted: true }));
  assert.deepEqual(m.safety.muted, [P1]);
  assert.equal(run(m, op("CHRONICLE_APPEND", P1, { speaker: "P1", text: "x" })).chronicle.length, 0);
  assert.equal(run(m, op("CHRONICLE_APPEND", P2, { speaker: "P2", text: "x" })).chronicle.length, 1);
  assert.deepEqual(run(m, op("SAFETY_MUTE_SET", GM, { routeId: P1, muted: false })).safety.muted, []);
  assert.deepEqual(run(mesa(), op("SAFETY_MUTE_SET", P2, { routeId: P1, muted: true })).safety.muted, []);
});

test("MVP-29 silenciar: também bloqueia nota e ação de ficha (texto livre), não só a crônica", () => {
  const m = run(mesa(), op("SAFETY_MUTE_SET", GM, { routeId: P1, muted: true }));
  const nota = op("NOTE_UPSERT", P1, { note: { id: "n1", title: "t", markdown: "texto", visibility: "player_private", ownerRouteId: P1 } });
  assert.equal(Object.keys(run(m, nota).notesById).length, 0);
  assert.equal(Object.keys(run(mesa(), nota).notesById).length > 0, true, "controle: sem silenciar a nota entra");
});

test("MVP-29 expulsar: nada do expulso é aceito, nem a carta X; o Mestre não se expulsa", () => {
  const e = run(mesa(), op("SAFETY_EXPEL", GM, { routeId: P1 }));
  assert.deepEqual(e.safety.expelled, [P1]);
  assert.equal(run(e, op("CHRONICLE_APPEND", P1, { speaker: "P1", text: "x" })).chronicle.length, 0);
  assert.equal(run(e, op("SAFETY_XCARD", P1)).safety.xCard.count, 0);
  assert.deepEqual(run(mesa(), op("SAFETY_EXPEL", GM, { routeId: GM })).safety.expelled, []);
  assert.deepEqual(run(mesa(), op("SAFETY_EXPEL", P2, { routeId: P1 })).safety.expelled, []);
});

test("Zero-Spoiler: as ops de segurança seguem pela lista branca e o filtro não deixa passar op desconhecida", () => {
  for (const t of ["SAFETY_LINES_SET", "SAFETY_PAUSE_SET", "SAFETY_MUTE_SET", "SAFETY_EXPEL"]) {
    const o = op(t, GM, {});
    assert.equal(filterOpForPlayer(mesa(), o, P1), o);
  }
  assert.deepEqual(filterOpForPlayer(mesa(), op("SAFETY_OUTRA", GM), P1), { refreshSnapshot: true });
});

test("a11y: carta X e denúncia são botões rotulados; a barra mostra linhas, véus, pausa e aviso da carta X", () => {
  const campaign = run(mesa(), op("SAFETY_LINES_SET", GM, { lines: [{ kind: "linha", text: "A <b>" }] }), op("SAFETY_PAUSE_SET", GM, { paused: true }), op("SAFETY_XCARD", P1));
  const html = renderSafetyBar({ campaignDoc: campaign, viewerRole: "player" }, { adolescente: false });
  assert.match(html, /data-dungeon="safety-xcard"[^>]*aria-label="[^"]+"/);
  assert.match(html, /data-dungeon="safety-report"[^>]*aria-label="[^"]+"/);
  assert.match(html, /Mesa em pausa/);
  assert.match(html, /Alguém pediu uma pausa/);
  assert.doesNotMatch(html, /\d+\s*x|anônim|ninguém sabe|conversem/i);
  assert.match(html, /A &lt;b&gt;/);
  assert.ok(!html.includes(P1));
  assert.doesNotMatch(html, /ninguém sabe quem/i);
});

test("painel do Mestre: expulsar tira da mesa e fecha a porta, sem prometer isolamento", () => {
  const html = renderSafetyGmPanel({ campaignDoc: mesa(), viewerRole: "gm", joinMode: "local", syncPeer: { getPeerNames: () => ({ [P1]: "Ana" }) } });
  assert.match(html, /Expulsar tira a pessoa da mesa\. Daqui em diante, quem tentar entrar precisa da sua aprovação\./);
  assert.doesNotMatch(html, /outra conta pode tentar entrar de novo/, "o texto antigo prometia menos do que a mesa faz agora");
  assert.match(html, /abas do mesmo navegador/, "o limite do transporte local segue dito");
  assert.doesNotMatch(html, /isolad|totalmente seguro/i);
});

test("denúncia na mesa: o texto de confirmação não sugere que alguém recebeu", async () => {
  const { renderMesaReportDoneHtml } = await import("../client/js/dungeon/mesa-report.js");
  const html = renderMesaReportDoneHtml({ grave: false, channels: [] });
  assert.match(html, /ninguém a recebeu/i);
  assert.match(html, /não fez nada de errado/i);
});

test("painel do Mestre: linhas, pausa, silenciar e expulsar por jogador; nunca montado para jogador", () => {
  const state = { campaignDoc: mesa(), viewerRole: "gm", joinMode: "local", syncPeer: { getPeerNames: () => ({ [P1]: "Ana" }) } };
  const html = renderSafetyGmPanel(state);
  assert.match(html, /data-dungeon="safety-lines-form"/);
  assert.match(html, /data-dungeon="safety-pause"/);
  assert.match(html, new RegExp(`data-dungeon="safety-mute"[^>]*data-route-id="${P1}"`));
  assert.match(html, new RegExp(`data-dungeon="safety-expel"[^>]*data-route-id="${P1}"`));
  assert.equal(renderSafetyGmPanel({ ...state, joinMode: "p2p_player", viewerRole: "player" }), "");
});

test("denúncia na mesa: motivo comum é salvo no fluxo de denúncias e entregue; sem faixa etária no registro", () => {
  const saved = [];
  const delivered = [];
  const out = fileMesaReport({ tableId: "mesa-seg", targetRoute: P1, reason: "assedio", detail: "x" }, { save: (r) => saved.push(r), deliver: (r) => delivered.push(r) });
  assert.equal(saved.length, 1);
  assert.equal(delivered.length, 1);
  assert.equal(out.grave, false);
  assert.equal(saved[0].postId, "mesa:mesa-seg");
  assert.ok(!/13-17|tier|faixa/i.test(JSON.stringify(saved[0])));
});

test("denúncia na mesa: motivo 'criança' vai aos canais oficiais e fica fora do fluxo comunitário", () => {
  const delivered = [];
  const out = fileMesaReport({ tableId: "mesa-seg", targetRoute: P1, reason: "crianca" }, { save: () => {}, deliver: (r) => delivered.push(r) });
  assert.equal(out.grave, true);
  assert.equal(delivered.length, 0);
  assert.deepEqual(out.channels, [...OFFICIAL_CHANNELS_PT]);
});

test("denúncia na mesa: sem motivo válido recusa com mensagem", () => {
  assert.throws(() => fileMesaReport({ tableId: "m", targetRoute: P1, reason: "" }, { save() {}, deliver() {} }), /motivo/i);
});

test("B10: o silenciado e o expulso veem uma frase neutra, não um vazio", () => {
  const camp = run(mesa(), op("SAFETY_MUTE_SET", GM, { routeId: P1, muted: true }), op("SAFETY_EXPEL", GM, { routeId: P2 }));
  assert.match(renderSafetyBar({ campaignDoc: camp, viewerRole: "player", vttKeypair: { routeId: P1 } }), /pausou sua fala por enquanto/);
  assert.match(renderSafetyBar({ campaignDoc: camp, viewerRole: "player", vttKeypair: { routeId: P2 } }), /Você saiu desta mesa/);
});

test("B11: linhas e véus em dois campos rotulados, sem prefixo de teclado", () => {
  const html = renderSafetyGmPanel({ campaignDoc: mesa(), viewerRole: "gm", joinMode: "local" });
  assert.match(html, /name="linhas"/);
  assert.match(html, /name="veus"/);
  assert.match(html, /O que não pode aparecer na mesa/);
  assert.match(html, /O que pode existir, mas fora de cena/);
});

test("a11y: motivo da denúncia em linha de 44 px com rótulo clicável; erro com role=alert e ícone", async () => {
  const { renderMesaReportFormHtml, renderMesaReportErrorHtml } = await import("../client/js/dungeon/mesa-report.js");
  const form = renderMesaReportFormHtml();
  assert.equal((form.match(/<label class="report-reason sv-report-reason"><input type="radio"/g) || []).length, 8);
  const err = renderMesaReportErrorHtml("Escolha um motivo.");
  assert.match(err, /role="alert"/);
  assert.match(err, /aria-hidden="true"/);
  const css = (await import("node:fs")).readFileSync(new URL("../client/css/sv-mesa-visual.css", import.meta.url), "utf8");
  assert.match(css, /\.sv-report-error\s*\{[^}]*color:\s*var\(--sa-error/);
  assert.match(css, /\.sv-report-reason\s*\{[^}]*min-height:\s*44px/);
});

test("âncora estável para o botão flutuante: a barra tem id e o botão tem data-dungeon", () => {
  const html = renderSafetyBar({ campaignDoc: mesa(), viewerRole: "player" });
  assert.match(html, /id="mesa-seguranca"/);
  assert.match(html, /data-dungeon="safety-report"/);
});
