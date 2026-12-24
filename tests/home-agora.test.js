/**
 * @file Faixa "Agora" da Ágora: só para quem já entrou, só em "Para você", diz o que pede atenção (votos, mensagens,
 * novidades) ou convida a entrar numa comunidade, e some quando não há nada a dizer.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { prepareHomeAgora } from "../client/js/app/home-agora.js";
import { renderFeed } from "../client/js/render/feed-chrome.js";
import { HOME_AGORA_ID, buildAgoraItems, renderAgoraHtml } from "../client/js/render/home-agora.js";

const counts = (extra = {}) => ({ openVotes: 0, unreadDms: 0, communityNews: 0, communities: 2, ...extra });

test("agora - itens saem na ordem votar, mensagens, novidades, e no singular quando é 1", () => {
  const items = buildAgoraItems(counts({ openVotes: 2, unreadDms: 1, communityNews: 5 }));
  assert.deepEqual(items.map((i) => i.key), ["vote", "dm", "news"]);
  assert.equal(items[0].text, "2 votações abertas esperando seu voto");
  assert.equal(items[1].text, "1 mensagem nova");
  assert.deepEqual(items.map((i) => i.href), ["#/vote", "#/dm", "#/communities"]);
});

test("agora - sem comunidade nenhuma, convida a ver as comunidades; nunca passa de 3 itens", () => {
  assert.deepEqual(buildAgoraItems(counts({ communities: 0 })).map((i) => i.key), ["join"]);
  const cheio = buildAgoraItems(counts({ openVotes: 1, unreadDms: 1, communityNews: 1, communities: 0 }));
  assert.equal(cheio.length, 3);
  assert.ok(!cheio.some((i) => i.key === "join"));
});

test("agora - sem nada a dizer não desenha nada (nada de '0 pendências')", () => {
  assert.deepEqual(buildAgoraItems(counts()), []);
  assert.equal(renderAgoraHtml([]), "");
  assert.equal(renderAgoraHtml(null), "");
});

test("agora - o HTML é uma navegação com nome, links internos e sem rede externa", () => {
  const html = renderAgoraHtml(buildAgoraItems(counts({ openVotes: 1 })));
  assert.match(html, new RegExp(`id="${HOME_AGORA_ID}"`));
  assert.match(html, /<nav [^>]*aria-label="[^"]+"/);
  assert.match(html, /href="#\/vote"/);
  assert.doesNotMatch(html, /https?:\/\//);
});

test("agora - visitante, outra aba ou sem conta ativa não recebem a faixa e nem leem o aparelho", async () => {
  let reads = 0;
  const readCounts = async () => (reads++, counts({ openVotes: 3 }));
  assert.equal(await prepareHomeAgora({ user: "vx_a", hasEntered: () => false, readCounts }), null);
  assert.equal(await prepareHomeAgora({ user: "vx_a", activeFeed: "civic", hasEntered: () => true, readCounts }), null);
  assert.equal(await prepareHomeAgora({ user: "", hasEntered: () => true, readCounts }), null);
  assert.equal(reads, 0);
});

test("agora - quem entrou recebe a faixa com os números lidos; sem pendência ou com falha de leitura, nada", async () => {
  const ok = await prepareHomeAgora({ user: "vx_a", hasEntered: () => true, readCounts: async () => counts({ unreadDms: 4 }) });
  assert.match(ok.html, /4 mensagens novas/);
  assert.equal(await prepareHomeAgora({ user: "vx_a", hasEntered: () => true, readCounts: async () => counts() }), null);
  assert.equal(await prepareHomeAgora({ user: "vx_a", hasEntered: () => true, readCounts: async () => { throw new Error("db"); } }), null);
});

test("agora - a Ágora desenha a faixa acima das abas e nada quando não vem faixa", () => {
  const withBar = { innerHTML: "" };
  renderFeed(withBar, [], { activeFeed: "for-you", agoraHtml: renderAgoraHtml(buildAgoraItems(counts({ openVotes: 1 }))) });
  assert.ok(withBar.innerHTML.indexOf(HOME_AGORA_ID) > -1);
  assert.ok(withBar.innerHTML.indexOf(HOME_AGORA_ID) < withBar.innerHTML.indexOf('aria-label="Feeds"'));
  const without = { innerHTML: "" };
  renderFeed(without, [], { activeFeed: "for-you" });
  assert.ok(!without.innerHTML.includes(HOME_AGORA_ID));
});
