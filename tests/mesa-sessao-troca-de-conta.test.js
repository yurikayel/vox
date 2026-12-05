/**
 * @file Trocar de conta sem recarregar (navegação por hash) não deixa a sessão da Mesa da conta anterior na tela:
 * a lista de campanhas e a campanha ativa da conta A somem quando a conta ativa passa a ser a B.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { getDungeonSession, setDungeonSessionAccountResolver } from "../client/js/dungeon/dungeon-state.js";

test("a sessão da Mesa é recriada quando a conta ativa muda, sem reload", () => {
  let active = "vx_a";
  setDungeonSessionAccountResolver(() => active);
  getDungeonSession(true);
  const sessaoA = getDungeonSession();
  sessaoA.campaigns = [{ id: "camp-a", name: "da A" }];
  sessaoA.campaignId = "camp-a";
  assert.equal(getDungeonSession(), sessaoA, "mesma conta: mesma sessão");
  active = "vx_b";
  const sessaoB = getDungeonSession();
  assert.notEqual(sessaoB, sessaoA);
  assert.deepEqual(sessaoB.campaigns, []);
  assert.equal(sessaoB.campaignId, "");
  active = "vx_a";
  assert.deepEqual(getDungeonSession().campaigns, [], "voltar para A também começa limpo");
  setDungeonSessionAccountResolver(() => "");
});
