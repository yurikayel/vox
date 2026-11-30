/**
 * @file F108-0: o `routeId` é a única identidade de cada conta, então o dado de uma conta leva o `routeId` na chave do
 * armazenamento (`accountKey`). Teste de classe com 2 contas no mesmo aparelho: o dado gravado pela conta A não é lido pela B,
 * limpar uma conta não toca a outra, e a primitiva NUNCA cai na chave global (sem conta, ela lança). A auditoria estática acha
 * as chaves sem escopo (e não deixa a lista crescer: "não piora").
 */
import "./setup.js";
import test, { afterEach } from "node:test";
import assert from "node:assert/strict";
import * as localAccount from "../client/js/identity/index.js";
import { accountKey, activeAccountKey, parseAccountKey, dropAccountKeys, isRouteId, ACCOUNT_SCOPED_KEYS } from "../client/js/identity/account-key.js";
import { classifyKey, compareToBaseline, findingId, scanSource, unscopedIds } from "../scripts/account-keys-lib.mjs";
import { main as auditMain } from "../scripts/account-keys-audit.mjs";

const A = "vx_AAAAAAAAAAAAAAAAAAAA";
const B = "vx_BBBBBBBBBBBBBBBBBBBB";

afterEach(() => { localStorage.clear(); });

test("a chave com escopo leva o routeId e dá para desfazê-la", () => {
  assert.equal(accountKey("vox-contacts-v1", A), `vox-contacts-v1:${A}`);
  assert.notEqual(accountKey("vox-contacts-v1", A), accountKey("vox-contacts-v1", B));
  assert.deepEqual(parseAccountKey(accountKey("vox-contacts-v1", A)), { base: "vox-contacts-v1", routeId: A });
  assert.equal(parseAccountKey("vox-contacts-v1"), null, "chave global não tem escopo");
  assert.equal(parseAccountKey("vox-x:abc"), null, "o que vem depois dos dois pontos precisa ser um routeId");
});

test("sem conta válida a primitiva lança, nunca devolve a chave global", () => {
  for (const ruim of ["", null, undefined, "vx_curto", "VX_AAAAAAAAAAAAAAAAAAAA", "vx_AAAAAAAAAAAAAAAAAAAA:x", 42]) {
    assert.throws(() => accountKey("vox-contacts-v1", ruim), RangeError, `routeId ${String(ruim)}`);
  }
  assert.throws(() => accountKey("", A), TypeError);
  localAccount.wipeLocalAccount();
  assert.throws(() => activeAccountKey("vox-contacts-v1"), RangeError, "sem conta ativa não há chave");
});

test("os routeId reais das contas têm a forma que a primitiva aceita", async () => {
  localAccount.wipeLocalAccount();
  const conta = await localAccount.ensureLocalAccount();
  assert.equal(isRouteId(conta.routeId), true, conta.routeId);
  assert.equal(activeAccountKey("vox-x"), `vox-x:${conta.routeId}`);
});

test("duas contas no mesmo aparelho: o dado de A não aparece para B, e limpar uma conta não toca a outra", async () => {
  localAccount.wipeLocalAccount();
  const a = (await localAccount.ensureLocalAccount()).routeId;
  localStorage.setItem(activeAccountKey("vox-contacts-v1"), JSON.stringify(["contato-da-a"]));
  localStorage.setItem(activeAccountKey("vox-pix-key-v1"), "pix-da-a");
  const b = (await localAccount.createAdditionalAccount({ displayName: "Conta B" })).routeId;
  assert.notEqual(a, b);
  assert.equal(localAccount.getCachedRouteIdSync(), b, "a B é a ativa");
  assert.equal(localStorage.getItem(activeAccountKey("vox-contacts-v1")), null, "a B não vê os contatos da A");
  localStorage.setItem(activeAccountKey("vox-contacts-v1"), JSON.stringify(["contato-da-b"]));
  assert.deepEqual(JSON.parse(localStorage.getItem(accountKey("vox-contacts-v1", a))), ["contato-da-a"], "o da A segue lá");
  assert.equal(dropAccountKeys(a), 2, "limpar a A tira só as 2 chaves dela");
  assert.equal(localStorage.getItem(accountKey("vox-contacts-v1", a)), null);
  assert.deepEqual(JSON.parse(localStorage.getItem(accountKey("vox-contacts-v1", b))), ["contato-da-b"], "a B fica como estava");
  assert.equal(dropAccountKeys("lixo"), 0);
});

