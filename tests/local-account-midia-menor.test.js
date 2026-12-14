/** @file Conta de menor (13-17) só posta texto e usa avatar gerado: cada caminho de mídia recusa na origem; adulto segue normal. */
import "./setup.js";
import test, { before, afterEach } from "node:test";
import assert from "node:assert/strict";
import * as age from "../client/js/age-gate.js";
import * as localAccount from "../client/js/identity/local-account.js";
import * as dmMsg from "../client/js/dm-messenger.js";
import { buildSignedProfileCard } from "../client/js/profile-card.js";
import { uploadSceneMapBlob } from "../client/js/dungeon/dungeon-scene-actions.js";
import { restoreOwnPostEntries } from "../client/js/own-posts.js";
import { renderInlineComposer } from "../client/js/render/feed-composer.js";
import { renderDmThread } from "../client/js/render/dm.js";
import { startVoiceRecording } from "../client/js/app/inline-composer-voice.js";

const IMG = "data:image/png;base64,iVBORw0KGgo=";
const AUDIO = "data:audio/webm;base64,GkXfo0A=";
const VIDEO = "data:video/mp4;base64,AAAAIGZ0eXA=";
const MINOR = { v: 2, tier: "13-17", confirmedAt: 1, request: null, link: null, revoked: false };

before(async () => {
  localStorage.clear();
  await localAccount.ensureLocalAccount();
});
afterEach(() => localStorage.removeItem(age.TIER_STORAGE_KEY));

const asMinor = () => localStorage.setItem(age.TIER_STORAGE_KEY, JSON.stringify(MINOR));
const asAdult = () => localStorage.setItem(age.TIER_STORAGE_KEY, JSON.stringify({ v: 2, tier: "18+", confirmedAt: 1 }));
const refused = (err) => err instanceof Error && err.message === age.MEDIA_DENIED_MESSAGE;

test("política única: só o estado adulto libera mídia; ausente, desconhecido e menor recusam", () => {
  assert.equal(age.mediaAllowedFor("adulto"), true);
  for (const s of ["vinculado", "pendente", "expirado", "revogado", "sem_responsavel", "relogio_atrasado", "bloqueado", "", undefined, null, "qualquer"]) {
    assert.equal(age.mediaAllowedFor(s), false, String(s));
  }
  const mem = (rec) => ({ getItem: () => (rec ? JSON.stringify(rec) : null), setItem() {} });
  const o = (rec) => ({ storage: mem(rec), minorsEnabled: true, now: 1000 });
  assert.equal(age.mediaAllowed(o({ ...MINOR, link: { expiresAt: 5000 } })), false, "vinculado também não posta mídia");
  assert.equal(age.mediaAllowed(o({ v: 2, tier: "18+" })), true);
  assert.equal(age.mediaAllowed(o({ v: 2, tier: "12" })), false, "registro fora do enum");
  assert.equal(age.ageRestrictions(o({ ...MINOR })).media, false);
});

test("núcleo de assinatura: post, resposta, comunidade e mídia solta de menor são recusados", async () => {
  asMinor();
  for (const extra of [{ image: IMG }, { audio: AUDIO }, { video: VIDEO }, { mediaHash: "abc" }, { mediaRef: { hash: "abc" } }, { avatar: IMG }]) {
    await assert.rejects(localAccount.signPayload({ type: "topic", title: "t", body: "b", ...extra }), refused, JSON.stringify(Object.keys(extra)));
  }
  const text = await localAccount.signPayload({ type: "reply", body: "só texto", image: null });
  assert.equal(text.body, "só texto");
});

test("núcleo de assinatura: foto de perfil de menor sai do post; avatar de adulto fica", async () => {
  localAccount.setProfileEnrichment({ avatarUrl: "https://exemplo.test/a.png" });
  asMinor();
  const minorPost = await localAccount.signPayload({ type: "topic", body: "oi", authorAvatar: "https://exemplo.test/a.png" });
  assert.ok(!minorPost.authorAvatar, "authorAvatar explícito removido");
  assert.ok(!(await localAccount.signPayload({ type: "topic", body: "oi" })).authorAvatar, "avatar do cadastro não entra");
  asAdult();
  assert.equal((await localAccount.signPayload({ type: "topic", body: "oi", authorAvatar: "https://exemplo.test/a.png" })).authorAvatar, "https://exemplo.test/a.png");
});

test("adulto e aparelho sem registro continuam assinando mídia normalmente", async () => {
  for (const prepare of [asAdult, () => {}]) {
    prepare();
    const p = await localAccount.signPayload({ type: "topic", body: "b", image: IMG, audio: AUDIO, video: VIDEO });
    assert.equal(p.image, IMG);
    assert.equal(p.audio, AUDIO);
    localStorage.removeItem(age.TIER_STORAGE_KEY);
  }
});

