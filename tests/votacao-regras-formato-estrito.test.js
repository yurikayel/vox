/**
 * @file Votação: as regras de proposta e convocação só entram em formato que a apuração lê igual à trava.
 *
 * - Números de regra (abertura, prazo, quórum, início, fim) só como inteiro finito `>= 0` ou dígitos; `NaN`,
 *   `Infinity`, texto, fração e lista são recusados na entrada, pela malha e pela memória central.
 * - Pauta e ritual só como texto.
 * - A trava compara os valores da ata (início, fim, quórum, pauta) sem perder `Infinity` e `-Infinity`, e numa
 *   assembleia sem pauta o título, que vira o item único, também fica travado.
 * - Propostas e convocações feitas pelo app seguem entrando, sendo apuradas e aceitando edição de texto.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import * as peers from "../client/js/peers.js";
import * as cacheNode from "../client/js/cache-node.js";
import * as gov from "../client/js/governance.js";
import { buildAssemblyBundleFromPosts } from "../client/js/assembly-minutes.js";
import { buildAssemblyConvocacao } from "../client/js/assembly-convocacao.js";
import { buildAviso } from "../client/js/aviso.js";
import { hydratePosts } from "../client/js/central-memory-hydrate.js";
import { person } from "./signer.js";

const AGORA = Date.now();
let seq = 0;
const uid = (prefixo) => `${prefixo}_${AGORA}_fmt${++seq}`;
const HORA = 3_600_000;

/** Liga a malha com o armazenamento limpo. */
function ligaMalha() {
  localStorage.clear();
  peers.savePeerSettings({ enabled: true, dailyCapMb: 50, wifiOnly: false });
}

/**
 * Entrega uma mensagem como se viesse de um par.
 * @param {object} msg Mensagem da malha.
 * @returns {Promise<void>}
 */
async function entrega(msg) {
  await peers.handleVoxMessage(msg, () => {}, "rtc");
}

/**
 * Versão editada do item guardado, como o app monta: mesmo `ts`, `editedAt` novo.
 * @param {string} id Id do item guardado.
 * @param {object} mudancas Campos trocados.
 * @returns {Promise<object>} Corpo sem assinatura.
 */
async function editado(id, mudancas) {
  const { sig: _sig, pubKey: _pubKey, sigv: _sigv, ...resto } = await cacheNode.getLocalPost(id);
  return { ...resto, ...mudancas, ts: resto.ts, editedAt: Date.now() + ++seq };
}

/**
 * Convocação de assembleia mínima.
 * @param {string} id Id.
 * @param {object} [extra] Campos a mais.
 * @returns {object}
 */
const convocacao = (id, extra = {}) => ({
  id, type: "topic", avisoKind: "convocacao", communityId: "c1", title: "Assembleia", body: "b",
  eventAt: AGORA - 3 * HORA, assemblyAgenda: "Item", assemblyQuorumMin: 2, ts: AGORA - 4 * HORA, ...extra,
});

/**
 * Proposta de governança mínima.
 * @param {string} id Id.
 * @param {object} [extra] Campos a mais.
 * @returns {object}
 */
const proposta = (id, extra = {}) => ({
  id, type: "governance-proposal", communityId: "c1", title: "t", body: "b",
  createdAt: AGORA - 60_000, closesAt: AGORA + 86_400_000, minQuorum: 2, ts: AGORA - 60_000, ...extra,
});

const bundle = async (id) => buildAssemblyBundleFromPosts({ convocacao: await cacheNode.getLocalPost(id) });

/**
 * Publica pela malha e diz se entrou.
 * @param {{sign: Function}} autora Quem assina.
 * @param {object} item Corpo.
 * @returns {Promise<boolean>}
 */
async function entra(autora, item) {
  await entrega({ type: "GOSSIP", item: await autora.sign(item) });
  return Boolean(await cacheNode.getLocalPost(item.id));
}

test("A1: convocação com fim 'x' não entra, e a edição de fim ausente para 'x' não reabre a votação", async () => {
  ligaMalha();
  const a = await person();
  assert.equal(await entra(a, convocacao(uid("asm"), { assemblyClosesAt: "x" })), false, "fim 'x' entrou");
  const id = uid("asm");
  await entra(a, convocacao(id));
  const antes = await bundle(id);
  await entrega({ type: "GOSSIP_UPDATE", item: await a.sign(await editado(id, { assemblyClosesAt: "x" })) });
  assert.equal((await bundle(id)).closedAt, antes.closedAt);
  await hydratePosts([await a.sign(await editado(id, { assemblyClosesAt: "x" }))]);
  assert.equal((await bundle(id)).closedAt, antes.closedAt);
});

