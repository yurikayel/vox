/**
 * @file Quem conta na assembleia: só voto, bloqueio e presença de quem é (ou era, ao assinar) da comunidade, no painel e
 * na ata; a última resposta de cada pessoa vale para o mínimo de presença; a cédula nasce sem escolha; a convocação
 * recusa mínimo 0 e data passada.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import * as localAccount from "../client/js/identity/index.js";
import * as cacheNode from "../client/js/cache-node.js";
import { buildAssemblyBundleFromPosts, tallyAssemblyClient } from "../client/js/assembly-minutes.js";
import { buildAssemblyConvocacao } from "../client/js/assembly-convocacao.js";
import { renderAssemblyPanel } from "../client/js/render/assembly-panel.js";
import { bindAssemblyPanelHost, exportAssemblyMinutes, exportAssemblyPresence, loadAssemblyContext } from "../client/js/app/assembly-ui.js";
import { waitUntil } from "./helpers/wait-until.js";

const MIN = 60_000;
const HORA = 60 * MIN;
const T0 = Date.UTC(2026, 10, 15, 14, 0, 0);
const COMM = "vila-membros";
const DONA = "vx_dona";
const META = { owner: DONA, moderators: [] };

/** Convocação de pauta única da dona, de T0 a T0 + 2 h. */
const convocacao = (o = {}) => ({
  id: "asm1", type: "topic", avisoKind: "convocacao", communityId: COMM, author: DONA, title: "Assembleia da vila",
  assemblyAgenda: "Reforma da quadra", eventAt: T0, assemblyClosesAt: T0 + 2 * HORA, assemblyQuorumMin: 1, ts: T0 - HORA, sig: "s", ...o,
});
const voto = (author, choice, ts = T0 + MIN, extra = {}) => ({
  id: `v_${author}_${ts}`, type: "vote", communityId: COMM, assemblyId: "asm1", agendaId: "pauta-1", author, choice, ts, sig: `sv_${author}_${ts}`, ...extra,
});
const presenca = (author, ts = T0 + MIN) => ({ id: `p_${author}`, type: "assembly-presence", communityId: COMM, assemblyId: "asm1", author, present: true, ts, sig: `sp_${author}` });
const resposta = (author, choice, ts) => ({ id: `r_${author}_${ts}`, type: "aviso-resposta", communityId: COMM, avisoId: "asm1", author, choice, ts, sig: `sr_${author}_${ts}` });
const entrada = (author, joinedAt = T0 - 48 * HORA) => ({ id: `mem_${COMM}_${author}`, type: "membership", communityId: COMM, author, joinedAt, ts: joinedAt, sig: "s" });
const saida = (author, leftAt) => ({ id: `mem_leave_${COMM}_${author}`, type: "membership_leave", communityId: COMM, author, leftAt, ts: leftAt, sig: "s" });

/** Guarda os posts e apura os dois lados: o painel e a ata exportada a partir do mesmo contexto. */
async function apurar(posts) {
  await cacheNode.clearLocalPosts();
  for (const post of posts) await cacheNode.saveLocalPost(post);
  const ctx = await loadAssemblyContext(COMM, META, T0 + HORA);
  const [item] = ctx.items;
  const { responses, presences, votes } = ctx;
  const { tally: ata } = await exportAssemblyMinutes({ convocacao: item.convocacao, responses, presences, votes, format: "json", download: false });
  return { ctx, item, painel: item.voteSummary, ata };
}

test("assembleia: voto e bloqueio de quem não é da comunidade não contam no painel nem na ata", async () => {
  const { painel, ata } = await apurar([
    convocacao(), entrada("vx_ana"), presenca("vx_ana"), voto("vx_ana", "yes"),
    voto("vx_fora", "no"), voto("vx_fora2", "block", T0 + MIN, { blockReason: "Não quero" }),
  ]);
  const esperado = { yes: 1, no: 0, abstain: 0, block: 0, total: 1 };
  assert.deepEqual(painel.items[0].counts, esperado);
  assert.equal(painel.overallDecisionStatus, "approved");
  assert.deepEqual(ata.agenda[0].counts, esperado);
  assert.equal(ata.decisionStatus, "approved");
});

