/**
 * @file PM-01: o agregador `render.js` deixa de reexportar `render/community.js`. A tela inicial da Praça
 * (`app/screens-home.js`) importa `renderHome` direto de `render/community-home.js`, e as telas sob demanda
 * (`screens-community.js`, `community-controls.js` e `compose-proposal.js`) importam o seu desenho direto.
 * Os 10 módulos que deixam o grafo estático de boot seguem exigidos no fechamento offline F95 e no `SHELL_ASSETS`.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { importSpecifiers } from "../scripts/layers-lib.mjs";
import { staticModules } from "../scripts/shell-graph.mjs";
import { readSwList, requiredAssets } from "../scripts/shell-closure-lib.mjs";
import * as render from "../client/js/render.js";

const client = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "client");
const ler = (rel) => fs.readFileSync(path.join(client, rel), "utf8");
const FORA_DO_BOOT = [
  "js/listing-ui.js",
  "js/listing.js",
  "js/render/community-governance.js",
  "js/render/community-neighbors.js",
  "js/render/community-page.js",
  "js/render/community-toolbar.js",
  "js/render/community-topics.js",
  "js/render/community.js",
  "js/render/compose-steps.js",
  "js/render/topic-badges.js",
];

const SIMBOLOS_COMUNIDADE = [
  "renderHome",
  "renderCommunityPeopleStrip",
  "renderCommunity",
  "renderCommunityAvatarHtml",
  "renderCommunityOrkutMembersBox",
  "renderCommunityTopicRow",
  "renderCommunityGovernanceTab",
  "renderProposalItem",
  "renderProposalStatusBadge",
  "renderListingItem",
  "renderComposeProposal",
  "computeCommunityNeighborStats",
  "renderCommunitySeedChecklist",
  "insertPendingVote",
  "renderCommunityPanels",
  "renderCommunityTabContent",
  "renderCommunityTopicFeedInner",
  "renderCommunityPostsTab",
  "TOPICS_PAGE_SIZE",
  "CIVIC_TAGS",
  "extractTopicCivicTag",
  "renderNewKeyHeldNoticeHtml",
];

test("o grafo estático de app.js não inclui render/community.js nem os 9 módulos que só ele puxava", () => {
  const boot = staticModules(client, ["js/app.js"]);
  assert.deepEqual(
    FORA_DO_BOOT.filter((m) => boot.has(m)),
    [],
    "módulo de render da comunidade voltou ao boot estático",
  );
  assert.ok(boot.has("js/render/community-home.js"), "renderHome continua no boot via community-home.js");
});

test("os 10 módulos fora do boot seguem exigidos no fechamento offline e presentes no SHELL_ASSETS", () => {
  const { required } = requiredAssets(client);
  const sw = new Set(readSwList(ler("sw.js"), "SHELL_ASSETS"));
  const { required: daComunidade } = requiredAssets(client, { lazyRoots: ["./js/app/screens-community.js"] });
  for (const mod of FORA_DO_BOOT) {
    assert.ok(required.includes(`./${mod}`), `${mod}: o fechamento offline precisa exigir`);
    assert.ok(daComunidade.includes(`./${mod}`), `${mod}: vem junto com screens-community.js`);
    assert.ok(sw.has(`./${mod}`), `${mod}: está no SHELL_ASSETS`);
  }
});

test("render.js não reexporta render/community.js nem seus símbolos (AST)", () => {
  const renderSrc = ler("js/render.js");
  assert.deepEqual(
    importSpecifiers(renderSrc, { dynamic: false }).filter((s) => s.includes("render/community")),
    [],
    "render.js não deve reexportar render/community*.js",
  );
  for (const sym of SIMBOLOS_COMUNIDADE) {
    assert.equal(render[sym], undefined, `${sym} não deve mais sair pelo agregador render.js`);
  }
});

test("screens-home importa community-home.js e os módulos sob demanda importam render/community* direto", () => {
  const homeImports = importSpecifiers(ler("js/app/screens-home.js"), { dynamic: false });
  const communityImports = importSpecifiers(ler("js/app/screens-community.js"), { dynamic: false });
  const controlsImports = importSpecifiers(ler("js/app/community-controls.js"), { dynamic: false });
  const composeImports = importSpecifiers(ler("js/app/compose-proposal.js"), { dynamic: false });
  assert.ok(homeImports.includes("../render/community-home.js"), "screens-home deve importar render/community-home.js");
  assert.deepEqual(homeImports.filter((s) => s.includes("render/community.js")), [], "screens-home não deve puxar o barril render/community.js");
  assert.ok(communityImports.includes("../render/community.js"), "screens-community deve importar render/community.js");
  assert.ok(controlsImports.includes("../render/community.js"), "community-controls deve importar render/community.js");
  assert.ok(composeImports.includes("../render/community-governance.js"), "compose-proposal deve importar render/community-governance.js");
});