test("A2: fim Infinity não entra, e uma convocação já guardada com Infinity não vira -Infinity", async () => {
  ligaMalha();
  const a = await person();
  assert.equal(await entra(a, convocacao(uid("asm"), { assemblyClosesAt: "Infinity" })), false, "fim Infinity entrou");
  assert.equal(await entra(a, convocacao(uid("asm"), { assemblyClosesAt: Infinity })), false, "fim Infinity numérico entrou");
  const id = uid("asm");
  await cacheNode.saveLocalPost(await a.sign(convocacao(id, { assemblyClosesAt: "Infinity" })));
  await entrega({ type: "GOSSIP_UPDATE", item: await a.sign(await editado(id, { assemblyClosesAt: "-Infinity" })) });
  assert.equal((await cacheNode.getLocalPost(id)).assemblyClosesAt, "Infinity");
});

test("A3: quórum Infinity não entra, e um já guardado com Infinity não vira -Infinity", async () => {
  ligaMalha();
  const a = await person();
  const semQuorumDaAssembleia = (id, quorumMin) => {
    const c = convocacao(id, { quorumMin });
    delete c.assemblyQuorumMin;
    return c;
  };
  assert.equal(await entra(a, semQuorumDaAssembleia(uid("asm"), "Infinity")), false, "quórum Infinity entrou");
  assert.equal(await entra(a, proposta(uid("prop"), { minQuorum: Number.NaN })), false, "quórum NaN da proposta entrou");
  const id = uid("asm");
  await cacheNode.saveLocalPost(await a.sign(semQuorumDaAssembleia(id, "Infinity")));
  await hydratePosts([await a.sign(await editado(id, { quorumMin: "-Infinity" }))]);
  assert.equal((await cacheNode.getLocalPost(id)).quorumMin, "Infinity");
});

test("A4: pauta em lista não entra, e uma já guardada em lista não troca de itens", async () => {
  ligaMalha();
  const a = await person();
  assert.equal(await entra(a, convocacao(uid("asm"), { assemblyAgenda: [{ title: "Aprovar orçamento" }] })), false, "pauta em lista entrou");
  const id = uid("asm");
  await cacheNode.saveLocalPost(await a.sign(convocacao(id, { assemblyAgenda: [{ title: "Aprovar orçamento" }] })));
  const antes = await bundle(id);
  await entrega({ type: "GOSSIP_UPDATE", item: await a.sign(await editado(id, { assemblyAgenda: [{ id: "outra", title: "Expulsar fulana" }] })) });
  assert.deepEqual((await bundle(id)).agenda, antes.agenda);
});

test("A5: assembleia só com ritual tem o título como pauta, e o título não muda", async () => {
  ligaMalha();
  const a = await person();
  const id = uid("asm");
  const c = convocacao(id, { ritualRule: "monthly", title: "Aprovar orçamento" });
  delete c.assemblyAgenda;
  await entra(a, c);
  const antes = await bundle(id);
  await entrega({ type: "GOSSIP_UPDATE", item: await a.sign(await editado(id, { title: "Expulsar fulana" })) });
  await hydratePosts([await a.sign(await editado(id, { title: "Expulsar fulana" }))]);
  assert.deepEqual((await bundle(id)).agenda, antes.agenda);
});

test("A1–A3: número de regra negativo, fracionário, texto ou lista não entra na proposta", async () => {
  ligaMalha();
  const a = await person();
  const recusados = { negativo: -5, fracao: 1.5, texto: "1e3", lista: [AGORA], booleano: true };
  for (const [nome, valor] of Object.entries(recusados)) {
    assert.equal(await entra(a, proposta(uid("prop"), { closesAt: valor })), false, `prazo ${nome} entrou`);
  }
  assert.equal(await entra(a, proposta(uid("prop"), { createdAt: Infinity })), false, "abertura Infinity entrou");
  assert.equal(await entra(a, proposta(uid("prop"), { closesAt: String(AGORA + 86_400_000) })), false, "prazo da proposta em texto entrou");
  assert.equal(await entra(a, convocacao(uid("asm"), { assemblyClosesAt: "1".repeat(16) })), false, "16 dígitos entraram");
  assert.equal(await entra(a, convocacao(uid("asm"), { ritualRule: ["monthly"] })), false, "ritual em lista entrou");
});

test("dígitos em texto seguem entrando e a edição equivalente só de texto passa", async () => {
  ligaMalha();
  const a = await person();
  const id = uid("asm");
  assert.equal(await entra(a, convocacao(id, { assemblyClosesAt: String(AGORA + HORA), quorumMin: "3" })), true);
  await entrega({ type: "GOSSIP_UPDATE", item: await a.sign(await editado(id, { assemblyClosesAt: AGORA + HORA, body: "novo" })) });
  assert.equal((await cacheNode.getLocalPost(id)).body, "novo");
});

