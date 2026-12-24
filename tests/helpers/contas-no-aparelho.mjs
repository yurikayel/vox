/**
 * @file Apoio dos testes de dados por conta: aparelho novo ou atualizado, o que cada conta vê, cota cheia e remoção pelo Perfil.
 * @module tests/helpers/contas-no-aparelho
 */
import "../setup.js";
import assert from "node:assert/strict";
import { installDom, makeEl, withToasts } from "./cov-t3-dom.mjs";

export const account = await import("../../client/js/identity/index.js");
export const contacts = await import("../../client/js/contacts.js");
export const social = await import("../../client/js/social.js");
export const linked = await import("../../client/js/linked-accounts-format.js");
export const oauth = await import("../../client/js/oauth-profile.js");
export const profileAccount = await import("../../client/js/app/profile-screen-account.js");
export const onboarding = await import("../../client/js/app/onboarding.js");
export const vault = await import("../../client/js/vault/index.js");
export const notify = await import("../../client/js/contact-notify.js");
export const notifyFlow = await import("../../client/js/app/contact-notify-flow.js");
export const people = await import("../../client/js/app/screens-people.js");

export const OWNER_KEY = "vox-unowned-data-owner-v1";
/** O que a versão anterior deixou no aparelho, sem conta. */
export const LEGACY = {
  "vox-contacts-v1": JSON.stringify([{ routeId: "vx_amiga", label: "Amiga", addedAt: 5, editedAt: 5, deleted: false }]),
  "vox-liked-posts": '["p1"]',
  "vox-saved-posts": '["p2"]',
  "vox-starred-posts": '["p3"]',
  "vox-watched-profiles": '["vx_seguida"]',
  "vox-pinned-posts": '{"vx_perfil":"p4"}',
  "vox-profile-readme": "Oi, eu sou a dona",
  "vox-profile-github": "dona-dev",
  "vox-liked-comments": '["c1"]',
  "vox-explode-counts": '{"p5":2}',
};
export const EMPTY = {
  contatos: [], curtida: false, salvos: [], estrelas: [], acompanha: [], fixado: "", apresentacao: "", github: "",
  sugerido: "", comentario: false, compartilhados: 0,
};
export const FULL = {
  contatos: ["vx_amiga"], curtida: true, salvos: ["p2"], estrelas: ["p3"], acompanha: ["vx_seguida"], fixado: "p4",
  apresentacao: "Oi, eu sou a dona", github: "dona-dev", sugerido: "dona-dev", comentario: true, compartilhados: 2,
};

/** Tudo o que a conta ativa vê, pelas funções que as telas usam. */
export const seen = () => ({
  contatos: contacts.listContacts().map((c) => c.routeId),
  curtida: social.isLiked("p1"),
  salvos: social.getSavedPostIds(),
  estrelas: social.getStarredPostIds(),
  acompanha: social.getWatchedProfiles(),
  fixado: social.getPinnedPostId("vx_perfil"),
  apresentacao: social.getLocalReadme(),
  github: social.getLocalGithubHandle(),
  sugerido: linked.getSuggestedHandle("github"),
  comentario: social.isCommentReacted("c1"),
  compartilhados: social.getExplodesCount("p5"),
});

/** Preenche tudo pela interface pública, como a pessoa faria. */
export function fillAll() {
  contacts.addContact("vx_amiga", "Amiga");
  social.toggleLike("p1");
  social.toggleSave("p2");
  social.toggleStar("p3");
  social.toggleWatch("vx_seguida");
  social.setPinnedPostId("vx_perfil", "p4");
  social.setLocalReadme("Oi, eu sou a dona");
  social.setLocalGithubHandle("dona-dev");
  social.toggleCommentReact("c1");
  social.recordExplosion("p5");
  social.recordExplosion("p5");
}

export const putLegacy = () => Object.entries(LEGACY).forEach(([k, v]) => localStorage.setItem(k, v));
export const assertLegacyIntact = () => Object.entries(LEGACY).forEach(([k, v]) => assert.equal(localStorage.getItem(k), v, k));
/** O que `app.js` faz ao abrir. */
export const openApp = () => social.claimUnownedData?.();
// E o que ele liga: a cada troca de conta, a mesma função.
account.onActiveAccountChange(openApp);

export async function freshDevice() {
  await account.wipeLocalAccount();
  localStorage.clear();
}

/** Aparelho atualizado: a conta A e os dados sem dono já existiam. */
export async function upgradedDevice() {
  await freshDevice();
  const a = (await account.ensureLocalAccount()).routeId;
  putLegacy();
  openApp();
  return a;
}

export const newAccount = async (displayName) => (await account.createAdditionalAccount({ displayName })).routeId;

/** Roda `fn` com o armazenamento recusando gravações (cota cheia). */
export function withFullStorage(fn) {
  const original = localStorage.setItem;
  localStorage.setItem = () => { throw Object.assign(new Error("cheio"), { name: "QuotaExceededError" }); };
  try {
    return fn();
  } finally {
    localStorage.setItem = original;
  }
}

/** Remove a conta pelo botão do Perfil, confirmando. */
export async function removeByProfile(active, target) {
  let question = "";
  await withToasts(async () => {
    const rm = makeEl({ dataset: { route: target } });
    installDom({ all: { ".btn-remove-vault-account": [rm] } });
    globalThis.confirm = (text) => { question = text; return true; };
    profileAccount.bindVaultAccountButtons(active, true, async () => {});
    await rm.fire("click");
  });
  return question;
}

export const PASS = "senha soberana de teste 2026";
export const inList = (id) => account.listVaultAccountsSync().some((c) => c.routeId === id);
export const contactIds = () => contacts.listContacts().map((c) => c.routeId).sort();

/** Conta com nome e Senha Soberana, guardada só no cofre: o aparelho volta a ser o de quem ainda não entrou. */
export async function vaultOnly(fill = () => {}) {
  await freshDevice();
  const id = (await account.ensureLocalAccount()).routeId;
  account.setDisplayName("Dona");
  fill();
  assert.equal((await vault.savePassphraseVault(PASS)).ok, true);
  return id;
}
