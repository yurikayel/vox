/**
 * @file Ocultar o tópico aberto, pelo menu dele, redesenha a tela: a faixa de denúncia não fica dizendo que ele está no ar.
 */
import "./setup.js";
import { contaNova as account } from "./helpers/conta-entrou.js";
import test from "node:test";
import assert from "node:assert/strict";
import { installFakeDom, withToasts } from "./helpers/cov-t2-dom.mjs";

globalThis.fetch = async () => { throw new Error("offline"); };
const ts = await import("../client/js/app/community-topic-screen.js");
const cacheNode = await import("../client/js/cache-node.js");
const localAccount = await import("../client/js/identity/index.js");
const navigation = await import("../client/js/app/navigation.js");

const routed = [];
navigation.setRoute(async () => { routed.push(globalThis.location.hash); });
const TOPICO = { id: "top_oculta_1", type: "topic", communityId: "debate-oculta", title: "Pauta", body: "Corpo", ts: 5 };

test("showTopic: ocultar o próprio tópico redesenha a tela, para a faixa de denúncia sair na hora", async () => {
  await account();
  await cacheNode.saveLocalPost(await localAccount.signPayload(TOPICO));
  const doc = installFakeDom();
  doc.add("div", { id: "app-root" });
  doc.add("main", { id: "app-main" });
  const hide = doc.add("button", { cls: "btn-mod-hide", dataset: { id: TOPICO.id } });
  await ts.showTopic(TOPICO.id, "");
  routed.length = 0;
  globalThis.confirm = () => true;
  await withToasts(doc, async () => { hide.fire("click"); });
  delete globalThis.confirm;
  assert.equal(routed.length, 1);
});