test("fluxo completo: proposta do app é apurada e editada; convocações do aviso e da assembleia entram e editam", async () => {
  ligaMalha();
  const [a, m1, m2] = [await person(), await person(), await person()];
  const now = AGORA - 120_000;
  const regras = gov.validateVotingRules({ now, members: 3 });
  const adesoes = [];
  for (const p of [a, m1, m2]) {
    const it = await p.sign({ id: `mem_c1_${p.routeId}`, type: "membership", communityId: "c1", joinedAt: now - 60_000, ts: now - 60_000 });
    await entrega({ type: "GOSSIP", item: it });
    adesoes.push(it);
  }
  const id = uid("prop");
  const corpoProposta = { id, type: "governance-proposal", communityId: "c1", title: "t", body: "b", diffText: "", owner: a.routeId, createdAt: now, closesAt: now + regras.durationMs, minQuorum: regras.minQuorum, state: "open", ts: now };
  assert.equal(await entra(a, corpoProposta), true, "proposta do app recusada");
  const votos = [];
  for (const [p, escolha] of [[a, "yes"], [m1, "yes"], [m2, "no"]]) {
    const v = await p.sign({ id: `vote_${id}_${p.routeId}`, type: "vote", proposalId: id, communityId: "c1", choice: escolha, ts: now + 1000 });
    await entrega({ type: "GOSSIP", item: v });
    votos.push(v);
  }
  const apuracao = gov.computeTally({ proposal: await cacheNode.getLocalPost(id), votes: votos, memberships: adesoes, now: now + regras.durationMs + 1 });
  assert.equal(apuracao.yes, 2);
  assert.equal(apuracao.state, "merged");
  await entrega({ type: "GOSSIP_UPDATE", item: await a.sign(await editado(id, { title: "editado" })) });
  assert.equal((await cacheNode.getLocalPost(id)).title, "editado");
  const doAviso = { id: uid("aviso"), ...buildAviso({ communityId: "c1", avisoKind: "convocacao", title: "Reunião do bairro", body: "x", eventAt: AGORA + 86_400_000, quorumMin: "" }, now) };
  const daAssembleia = { id: uid("asm"), ...buildAssemblyConvocacao({ communityId: "c1", title: "Assembleia geral", assemblyAgenda: "Item 1\nItem 2", eventAt: AGORA + 86_400_000, quorumMin: "3", ritualRule: "monthly" }, now) };
  assert.equal(await entra(a, doAviso), true, "convocação do aviso recusada");
  assert.equal(await entra(a, daAssembleia), true, "convocação da assembleia recusada");
  await entrega({ type: "GOSSIP_UPDATE", item: await a.sign(await editado(daAssembleia.id, { title: "Assembleia geral 2" })) });
  assert.equal((await cacheNode.getLocalPost(daAssembleia.id)).title, "Assembleia geral 2");
  await hydratePosts([await a.sign(await editado(doAviso.id, { title: "Reunião do bairro 2" }))]);
  assert.equal((await cacheNode.getLocalPost(doAviso.id)).title, "Reunião do bairro 2");
});

test("a trava calcula início, fim, quórum e pauta da convocação como a ata", async () => {
  const { effectiveLockedRules } = await import("../client/js/vote-locked-rules.js");
  const casos = [
    convocacao("c-a"),
    convocacao("c-b", { assemblyAgenda: "- Item 1\n2) Item 2\n\n", assemblyClosesAt: String(AGORA), quorumMin: "4" }),
    { ...convocacao("c-c", { ritualRule: "monthly", title: "  Orçamento  " }), assemblyAgenda: undefined },
    { ...convocacao("c-d", { ritualRule: "monthly", title: "" }), assemblyAgenda: "-" },
    convocacao("c-e", { assemblyClosesAt: AGORA - 10 * HORA, assemblyQuorumMin: 0, quorumMin: 3 }),
  ];
  for (const c of casos) {
    const ata = buildAssemblyBundleFromPosts({ convocacao: c });
    const trava = effectiveLockedRules(c);
    assert.deepEqual(
      { eventAt: trava.eventAt, closesAt: trava.closesAt, quorum: trava.quorum, agenda: trava.agenda },
      { eventAt: ata.convenedAt, closesAt: ata.closedAt, quorum: ata.quorumMin, agenda: ata.agenda.map((item) => item.title) },
      c.id,
    );
  }
});
