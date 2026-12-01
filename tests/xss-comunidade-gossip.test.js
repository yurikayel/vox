/**
 * @file Dado de comunidade vindo do gossip não vira HTML: o datalist do compositor inline só aceita id no formato de slug
 * e escapa o valor, e o aviso de conflito de handle codifica o dono no `href`. Atacante: `communityId` com `"><img onerror>`.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { installFakeDocument, FakeEl } from "./helpers/cov-t4-dom.mjs";

const st = await import("../client/js/app/inline-composer-state.js");
const cacheNode = await import("../client/js/cache-node.js");
const header = await import("../client/js/render/profile-header.js");

const MALICIOSO = '"><img src=x onerror=alert(1)>';

test("datalist do compositor: comunidade com id malicioso vindo de fora não entra no HTML", async () => {
  const dom = installFakeDocument();
  const lista = new FakeEl("inline-comm-list");
  dom.add(lista);
  try {
    await cacheNode.clearLocalPosts();
    await cacheNode.saveLocalPost({ id: `c_${MALICIOSO}`, communityId: MALICIOSO, type: "community", title: "x" });
    await cacheNode.saveLocalPost({ id: "c_vizinhos", communityId: "vizinhos", type: "community", title: "Vizinhos" });
    await st.populateCommunityDatalist();
    assert.ok(!lista.innerHTML.includes("<img"), lista.innerHTML);
    assert.ok(!lista.innerHTML.includes("onerror"), lista.innerHTML);
    assert.ok(lista.innerHTML.includes('<option value="vizinhos"></option>'), "o id válido continua");
    assert.ok(lista.innerHTML.includes('<option value="geral"></option>'), "as sugestões padrão continuam");
  } finally {
    await cacheNode.clearLocalPosts();
    dom.restore();
  }
});

test("datalist do compositor: id fora do formato (espaço, aspas, ponto e vírgula, longo) é descartado", async () => {
  const dom = installFakeDocument();
  const lista = new FakeEl("inline-comm-list");
  dom.add(lista);
  try {
    await cacheNode.clearLocalPosts();
    for (const id of ["com espaco", 'a"b', "a;b", "x".repeat(129)]) {
      await cacheNode.saveLocalPost({ id: `c_${id}`, communityId: id, type: "community", title: "t" });
    }
    await st.populateCommunityDatalist();
    assert.equal((lista.innerHTML.match(/<option /g) || []).length, 7, "só as 7 sugestões padrão");
  } finally {
    await cacheNode.clearLocalPosts();
    dom.restore();
  }
});

test("aviso de conflito de handle: o dono reivindicante é codificado no href", () => {
  const html = header.renderProfileGridHeader({
    address: "ENDERECO_DA_PAGINA", isCurrentWallet: false, handle: "ana", isConflict: true,
    claimants: [{ owner: MALICIOSO }], displayName: "Ana", profileBio: "", identityMeta: {}, stats: {},
    postsCount: 0, pixKeyMasked: "", pixKeyRaw: "", githubHandle: "", isBlocked: false, isMuted: false,
  });
  assert.ok(html.includes("profile-grid-conflict"), "o aviso de conflito aparece");
  assert.ok(!html.includes("<img src=x"), "nenhum elemento injetado");
  assert.ok(html.includes(`href="#/u/${encodeURIComponent(MALICIOSO)}"`));
});