test("perfil: menor não grava foto no cadastro nem no cartão; adulto grava", async () => {
  asMinor();
  assert.equal(localAccount.setProfileEnrichment({ avatarUrl: "https://exemplo.test/b.png" }).avatarUrl, "");
  localStorage.removeItem(age.TIER_STORAGE_KEY);
  assert.equal(localAccount.setProfileEnrichment({ avatarUrl: "https://exemplo.test/c.png" }).avatarUrl, "https://exemplo.test/c.png", "adulto grava");
  assert.equal(localAccount.setProfileEnrichment({ bio: "x" }).avatarUrl, "https://exemplo.test/c.png", "sem foto nova, mantém a anterior");
  assert.equal((await localAccount.signPayload({ type: "topic", body: "oi" })).authorAvatar, "https://exemplo.test/c.png", "adulto: avatar do cadastro vai no post");
  asMinor();
  assert.equal(localAccount.setProfileEnrichment({ bio: "y" }).avatarUrl, "", "menor sem foto nova também fica sem foto");
  assert.equal((await buildSignedProfileCard({ avatarUrl: "https://exemplo.test/d.png" })).avatarUrl, "");
  asAdult();
  assert.equal((await buildSignedProfileCard({ avatarUrl: "https://exemplo.test/d.png" })).avatarUrl, "https://exemplo.test/d.png");
});

test("DM: foto anexada por menor é recusada ao montar o envelope; texto passa; adulto envia foto", () => {
  const photo = "data:image/jpeg;base64,/9j/4AAQ";
  asMinor();
  assert.throws(() => dmMsg.serializeDmPayload({ text: "oi", mediaDataUrl: photo }), refused);
  assert.equal(dmMsg.serializeDmPayload({ text: "oi" }), "oi");
  asAdult();
  assert.match(dmMsg.serializeDmPayload({ text: "oi", mediaDataUrl: photo }), /mediaDataUrl/);
});

test("mesa: menor não envia imagem de mapa; o aviso é o motivo claro", async () => {
  asMinor();
  const state = {};
  await assert.rejects(uploadSceneMapBlob(state, { bytes: new Uint8Array([1, 2, 3]), mime: "image/png" }, { store: {} }), refused);
  assert.equal(state.mapNotice, age.MEDIA_DENIED_MESSAGE);
});

test("importação de posts próprios: entrada com mídia é pulada para menor", async () => {
  asMinor();
  const saved = [];
  const deps = { verify: async () => true, blobForPost: async (p, b) => b, save: async (p) => (saved.push(p), true), isSuperseded: async () => false };
  const withMedia = { post: { id: "a", author: "me", sig: "s", ts: Date.now(), image: IMG, mediaHash: "h" } };
  const textOnly = { post: { id: "b", author: "me", sig: "s", ts: Date.now(), body: "oi" } };
  const out = await restoreOwnPostEntries([withMedia, textOnly], "me", deps).catch(() => null);
  assert.ok(out, "importação roda");
  assert.ok(saved.some((p) => p.id === "b"), "post de texto volta");
  assert.ok(!saved.some((p) => p.id === "a"), "post com mídia não foi salvo");
});

test("gravação de voz: menor não chega a pedir o microfone", () => {
  asMinor();
  let asked = false;
  const prev = globalThis.navigator;
  const prevRec = globalThis.MediaRecorder;
  globalThis.MediaRecorder = class {};
  Object.defineProperty(globalThis, "navigator", { value: { mediaDevices: { getUserMedia: () => ((asked = true), Promise.reject(new Error("x"))) } }, configurable: true });
  try {
    startVoiceRecording({ isRecording: false, voiceMachine: { send: () => ({ changed: true }) } });
  } finally {
    Object.defineProperty(globalThis, "navigator", { value: prev, configurable: true });
    globalThis.MediaRecorder = prevRec;
  }
  assert.equal(asked, false);
});

test("telas: menor não vê campos de foto, áudio nem vídeo e lê o motivo; adulto vê tudo", () => {
  asMinor();
  const composer = renderInlineComposer({ userRouteId: "vx_x", displayName: "A" });
  assert.ok(!/type="file"/.test(composer), "sem input de arquivo no compositor");
  assert.ok(!/btn-inline-mic/.test(composer), "sem microfone");
  assert.ok(composer.includes("só texto"), "motivo visível");
  const main = {};
  renderDmThread(main, "vx_y", [], "vx_x", { hasDmPub: true });
  assert.ok(!/dm-media-input/.test(main.innerHTML), "sem anexo de foto na conversa");
  assert.ok(main.innerHTML.includes("só texto"));
  asAdult();
  const adult = renderInlineComposer({ userRouteId: "vx_x", displayName: "A" });
  for (const id of ["inline-topic-file", "inline-topic-audio", "inline-topic-video", "btn-inline-mic"]) assert.ok(adult.includes(id), id);
  const main2 = {};
  renderDmThread(main2, "vx_y", [], "vx_x", { hasDmPub: true });
  assert.ok(main2.innerHTML.includes("dm-media-input"));
});