test("assembleia: presença e 'vou' de fora não completam o mínimo, no painel, na ata e na lista exportada", async () => {
  const { ctx, item, painel, ata } = await apurar([
    convocacao({ assemblyQuorumMin: 2 }), entrada("vx_ana"), presenca("vx_ana"), voto("vx_ana", "yes"),
    presenca("vx_fora"), resposta("vx_fora2", "vou", T0),
  ]);
  assert.equal(painel.overallDecisionStatus, "no_quorum");
  assert.equal(ata.attendanceCount, 1);
  assert.equal(ata.decisionStatus, "no_quorum");
  assert.equal(item.presence.uniqueCount, 1);
  const { data } = await exportAssemblyPresence({ convocacao: item.convocacao, presences: ctx.presences, download: false });
  assert.deepEqual(data.entries.map((e) => e.pubkey), ["vx_ana"]);
});

test("assembleia: quem votou como membro e saiu depois continua contando; quem já tinha saído não", async () => {
  const { painel, ata } = await apurar([
    convocacao(), presenca(DONA),
    entrada("vx_ana"), voto("vx_ana", "yes", T0 + MIN), saida("vx_ana", T0 + 30 * MIN),
    entrada("vx_beto"), saida("vx_beto", T0 - HORA), voto("vx_beto", "no", T0 + MIN),
  ]);
  assert.deepEqual([painel.items[0].counts.yes, painel.items[0].counts.no], [1, 0]);
  assert.deepEqual([ata.agenda[0].counts.yes, ata.agenda[0].counts.no], [1, 0]);
});

test("mínimo de presença: quem disse 'vou' e depois 'não vou' ou 'talvez' deixa de contar, no painel e na ata", async () => {
  for (const mudou of ["nao-vou", "talvez"]) {
    const { painel, ata } = await apurar([
      convocacao({ assemblyQuorumMin: 2 }), entrada("vx_ana"), entrada("vx_beto"), voto("vx_ana", "yes"),
      resposta("vx_ana", "vou", T0 - 3 * MIN), resposta("vx_beto", mudou, T0 - MIN), resposta("vx_beto", "vou", T0 - 2 * MIN),
    ]);
    assert.equal(painel.overallDecisionStatus, "no_quorum", mudou);
    assert.equal(ata.attendanceCount, 1, mudou);
  }
});

test("mínimo de presença: quem volta atrás para 'vou' conta, e o check-in vale mesmo com um 'não vou' antes", async () => {
  const { painel, ata } = await apurar([
    convocacao({ assemblyQuorumMin: 2 }), entrada("vx_ana"), entrada("vx_beto"), voto("vx_ana", "yes"),
    resposta("vx_ana", "nao-vou", T0 - 3 * MIN), resposta("vx_ana", "vou", T0 - 2 * MIN),
    resposta("vx_beto", "nao-vou", T0 - MIN), presenca("vx_beto"),
  ]);
  assert.equal(painel.overallDecisionStatus, "approved");
  assert.equal(ata.attendanceCount, 2);
});

test("ata: respostas no mesmo instante dão o mesmo resultado em qualquer ordem (vale a maior assinatura)", async () => {
  const vou = { ...resposta("vx_ana", "vou", T0), sig: "aaa" };
  const naoVou = { ...resposta("vx_ana", "nao-vou", T0), sig: "zzz" };
  for (const responses of [[vou, naoVou], [naoVou, vou]]) {
    const ata = await tallyAssemblyClient(buildAssemblyBundleFromPosts({ convocacao: convocacao(), responses }));
    assert.equal(ata.attendanceCount, 0);
  }
});

/** Painel com um item de pauta aberto à votação. */
const painelHtml = (myVote, canRespond = true) => renderAssemblyPanel({
  communityId: COMM, canRespond, now: T0,
  items: [{
    convocacao: convocacao(), votingOpen: true,
    voteSummary: { totalVotes: 0, items: [{ id: "pauta-1", title: "Reforma", counts: { yes: 0, no: 0, abstain: 0, block: 0, total: 0 }, blockReasons: [], myVote }] },
  }],
});
const marcadas = (html) => [...html.matchAll(/<option value="([^"]*)" selected>/g)].map((m) => m[1]);