test("a lista do que deve ganhar escopo não tem repetição nem chave já com escopo", () => {
  assert.equal(new Set(ACCOUNT_SCOPED_KEYS).size, ACCOUNT_SCOPED_KEYS.length);
  assert.ok(ACCOUNT_SCOPED_KEYS.every((k) => parseAccountKey(k) === null));
  assert.ok(Object.isFrozen(ACCOUNT_SCOPED_KEYS));
});

test("auditoria: separa chave com escopo, do aparelho e sem escopo, e resolve constantes e prefixos", () => {
  const achados = scanSource("app/x.js", `
    const PIX = "vox-pix-key-v1";
    localStorage.getItem("vox-contacts-v1");
    globalThis.localStorage.setItem(PIX, "1");
    localStorage.removeItem(accountKey("vox-contacts-v1", id));
    localStorage.getItem(activeAccountKey(PIX));
    localStorage.getItem("vox-color-mode");
    localStorage.getItem("vox-pwa-install");
    sessionStorage.getItem(\`vox-tmp-\${n}\`);
    localStorage.getItem("vox-" + nome);
    indexedDB.open("vox-meu-db");
    fetch(\`/inbox/\${addr}\`);
    store.getItem("nao-conta");
  `);
  const por = (k) => achados.find((f) => f.key === k);
  assert.equal(por("vox-contacts-v1").class, "sem-escopo");
  assert.equal(por("vox-pix-key-v1").class, "sem-escopo", "a constante do módulo é resolvida");
  assert.equal(por("vox-contacts-v1:<conta>").class, "conta");
  assert.equal(por("vox-pix-key-v1:<conta>").class, "conta");
  assert.equal(por("vox-color-mode").class, "aparelho");
  assert.equal(por("vox-pwa-install").class, "aparelho", "prefixo do aparelho");
  assert.equal(por("vox-tmp-<n>").kind, "sessionStorage");
  assert.equal(por("vox-<nome>").class, "sem-escopo", "chave montada com variável fica com o nome dela entre <>");
  assert.equal(por("vox-meu-db").kind, "indexedDB");
  assert.equal(achados.find((f) => f.kind === "relay").class, "sem-escopo");
  assert.ok(!achados.some((f) => f.key === "nao-conta"), "só localStorage e sessionStorage entram");
  assert.equal(classifyKey("vox-x", true), "conta");
});

test("auditoria: 'não piora' — o que é novo reprova, o que sumiu passa", () => {
  const base = ["a.js|localStorage|k1", "b.js|localStorage|k2"];
  assert.deepEqual(compareToBaseline(base, base), { added: [], removed: [] });
  assert.deepEqual(compareToBaseline([...base, "c.js|localStorage|k3"], base).added, ["c.js|localStorage|k3"]);
  assert.deepEqual(compareToBaseline([base[0]], base), { added: [], removed: [base[1]] });
  assert.equal(findingId({ file: "a.js", kind: "localStorage", key: "k" }), "a.js|localStorage|k");
  assert.deepEqual(unscopedIds([{ file: "a", kind: "k", key: "x", class: "sem-escopo" }, { file: "a", kind: "k", key: "x", class: "sem-escopo" }, { file: "b", kind: "k", key: "y", class: "conta" }]), ["a|k|x"]);
});

test("o cliente de hoje cabe no baseline (nenhuma chave nova sem escopo)", () => {
  const log = console.log;
  const err = console.error;
  const linhas = [];
  console.log = () => {};
  console.error = (m) => linhas.push(m);
  try {
    assert.equal(auditMain([]), 0, linhas.join("\n"));
  } finally {
    console.log = log;
    console.error = err;
  }
});
