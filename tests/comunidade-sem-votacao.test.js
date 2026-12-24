/**
 * @file A página da comunidade não puxa a tela de votação para a abertura: ela só é pedida para achar o voto que falta,
 * está guardada para uso sem internet e, se não carregar, a página continua inteira.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { register } from "node:module";
import { fileURLToPath } from "node:url";
import { installFakeDom, settle } from "./helpers/cov-t2-dom.mjs";
import { contaNova } from "./helpers/conta-entrou.js";
import { staticModules } from "../scripts/shell-graph.mjs";
import { readSwList } from "../scripts/shell-closure-lib.mjs";

register("./helpers/votacao-import-falho-hook.mjs", import.meta.url);
globalThis.fetch = async () => { throw new Error("offline"); };

const client = fileURLToPath(new URL("../client/", import.meta.url));
const DIA = 24 * 60 * 60 * 1000;

test("nenhum arquivo da comunidade importa a votação de forma fixa", () => {
  const raizes = ["js/app", "js/render"].flatMap((dir) =>
    fs.readdirSync(client + dir).filter((f) => /communit/.test(f) && f.endsWith(".js")).map((f) => `${dir}/${f}`));
  assert.ok(raizes.includes("js/app/community-data.js"));
  assert.ok(!staticModules(client, raizes).has("js/app/screens-vote.js"));
});

test("a votação e o que ela importa estão guardados para uso sem internet", () => {
  const guardados = new Set(readSwList(fs.readFileSync(`${client}sw.js`, "utf8"), "SHELL_ASSETS"));
  assert.deepEqual([...staticModules(client, ["js/app/screens-vote.js"])].filter((m) => !guardados.has(`./${m}`)), []);
});

test("votação que não carrega: a página continua inteira, só sem o aviso", async () => {
  await assert.rejects(import("../client/js/app/screens-vote.js"));
  const sc = await import("../client/js/app/screens-community.js");
  const cacheNode = await import("../client/js/cache-node.js");
  const author = await contaNova();
  const ts = Date.now();
  const communityId = "sem-voto";
  const proposta = { id: "p1", type: "governance-proposal", communityId, title: "Pauta", author: "vx_dona", createdAt: ts - DIA, closesAt: ts + DIA };
  await cacheNode.saveLocalPost({ id: "c1", type: "community", communityId, title: "Centro", author: "vx_dona", createdAt: 1 });
  await cacheNode.saveLocalPost({ id: "m1", type: "membership", communityId, author, joinedAt: ts - 2 * DIA });
  await cacheNode.saveLocalPost(proposta);
  const doc = installFakeDom();
  doc.add("div", { id: "app-root" });
  const main = doc.add("main", { id: "app-main" });
  await sc.showCommunity(communityId);
  await settle();
  assert.match(main.innerHTML, /Você é membro[\s\S]*role="tablist"[\s\S]*comm-panel-members/);
  const page = doc.add("div", { cls: "community-vox-page" });
  const toolbar = doc.add("div", { cls: "community-vox-toolbar", parent: page });
  page.isConnected = true;
  globalThis.location.hash = `#/c/${communityId}`;
  await sc.showPendingVote(page, { communityId, proposals: [proposta], user: author, isMember: true, meta: { id: communityId } });
  assert.deepEqual(toolbar.insertedHtml, []);
});
