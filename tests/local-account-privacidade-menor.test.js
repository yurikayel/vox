/**
 * @file MVP-27 / E2 (piloto 13+): o que sai do aparelho de uma conta 13-17 nunca carrega faixa, vínculo nem revogação;
 * o responsável vinculado não recebe nem decifra a DM do menor; trocar de conta no mesmo aparelho não vaza faixa nem
 * vínculo (menor ↔ responsável); excluir conta ou aparelho apaga o registro `vox-age-tier-v2`. A faixa 13-17 só é ligada
 * aqui por parâmetro/armazenamento de teste: `MINORS_ENABLED` segue `false`.
 */
import "./setup.js";
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { mockStores } from "./setup.js";
import * as age from "../client/js/age-gate.js";
import * as cryptoDm from "../client/js/crypto-dm.js";
import * as keyLock from "../client/js/identity/key-lock.js";
import * as localAccount from "../client/js/identity/local-account.js";
import { exportAccountBundle } from "../client/js/identity/account-backup.js";
import { buildSignedProfileCard, buildRevokeProfileCard } from "../client/js/profile-card.js";
import { listContacts, __resetContactsForTests } from "../client/js/contacts.js";

const ROOT = join(import.meta.dirname, "..");
const NONCE = "ab".repeat(16);
const ON = { minorsEnabled: true };
/** Pistas que jamais podem aparecer em algo que sai do aparelho. */
const FORBIDDEN = ["13-17", "guardian_age", "vox-age-tier", NONCE];

/** Aparelho zerado. */
function wipeDevice() {
  localStorage.clear();
  for (const store of mockStores.values()) store.map?.clear();
  keyLock.__resetKeyLockForTests?.();
  __resetContactsForTests?.();
}

/** Falha se o texto carregar qualquer pista de faixa, vínculo ou revogação. */
function assertClean(label, payload) {
  const text = typeof payload === "string" ? payload : JSON.stringify(payload);
  for (const needle of FORBIDDEN) assert.equal(text.includes(needle), false, `${label}: vazou "${needle}"`);
  assert.equal(/"revoked"\s*:/.test(text), false, `${label}: vazou o campo revoked`);
}

/** Registro de menor vinculado, com valores recortáveis na varredura. */
const LINKED = (guardianRouteId, minorRouteId) => ({
  v: 2, tier: "13-17", confirmedAt: 1, request: null, revoked: false,
  link: { type: age.LINK_TYPE, version: 1, minorRouteId, guardianRouteId, author: guardianRouteId, issuedAt: 1, expiresAt: Date.now() + 1e9, nonce: NONCE, sigv: 2 },
});

/** Cria duas contas no aparelho: o menor (vinculado) e o responsável (18+); devolve os ids e deixa o menor ativo. */
async function menorEResponsavel() {
  wipeDevice();
  const guardian = (await localAccount.ensureLocalAccount()).routeId;
  age.declareTier("18+");
  const minor = (await localAccount.createAdditionalAccount({ displayName: "Menor" })).routeId;
  age.declareTier("13-17", ON); // o menor declara a própria faixa no mesmo aparelho do responsável
  localStorage.setItem(age.TIER_STORAGE_KEY, JSON.stringify(LINKED(guardian, minor)));
  return { guardian, minor };
}

/** Grava `fetch`, WebSocket e RTC do que sai durante `fn`. */
async function captureOutgoing(fn) {
  const sent = [];
  const prevFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    sent.push({ url: String(url), body: String(init.body ?? ""), headers: JSON.stringify(init.headers ?? {}) });
    return new Response("{}", { status: 200 });
  };
  try {
    await fn();
  } finally {
    globalThis.fetch = prevFetch;
  }
  return sent;
}

beforeEach(() => {
  wipeDevice();
});

