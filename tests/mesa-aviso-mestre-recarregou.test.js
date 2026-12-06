import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { renderChronicleColumn } from "../client/js/dungeon/screen-table-layout.js";

test("#956: sem o Mestre responder, o jogador vê o aviso para pedir novo convite (sem flag de laboratório)", () => {
  const html = renderChronicleColumn({ joinMode: "p2p_player", viewerRole: "player", fairplayHelloGaveUp: true, chronicle: [], sheet: {} });
  assert.match(html, /role="status">Não deu para falar com o Mestre\. Se ele recarregou a página, peça um novo convite\./);
  assert.match(html, /data-dungeon="fairplay-retry"/);
});

test("#956: com o Mestre respondendo, nenhum aviso aparece", () => {
  const html = renderChronicleColumn({ joinMode: "p2p_player", viewerRole: "player", fairplayHelloGaveUp: false, chronicle: [], sheet: {} });
  assert.doesNotMatch(html, /peça um novo convite/);
});
