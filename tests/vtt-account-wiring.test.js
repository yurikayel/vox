/**
 * @file A tela da Mesa (`screens-labs`) liga a Mesa à conta ativa ao carregar: sem isto, as campanhas da conta não
 * aparecem para quem entra pela Mesa. Arquivo próprio porque a fiação roda uma vez por processo, na avaliação do módulo.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { currentVttAccount, setVttAccountResolver } from "../client/js/dungeon/vtt-store.js";

test("carregar a tela da Mesa registra a conta ativa como dona das campanhas", async () => {
  globalThis.localStorage.setItem("vox-local-account-v1", JSON.stringify({ routeId: "vx_fiacao_mesa" }));
  setVttAccountResolver(() => "");
  try {
    await import("../client/js/app/screens-labs.js");
    assert.equal(currentVttAccount(), "vx_fiacao_mesa");
  } finally {
    globalThis.localStorage.removeItem("vox-local-account-v1");
    setVttAccountResolver(() => "");
  }
});