test("cédula: sem voto anterior nenhuma escolha vem marcada; com voto, vem a dele", () => {
  const nova = painelHtml(null);
  assert.deepEqual(marcadas(nova), [""]);
  assert.match(nova, /<option value="" selected>Escolha seu voto<\/option>/);
  const refeita = painelHtml({ choice: "no", blockReason: "" });
  assert.deepEqual(marcadas(refeita), ["no"]);
  assert.doesNotMatch(refeita, /Escolha seu voto/);
});

test("cédula: quem não participa da comunidade não recebe formulário e lê o motivo", () => {
  const html = painelHtml(null, false);
  assert.doesNotMatch(html, /data-assembly-form="vote"/);
  assert.match(html, /Só quem participa da comunidade vota/);
});

/** Envia a cédula pelo host real do painel e devolve o texto do erro. */
async function enviarCedula(fields) {
  let submit = null;
  const slot = { dataset: {}, innerHTML: "" };
  const main = { dataset: {}, querySelector: () => null, addEventListener: (ev, fn) => { if (ev === "submit") submit = fn; } };
  const errorEl = { textContent: "", hidden: true };
  const form = {
    dataset: { assemblyId: "asm1", agendaId: "pauta-1" },
    querySelector: () => errorEl,
    closest: (sel) => ({ '[data-assembly-form="vote"]': form, "[data-assembly-slot]": slot })[sel] ?? null,
  };
  const original = globalThis.FormData;
  globalThis.FormData = class { get(k) { return fields[k] ?? null; } };
  try {
    bindAssemblyPanelHost(main, { communityId: COMM, meta: META });
    submit({ target: form, preventDefault() {} });
    await waitUntil(() => errorEl.hidden === false);
    return errorEl.textContent;
  } finally {
    globalThis.FormData = original;
  }
}

test("cédula: enviar sem escolher, ou sem participar, mostra o erro e não grava voto", async () => {
  await localAccount.ensureLocalAccount();
  const eu = await localAccount.getRouteId();
  const aberta = convocacao({ eventAt: Date.now(), assemblyClosesAt: Date.now() + HORA });
  await cacheNode.clearLocalPosts();
  await cacheNode.saveLocalPost(aberta);
  assert.match(await enviarCedula({ choice: "yes" }), /Só quem participa da comunidade/);
  await cacheNode.saveLocalPost(entrada(eu));
  assert.equal(await enviarCedula({ choice: "" }), "Escolha uma opção antes de assinar o voto.");
  assert.deepEqual(await cacheNode.getLocalPosts({ type: "vote", communityId: COMM }), []);
});

const rascunho = (o = {}) => ({ communityId: COMM, title: "Assembleia da vila", assemblyAgenda: "Reforma", eventAt: T0 + HORA, quorumMin: 2, ...o });

test("convocação: recusa mínimo menor que 1 e aceita 1", () => {
  for (const quorumMin of [0, "0", -1, 1.5]) {
    assert.throws(() => buildAssemblyConvocacao(rascunho({ quorumMin }), T0), /mínimo de pessoas/, String(quorumMin));
  }
  assert.equal(buildAssemblyConvocacao(rascunho({ quorumMin: "1" }), T0).assemblyQuorumMin, 1);
  assert.match(renderAssemblyPanel({ communityId: COMM, isMod: true }), /name="quorumMin" type="number" min="1"/);
});

test("convocação: recusa data e prazo de votação passados; o minuto atual ainda vale", () => {
  const agora = T0 + 30_000; // o campo de data não tem segundos: quem marca "agora" manda T0
  assert.throws(() => buildAssemblyConvocacao(rascunho({ eventAt: T0 - MIN }), agora), /já passou/);
  assert.throws(() => buildAssemblyConvocacao(rascunho({ assemblyClosesAt: T0 - MIN }), agora), /já passou/);
  assert.equal(buildAssemblyConvocacao(rascunho({ eventAt: T0 }), agora).eventAt, T0);
});