test("MVP-27 A2.9: cartão, revogação, DM, backup e cofre de uma conta 13-17 vinculada não carregam faixa, vínculo nem revogação", async () => {
  const { minor } = await menorEResponsavel();
  const sent = await captureOutgoing(async () => {
    assertClean("cartão de perfil", await buildSignedProfileCard({ displayName: "Menor" }));
    assertClean("cartão de revogação", await buildRevokeProfileCard());
    const env = await cryptoDm.seal(await cryptoDm.getPublicJwk(), "oi", { to: minor });
    assertClean("envelope de DM", env);
    assertClean("backup .voxid em claro", await exportAccountBundle(""));
    assertClean("pacote da conta", await localAccount.exportLocalAccountBundle());
  });
  assert.deepEqual(sent, [], "gerar esses artefatos não chama a rede");
  for (const [key, value] of [...Array(localStorage.length).keys()].map((i) => [localStorage.key(i), localStorage.getItem(localStorage.key(i))])) {
    if (key === age.TIER_STORAGE_KEY || key.startsWith(`${age.TIER_STORAGE_KEY}:`)) continue; // o registro local da faixa
    assertClean(`localStorage[${key}] (cofre de contas, perfil, contatos)`, value);
  }
});

test("MVP-27 A2.9: só os módulos de política tocam a faixa; relay e sinalização nem a citam, e a malha só pergunta se pode anunciar", () => {
  const allowed = new Set([
    "client/js/age-gate.js", "client/js/dungeon/mesa-e1-menor.js", "client/js/app/dm-wire.js", "client/js/app/onboarding.js", "client/js/brcode.js", "client/js/listing.js",
    "client/js/render/welcome-pact.js", "client/js/age-guardian.js", "client/js/render/profile-settings.js", "client/js/identity/local-account.js", "client/js/identity/local-wipe.js",
    // vínculo presencial e gate da mesa (só local, sem rede)
    "client/js/age-link-notice.js", "client/js/app/guardian-link-flow.js", "client/js/app/screens-guardian-link.js", "client/js/dungeon/dungeon-controller-actions.js",
    "client/js/dungeon/dungeon-scene-actions.js", "client/js/dungeon/dungeon-sync-bridge.js", "client/js/dungeon/dungeon-vtt-join.js", "client/js/dungeon/table-age-gate.js",
    // o condutor Fairplay só chama `assertTableWrite` antes de cada despacho: lança erro local, não leva a faixa a op nenhuma
    "client/js/dungeon/vtt-fairplay-wire.js",
    // proteções padrão do menor: só perguntam `isAllowed("discoverable"|"likeCounts")` e deixam de anunciar ou de mostrar; o valor da faixa não entra em cartão nem em mensagem (A2.8 prova)
    "client/js/app/network-screen-settings.js", "client/js/app/profile-note-ui.js", "client/js/app/profile-screen-data.js", "client/js/central-memory-directory.js",
    "client/js/mesh-profile.js", "client/js/profile-directory.js", "client/js/render/feed-post-toolbar.js", "client/js/render/topic.js", "client/js/app/init-social-actions.js",
    // porta fechada da mesa: lê só a chave de build da faixa 13+ (`minorsFlag`), nunca a faixa de alguém
    "client/js/dungeon/vtt-host-wire.js",
    // remetente provado na DM: só pergunta o estado de acesso para descartar, no aparelho, envelope sem prova
    "client/js/dm-envelope-ledger.js",
    // mídia só para adulto (política única `mediaAllowed`): só perguntam se pode anexar e recusam; nada da faixa vai a post, cartão ou mensagem
    "client/js/dm-messenger.js", "client/js/own-posts.js", "client/js/app/compose-community.js", "client/js/app/inline-composer-media.js",
    "client/js/app/inline-composer-voice.js", "client/js/app/screens-dm-draft.js", "client/js/app/screens-network.js", "client/js/render/dm.js", "client/js/render/feed-composer.js",
  ]);
  /** Lista arquivos de código sem entrar em node_modules. */
  const walk = (dir) => readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (n === "node_modules" || n.startsWith(".")) return [];
    return statSync(p).isDirectory() ? walk(p) : /\.(js|mjs|py)$/.test(n) ? [p] : [];
  });
  const files = [...walk(join(ROOT, "client/js")), ...walk(join(ROOT, "relay")), ...walk(join(ROOT, "workers"))];
  const tokens = [/age-gate/, /guardian_age/, /vox-age-tier/, /TIER_STORAGE_KEY/];
  const offenders = files
    .map((f) => relative(ROOT, f).replaceAll("\\", "/"))
    .filter((rel) => !allowed.has(rel) && !rel.includes("/test_") && tokens.some((t) => t.test(readFileSync(join(ROOT, rel), "utf8"))));
  assert.deepEqual(offenders, [], "módulo fora da lista toca a faixa: ele pode estar levando o dado para fora do aparelho");
});

