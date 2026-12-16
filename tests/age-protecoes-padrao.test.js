/** @file Padrões protetivos para 13-17 e contratos de que faixa e vínculo não saem do aparelho (política 13+). */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const age = await import("../client/js/age-gate.js");
const { renderIgToolbar } = await import("../client/js/render/ig-toolbar.js");
const { renderPostToolbar } = await import("../client/js/render/feed-post-toolbar.js");
const { renderTopic } = await import("../client/js/render/topic.js");

const ROOT = path.join(import.meta.dirname, "..");
const mem = () => {
  const d = new Map();
  return { getItem: (k) => (d.has(k) ? d.get(k) : null), setItem: (k, v) => d.set(k, String(v)), d };
};
const minor = (extra = {}) => {
  const s = mem();
  s.setItem(age.TIER_STORAGE_KEY, JSON.stringify({ v: 2, tier: "13-17", confirmedAt: 1, request: null, link: null, revoked: false, ...extra }));
  return s;
};
const opts = (storage, now = 1000) => ({ storage, minorsEnabled: true, now });
const LINK = { expiresAt: 5000 };

test("privacidade máxima: menor, vinculado ou não, não é descobrível nem vê contagem de curtidas", () => {
  for (const extra of [{}, { link: LINK }, { link: { expiresAt: 1 } }, { revoked: true }]) {
    const r = age.ageRestrictions(opts(minor(extra)));
    assert.equal(r.discoverable, false, JSON.stringify(extra));
    assert.equal(r.likeCounts, false);
    assert.equal(r.pix || r.listing || r.strangerDm, false);
  }
  const adult = mem();
  age.declareTier("18+", { storage: adult });
  assert.deepEqual([age.isAllowed("discoverable", opts(adult)), age.isAllowed("likeCounts", opts(adult))], [true, true]);
});

test("falha fechada por estado: sem escrita para ausente, corrompido, desconhecido, vencido e revogado", () => {
  const bad = ["{", '{"v":2,"tier":"12"}', '{"v":2,"tier":"16-17"}', "null-lixo"].map((raw) => {
    const s = mem();
    s.setItem(age.TIER_STORAGE_KEY, raw);
    return s;
  });
  for (const s of bad) assert.equal(age.ageRestrictions(opts(s)).canWrite, false);
  assert.equal(age.ageRestrictions(opts(minor({ link: { expiresAt: 999 } }), 1000)).canWrite, false, "vencido");
  assert.equal(age.ageRestrictions(opts(minor({ revoked: true }))).canWrite, false, "revogado");
  assert.equal(age.ageRestrictions(opts(minor({ request: { nonce: "n" } }))).canWrite, false, "pendente");
  assert.equal(age.ageRestrictions(opts(minor({ link: LINK }))).canWrite, true, "vinculado");
});

