/**
 * @file Guarda dos fragmentos de changelog (`scripts/check-changelog.mjs`): regras puras do `verdict` e do `lintFragment`,
 * e um repositório git de mentira que roda o script de ponta a ponta. Casos: edição direta do `CHANGELOG.md` (aviso ou
 * erro), formato do fragmento, apagar e renomear fora do corte, o `README.md` da pasta, aviso de ausência e a saída do processo.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { verdict, lintFragment, isFragmentPath } from "../scripts/check-changelog.mjs";
import { rodaGit, rodaNode } from "./helpers/processo-filho.mjs";

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "scripts", "check-changelog.mjs");
const BOM = "﻿";
const OK_TEXT = "- Ficha: o erro aparece junto do campo.\n";

/** Leitor de arquivos por mapa; caminho ausente devolve `null`. */
const lerDe = (mapa) => (p) => (p in mapa ? mapa[p] : null);

test("check-changelog: PR que só edita CHANGELOG.md reprova com o bloqueio ligado e cita changelog.d/", () => {
  const r = verdict([{ status: "M", path: "CHANGELOG.md" }], "fix/x", lerDe({}), { blockChangelogEdit: true });
  assert.equal(r.ok, false);
  assert.match(r.headline, /changelog\.d\//);
});

test("check-changelog: o mesmo PR com o bloqueio desligado passa e deixa 1 nota", () => {
  const r = verdict([{ status: "M", path: "CHANGELOG.md" }], "fix/x", lerDe({}), { blockChangelogEdit: false });
  assert.equal(r.ok, true);
  assert.equal(r.notes.length, 1);
  assert.match(r.notes[0], /changelog\.d\//);
});

test("check-changelog: o bloqueio vem desligado por padrão (a fila aberta continua passando)", () => {
  assert.equal(verdict([{ status: "M", path: "CHANGELOG.md" }], "fix/x", lerDe({})).ok, true);
});

test("check-changelog: branch de corte pode editar o CHANGELOG.md e apagar fragmentos", () => {
  const changes = [
    { status: "M", path: "CHANGELOG.md" },
    { status: "D", path: "changelog.d/um-fragmento.md" },
    { status: "D", path: "changelog.d/dois-fragmentos.md" },
    { status: "D", path: "changelog.d/tres-fragmentos.md" },
  ];
  const r = verdict(changes, "chore/release-pwa-v7.177", lerDe({}), { blockChangelogEdit: true });
  assert.equal(r.ok, true);
  assert.deepEqual(r.errors, []);
});

test("check-changelog: o PR que altera docs/release-metadata.json também é corte", () => {
  const changes = [{ status: "D", path: "changelog.d/um-fragmento.md" }, { status: "M", path: "docs/release-metadata.json" }];
  assert.equal(verdict(changes, "feat/x", lerDe({})).ok, true);
});

test("check-changelog: cabeçalho, falta de espaço, área com ':' e arquivo vazio dão 4 erros com a linha", () => {
  const casos = {
    "changelog.d/com-titulo.md": "## Título\n",
    "changelog.d/sem-espaco.md": "-sem espaço: texto\n",
    "changelog.d/area-com-dois-pontos.md": "- a:b: texto\n",
    "changelog.d/vazio.md": "",
  };
  const changes = Object.keys(casos).map((p) => ({ status: "A", path: p }));
  const r = verdict(changes, "feat/x", lerDe(casos));
  assert.equal(r.ok, false);
  assert.equal(r.errors.length, 4);
  for (const p of Object.keys(casos)) assert.ok(r.errors.some((e) => e.startsWith(`${p}:1:`)), `${p} sem erro com a linha`);
});

test("check-changelog: o número da linha do erro é o da linha ruim, não o da primeira", () => {
  const r = lintFragment("- Ficha: certo\n\nlinha solta\n");
  assert.deepEqual(r.errors.map((e) => e.line), [3]);
});

test("check-changelog: fragmento válido com 2 entradas e uma linha vazia no meio", () => {
  const r = lintFragment("- Ficha: um\n\n- Mesa: dois\n");
  assert.equal(r.ok, true);
  assert.equal(r.entries.length, 2);
});

test("check-changelog: CRLF é aceito e BOM não", () => {
  assert.equal(lintFragment("- Ficha: um\r\n- Mesa: dois\r\n").ok, true);
  const r = lintFragment(`${BOM}- Ficha: um\n`);
  assert.equal(r.ok, false);
  assert.match(r.errors[0].message, /BOM/);
});

test("check-changelog: texto de 1.600 caracteres passa e de 1.601 não; área de 80 passa e de 81 não", () => {
  assert.equal(lintFragment(`- Ficha: ${"x".repeat(1600)}\n`).ok, true);
  assert.equal(lintFragment(`- Ficha: ${"x".repeat(1601)}\n`).ok, false);
  assert.equal(lintFragment(`- ${"a".repeat(80)}: texto\n`).ok, true);
  assert.equal(lintFragment(`- ${"a".repeat(81)}: texto\n`).ok, false);
  assert.equal(lintFragment("- A: texto\n").ok, false, "área de 1 caractere");
});

test("check-changelog: o slug do nome precisa casar o padrão", () => {
  const changes = [{ status: "A", path: "changelog.d/Maiuscula.md" }, { status: "A", path: "changelog.d/ab.md" }];
  const r = verdict(changes, "feat/x", lerDe({ "changelog.d/Maiuscula.md": OK_TEXT, "changelog.d/ab.md": OK_TEXT }));
  assert.equal(r.ok, false);
  assert.equal(r.errors.length, 2);
});

test("check-changelog: fragmento apagado fora do corte reprova e renomeado também (o caminho antigo)", () => {
  const apagado = verdict([{ status: "D", path: "changelog.d/um-fragmento.md" }], "feat/x", lerDe({}));
  assert.equal(apagado.ok, false);
  const renomeado = verdict(
    [{ status: "R", path: "changelog.d/novo-nome.md", oldPath: "changelog.d/nome-antigo.md" }],
    "feat/x",
    lerDe({ "changelog.d/novo-nome.md": OK_TEXT }),
  );
  assert.equal(renomeado.ok, false);
  assert.ok(renomeado.errors.some((e) => e.startsWith("changelog.d/nome-antigo.md")));
});

test("check-changelog: o README.md da pasta não é fragmento e não é conferido", () => {
  assert.equal(isFragmentPath("changelog.d/README.md"), false);
  assert.equal(isFragmentPath("changelog.d/outro.txt"), false);
  assert.equal(isFragmentPath("changelog.d/sub/x.md"), false);
  assert.equal(isFragmentPath("changelog.d/um-fragmento.md"), true);
  const r = verdict([{ status: "M", path: "changelog.d/README.md" }], "feat/x", lerDe({ "changelog.d/README.md": "# Título\n" }));
  assert.equal(r.ok, true);
  assert.deepEqual(r.notes, []);
});

test("check-changelog: mexer em client/ ou relay/ sem fragmento só avisa; com fragmento não avisa", () => {
  const sem = verdict([{ status: "M", path: "client/js/x.js" }], "feat/x", lerDe({}));
  assert.equal(sem.ok, true);
  assert.equal(sem.notes.length, 1);
  const rel = verdict([{ status: "M", path: "relay/server.py" }], "feat/x", lerDe({}));
  assert.equal(rel.notes.length, 1);
  const com = verdict(
    [{ status: "M", path: "client/js/x.js" }, { status: "A", path: "changelog.d/um-fragmento.md" }],
    "feat/x",
    lerDe({ "changelog.d/um-fragmento.md": OK_TEXT }),
  );
  assert.equal(com.ok, true);
  assert.equal(com.notes.length, 0);
  assert.equal(verdict([{ status: "M", path: "docs/x.md" }], "feat/x", lerDe({})).notes.length, 0, "docs não pede fragmento");
});

test("check-changelog: fragmento que não dá para ler reprova com o caminho", () => {
  const r = verdict([{ status: "A", path: "changelog.d/sumiu-do-disco.md" }], "feat/x", lerDe({}));
  assert.equal(r.ok, false);
  assert.match(r.errors[0], /sumiu-do-disco\.md.*ler/);
});

test("check-changelog (processo): fragmento inválido imprime o título FALHOU e sai com 1; válido sai com 0", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "check-changelog-"));
  try {
    rodaGit(dir, ["init", "-q", "-b", "develop"]);
    fs.writeFileSync(path.join(dir, "README.md"), "base\n");
    rodaGit(dir, ["add", "-A"]);
    rodaGit(dir, ["commit", "-q", "-m", "base"]);
    rodaGit(dir, ["checkout", "-q", "-b", "feat/x"]);
    fs.mkdirSync(path.join(dir, "changelog.d"));
    fs.writeFileSync(path.join(dir, "changelog.d", "um-fragmento.md"), "## Título\n");
    rodaGit(dir, ["add", "-A"]);
    rodaGit(dir, ["commit", "-q", "-m", "fragmento"]);
    const env = { ...process.env, BASE_REF: "develop", HEAD_REF: "feat/x" };
    const ruim = rodaNode([SCRIPT], { cwd: dir, env });
    assert.equal(ruim.status, 1);
    assert.match(ruim.stdout, /## Notas de lançamento: FALHOU/);
    assert.match(ruim.stdout, /changelog\.d\/um-fragmento\.md:1:/);
    fs.writeFileSync(path.join(dir, "changelog.d", "um-fragmento.md"), OK_TEXT);
    rodaGit(dir, ["commit", "-q", "-am", "corrige"]);
    const certo = rodaNode([SCRIPT], { cwd: dir, env });
    assert.equal(certo.status, 0);
    assert.match(certo.stdout, /## Notas de lançamento: OK/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