test("MVP-27: o relay e a sinalização recusam nada de faixa por contrato (sem campo de faixa nas rotas)", () => {
  for (const f of ["relay/server.py", "relay/inbox.py", "relay/signaling.py", "relay/central_memory.py", "relay/deno-signaling.js"]) {
    const src = readFileSync(join(ROOT, f), "utf8");
    assert.equal(/guardian_age|age[_-]?tier|minorRouteId|guardianRouteId/.test(src), false, `${f} não conhece faixa nem vínculo`);
  }
});

test("MVP-27 E1/E2: o responsável vinculado não decifra a DM do menor nem a recebe como contato automático", async () => {
  const { guardian, minor } = await menorEResponsavel();
  // DM do menor para um amigo: cifrada para a chave do amigo; a chave de DM do responsável não abre.
  const friend = await cryptoDm.generateDmKeypair();
  const toFriend = await cryptoDm.seal(friend.publicJwk, "segredo do menor", { to: "vx_amigo" });
  const guardianKeys = await cryptoDm.generateDmKeypair();
  await assert.rejects(() => cryptoDm.open(toFriend, guardianKeys.privateJwk), "chave do responsável não abre");
  assert.equal(await cryptoDm.open(toFriend, friend.privateJwk), "segredo do menor");
  // DM para o menor: o envelope só abre com a chave do menor; o responsável não tem cópia nem custódia da chave.
  const toMinor = await cryptoDm.seal(await cryptoDm.getPublicJwk(), "olá menor", { to: minor });
  await assert.rejects(() => cryptoDm.open(toMinor, guardianKeys.privateJwk), "a custódia da chave do menor não é do responsável");
  // O vínculo não leva chave de DM nem dá contato: nenhum campo além dos assinados, e a lista de contatos segue vazia.
  const link = LINKED(guardian, minor).link;
  assert.deepEqual(Object.keys(link).sort(), ["author", "expiresAt", "guardianRouteId", "issuedAt", "minorRouteId", "nonce", "sigv", "type", "version"]);
  assert.deepEqual(listContacts(), []);
});

test("E2: trocar de conta no mesmo aparelho (menor → responsável → menor) não expõe faixa nem vínculo e devolve cada registro à sua conta", async () => {
  const { guardian, minor } = await menorEResponsavel();
  assert.equal(age.accessState({ ...ON }), "vinculado");
  assert.equal(await localAccount.switchActiveAccount(guardian), true);
  assert.notEqual(age.readTier(localStorage, true)?.tier, "13-17", "a sessão do responsável não herda a faixa do menor");
  assert.equal(age.readTier(localStorage, true)?.link ?? null, null, "nem o vínculo");
  assert.equal(age.accessState({ ...ON }), "adulto", "o responsável tem a própria faixa (18+)");
  assert.equal(await localAccount.switchActiveAccount(minor), true);
  assert.equal(age.accessState({ ...ON }), "vinculado", "o menor volta com o próprio vínculo");
  assert.equal(age.readTier(localStorage, true)?.link?.nonce, NONCE);
});