test("a barra de ações do post esconde a contagem de curtidas para menor", () => {
  const prev = globalThis.localStorage;
  const store = minor();
  globalThis.localStorage = store;
  try {
    const post = { id: "p1", communityId: "c", title: "t", body: "b", likesCount: 7 };
    assert.match(renderIgToolbar(post, "x"), /count-likes"><\/span>/, "menor: o número some e o ícone fica");
    store.setItem(age.TIER_STORAGE_KEY, JSON.stringify({ v: 2, tier: "18+" }));
    assert.match(renderIgToolbar(post, "x"), /count-likes">7<\/span>/);
  } finally {
    globalThis.localStorage = prev;
  }
});

test("a barra do feed e a tela do tópico também escondem a contagem de curtidas para menor", () => {
  const prev = globalThis.localStorage;
  const store = minor();
  globalThis.localStorage = store;
  try {
    const post = { id: "p2", communityId: "c", title: "t", body: "b", likesCount: 7 };
    const tela = () => { const main = { innerHTML: "" }; renderTopic(main, "p2", post, []); return main.innerHTML; };
    assert.ok(!/count-likes">\d/.test(renderPostToolbar(post, "x", "x", "x")), "feed");
    assert.ok(!/count-likes">\d/.test(tela()), "tópico");
    store.setItem(age.TIER_STORAGE_KEY, JSON.stringify({ v: 2, tier: "18+" }));
    assert.ok(/count-likes">7/.test(renderPostToolbar(post, "x", "x", "x")), "adulto vê no feed");
    assert.ok(/count-likes">7/.test(tela()), "adulto vê no tópico");
  } finally {
    globalThis.localStorage = prev;
  }
});

test("menos de 13: não entra e nada é gravado", () => {
  const s = mem();
  assert.equal(age.declareTier("<13", { storage: s, minorsEnabled: true }), false);
  assert.equal(s.d.size, 0);
  const html = age.renderAdultCheckHtml(true);
  assert.ok(html.includes(`id="${age.AGE_UNDER_ID}"`));
  const els = { [age.AGE_UNDER_ID]: { checked: true } };
  assert.equal(age.selectedTier({ getElementById: (id) => els[id] }), null);
});

/** Lista arquivos de um diretório, recursivamente, com a extensão dada. */
function walk(dir, ext, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, ext, out);
    else if (p.endsWith(ext)) out.push(p);
  }
  return out;
}

test("contrato: faixa, vínculo e revogação não aparecem no relay nem nos módulos de rede", () => {
  const relay = walk(path.join(ROOT, "relay"), ".py").filter((f) => !/test_/.test(f));
  for (const f of relay) assert.ok(!/guardian_age|vox-age-tier|age-gate/.test(fs.readFileSync(f, "utf8")), f);
  const net = ["peers.js", "profile-card.js", "post-wire.js", "webrtc-signaling-ws.js", "crypto-dm.js", "inbox.js", "dm-outbox.js"];
  for (const n of net) {
    const f = path.join(ROOT, "client/js", n);
    if (fs.existsSync(f)) assert.ok(!/age-gate|age-guardian/.test(fs.readFileSync(f, "utf8")), n);
  }
});

test("contrato: só módulos revisados importam age-gate (módulo novo precisa entrar aqui de propósito)", () => {
  const allowed = new Set(["app/dm-wire.js", "app/init-social-actions.js", "app/network-screen-settings.js", "app/onboarding.js", "app/profile-note-ui.js", "app/profile-screen-data.js", "brcode.js", "central-memory-directory.js", "listing.js", "mesh-profile.js", "profile-directory.js", "render/feed-post-toolbar.js", "render/ig-toolbar.js", "render/topic.js", "render/welcome-pact.js", "render/profile-settings.js", "age-guardian.js",
    // vínculo presencial, gate da mesa e conta por aparelho: os mesmos que o contrato A2.9 (local-account-privacidade-menor) já lista
    "age-link-notice.js", "app/guardian-link-flow.js", "app/screens-guardian-link.js", "dungeon/mesa-e1-menor.js", "dungeon/table-age-gate.js", "dungeon/vtt-host-wire.js", "dungeon/dungeon-scene-actions.js", "identity/local-account.js", "identity/local-wipe.js",
    // remetente provado na DM: só pergunta o estado de acesso (`accessState`, `minorsFlag`) para descartar envelope sem prova; nada sai do aparelho
    "dm-envelope-ledger.js",
    // mídia só para adulto (política única `mediaAllowed`): compositor, DM, comunidade, importação, mesa
    "dm-messenger.js", "own-posts.js", "app/compose-community.js", "app/inline-composer-media.js", "app/inline-composer-voice.js", "app/screens-dm-draft.js", "render/dm.js", "render/feed-composer.js"]);
  const base = path.join(ROOT, "client/js");
  const users = walk(base, ".js").filter((f) => /from "(\.\.?\/)+age-gate\.js"/.test(fs.readFileSync(f, "utf8"))).map((f) => path.relative(base, f).replaceAll("\\", "/"));
  for (const u of users) assert.ok(allowed.has(u), `importador novo de age-gate: ${u}`);
});

test("sem caixa de recompensa nem sorteio pago no cliente (Lei 15.211, art. 20)", () => {
  const re = /loot ?box|caixa de recompensa|gacha|sorteio pago/i;
  for (const f of walk(path.join(ROOT, "client/js"), ".js")) {
    if (f.includes(`${path.sep}data${path.sep}`)) continue;
    assert.ok(!re.test(fs.readFileSync(f, "utf8")), f);
  }
});
