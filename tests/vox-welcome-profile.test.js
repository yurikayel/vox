import "../tests/setup.js";
import test from "node:test";
import assert from "node:assert/strict";

import * as welcome from "../client/js/vox-welcome-profile.js";

test("vox-welcome-profile - route id and copy", () => {
  assert.equal(welcome.WELCOME_ROUTE_ID, "vx_voxbrasil_welcome");
  const p = welcome.getWelcomeProfile();
  assert.equal(p.name, "Vox");
  assert.equal(p.handle, "vox");
  assert.equal(p.avatar, welcome.OFFICIAL_PROFILE_AVATAR);
  assert.ok(p.avatar.includes("icon-white-192.png"));
  assert.ok(p.isOfficialPlatform);
  assert.ok(welcome.getWelcomeDmText().includes("Voxpedia"));
  assert.ok(welcome.getWelcomeDmText().includes("👋"));
  assert.equal(welcome.isWelcomeRouteId(welcome.WELCOME_ROUTE_ID), true);
});

test("vox-welcome-profile - intro seen and feed hint", () => {
  localStorage.removeItem(welcome.WELCOME_DM_INTRO_SEEN_KEY);
  localStorage.removeItem(welcome.WELCOME_CARD_SEEN_KEY);
  localStorage.removeItem(welcome.WELCOME_DM_SEED_KEY);

  assert.equal(welcome.shouldShowWelcomeFeedHint(), false);

  localStorage.setItem(welcome.WELCOME_DM_SEED_KEY, "1");
  assert.equal(welcome.shouldShowWelcomeFeedHint(), true);

  welcome.markWelcomeIntroSeen();
  assert.equal(welcome.shouldShowWelcomeFeedHint(), false);
  assert.equal(welcome.shouldShowWelcomeCard(), false);
});

test("vox-welcome-profile - legacy card flag migrates to intro seen", () => {
  localStorage.removeItem(welcome.WELCOME_DM_INTRO_SEEN_KEY);
  localStorage.removeItem(welcome.WELCOME_CARD_SEEN_KEY);
  localStorage.setItem(welcome.WELCOME_DM_SEED_KEY, "1");
  localStorage.setItem(welcome.WELCOME_CARD_SEEN_KEY, "1");

  assert.equal(welcome.shouldShowWelcomeFeedHint(), false);
  welcome.markWelcomeCardSeen();
  assert.equal(localStorage.getItem(welcome.WELCOME_DM_INTRO_SEEN_KEY), "1");
});

test("vox-welcome-profile - getOfficialWelcomeTopic post oficial de boas-vindas com texto curto e sem slogan", () => {
  const topic = welcome.getOfficialWelcomeTopic();
  assert.equal(topic.id, "vox-official-manifesto-welcome");
  assert.equal(topic.author, welcome.WELCOME_ROUTE_ID);
  assert.equal(topic.isPinned, true);
  assert.equal(topic.isOfficial, true);
  assert.ok(topic.body.startsWith("Boas-vindas à Vox!"));
  assert.ok(topic.body.includes("pela malha"));
  assert.ok(!/bilionários|A Vox é nossa/.test(topic.body));
  assert.ok(topic.body.length >= 250 && topic.body.length <= 450, `Body length ${topic.body.length} fora da faixa`);
});