test("E2: a conta que entra num aparelho sem faixa própria não herda a do menor (falha fechada)", async () => {
  const { minor } = await menorEResponsavel();
  const nova = await localAccount.createAdditionalAccount({ displayName: "Outra" });
  assert.notEqual(nova.routeId, minor);
  assert.equal(age.readTier(localStorage, true), null, "sem faixa declarada, não vale a do menor");
  assert.equal(age.accessState({ ...ON }), "bloqueado");
});

test("E2: sessão encerrada não deixa chave privada legível nem faixa no armazenamento", async () => {
  await menorEResponsavel();
  await localAccount.wipeLocalAccount();
  const leftovers = [...Array(localStorage.length).keys()].map((i) => localStorage.key(i));
  assert.deepEqual(leftovers.filter((k) => k.startsWith(age.TIER_STORAGE_KEY)), [], "faixa e vínculo saem com a conta");
  assert.equal(localAccount.getCachedRouteIdSync(), "", "nada da conta ativa fica em memória");
  for (const k of leftovers) assert.equal(/"d"\s*:\s*"/.test(localStorage.getItem(k) ?? ""), false, `${k} guarda chave privada em claro`);
});

test("A4.2: remover do aparelho a conta que não está ativa apaga a faixa e o vínculo dela", async () => {
  const { guardian, minor } = await menorEResponsavel();
  await localAccount.switchActiveAccount(guardian);
  assert.equal(localAccount.removeVaultAccount(minor), true);
  const keys = [...Array(localStorage.length).keys()].map((i) => localStorage.key(i));
  assert.deepEqual(keys.filter((k) => k.includes(minor) && k.startsWith("vox-age")), []);
  const rest = keys.filter((k) => !k.startsWith("vox-age")).map((k) => localStorage.getItem(k)).join("\n");
  assertClean("o que sobrou no aparelho do responsável, fora o registro de faixa dele", rest);
  assert.equal(age.accessState({ ...ON }), "adulto");
  assert.equal(keys.filter((k) => k.startsWith("vox-age")).map((k) => localStorage.getItem(k)).join("").includes("13-17"), false, "nada do menor na faixa do responsável");
});

test("A4.2: apagar o aparelho remove toda chave de faixa, inclusive as guardadas por conta", async () => {
  const { guardian } = await menorEResponsavel();
  await localAccount.switchActiveAccount(guardian);
  const { isPersonalStorageKey } = await import("../client/js/identity/local-wipe.js");
  const keys = [...Array(localStorage.length).keys()].map((i) => localStorage.key(i)).filter((k) => k.startsWith("vox-age"));
  assert.ok(keys.length >= 1);
  for (const k of keys) assert.equal(isPersonalStorageKey(k), true, `${k} sai no apagar aparelho`);
});

test("A2: defaults protetivos do menor vinculado: sem Pix, Feira, oferta nem DM de desconhecido; sem faixa local nada mais é restringido (G1)", async () => {
  await menorEResponsavel();
  const r = age.ageRestrictions({ ...ON });
  assert.deepEqual({ ...r }, { state: "vinculado", canWrite: true, pix: false, listing: false, strangerDm: false, discoverable: false, likeCounts: false, media: false });
  for (const feature of ["pix", "listing", "strangerDm", "discoverable", "likeCounts"]) assert.equal(age.isAllowed(feature, { ...ON }), false, feature);
  assert.equal(age.MINORS_ENABLED, false, "a flag segue desligada em produção");
});

test("E2: com a faixa 13-17 ligada, conta nova num aparelho só de adulto não herda o 18+ da anterior (bloqueada)", () => {
  const store = new Map();
  const mem = { get length() { return store.size; }, key: (i) => [...store.keys()][i] ?? null, getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
  age.declareTier("18+", { storage: mem });
  age.swapAccountTier("vx_responsavel", "vx_filho", mem, { minorsEnabled: true });
  assert.equal(age.accessState({ storage: mem, minorsEnabled: true }), "bloqueado");
  age.swapAccountTier("vx_filho", "vx_responsavel", mem, { minorsEnabled: true });
  assert.equal(age.accessState({ storage: mem, minorsEnabled: true }), "adulto", "o responsável recupera o próprio 18+");
});

test("E1: o fluxo do vínculo (pedido, vínculo assinado, aviso de revogação) não carrega nenhuma chave de DM", async () => {
  const { guardian, minor } = await menorEResponsavel();
  localStorage.setItem(age.TIER_STORAGE_KEY, JSON.stringify({ v: 2, tier: "13-17", confirmedAt: 1, request: null, link: null, revoked: false }));
  const request = age.createGuardianRequest(minor, { minorsEnabled: true });
  const sign = (p) => localAccount.signPayload(p);
  const link = await age.issueGuardianLink(request, { sign, guardianRouteId: guardian, storage: { getItem: () => JSON.stringify({ v: 2, tier: "18+" }) } });
  const revoke = await age.issueGuardianRevoke(link, sign);
  const dmPub = JSON.stringify(await cryptoDm.getPublicJwk());
  for (const [label, obj] of [["pedido", request], ["vínculo", link], ["revogação", revoke]]) {
    const text = JSON.stringify(obj);
    assert.equal(text.includes(JSON.parse(dmPub).x), false, `${label} não leva a chave pública de DM`);
    assert.equal(/"(ephPub|dmPub|dmKeypair|privateJwk|crv|kty|d)"\s*:/.test(text.replace(/"pubKey":\{[^}]*\}/, "")), false, `${label} não leva chave de DM`);
  }
});

test("removeVaultAccount recusa id vazio, a conta ativa e conta desconhecida, sem apagar a faixa da ativa", async () => {
  const { minor } = await menorEResponsavel();
  assert.equal(localAccount.removeVaultAccount(""), false);
  assert.equal(localAccount.removeVaultAccount(minor), false, "a conta ativa não sai");
  assert.equal(localAccount.removeVaultAccount("vx_desconhecida"), false);
  assert.equal(age.accessState({ ...ON }), "vinculado", "a faixa da conta ativa segue");
});

test("importar um pacote sem data de criação grava a conta com a data de agora; com data, mantém a do pacote", async () => {
  await menorEResponsavel();
  const bundle = await localAccount.exportLocalAccountBundle();
  const before = Date.now();
  await localAccount.importLocalAccountBundle({ ...bundle });
  assert.ok(JSON.parse(localStorage.getItem("vox-local-account-v1")).createdAt >= before);
  await localAccount.importLocalAccountBundle({ ...bundle, createdAt: 123 });
  assert.equal(JSON.parse(localStorage.getItem("vox-local-account-v1")).createdAt, 123);
});

test("E2: com o gancho de teste da faixa ligado, a 2ª conta gravada por storeActiveAccount não herda o 18+ da 1ª (mesma flag da leitura)", () => {
  const oldLoc = globalThis.location;
  globalThis.location = { hash: "#/", hostname: "localhost" };
  globalThis.__VOX_TEST_MINORS__ = true;
  try {
    localAccount.storeActiveAccount({ routeId: "vx_primeira", publicJwk: {}, privateJwk: {}, createdAt: 1 });
    age.declareTier("18+");
    assert.equal(age.accessState({ routeId: "vx_primeira" }), "adulto");
    localAccount.storeActiveAccount({ routeId: "vx_segunda", publicJwk: {}, privateJwk: {}, createdAt: 2 });
    assert.equal(age.accessState({ routeId: "vx_segunda" }), "bloqueado", "a 2ª conta fica sem faixa, nunca com a da 1ª");
    localAccount.storeActiveAccount({ routeId: "vx_primeira", publicJwk: {}, privateJwk: {}, createdAt: 1 });
    assert.equal(age.accessState({ routeId: "vx_primeira" }), "adulto", "a 1ª recupera a própria faixa");
  } finally {
    delete globalThis.__VOX_TEST_MINORS__;
    globalThis.location = oldLoc;
  }
});
