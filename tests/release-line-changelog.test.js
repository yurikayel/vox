/**
 * @file Compilação dos fragmentos no corte (`python scripts/release_line.py --changelog`): roda o processo Python numa
 * árvore temporária (`--root`) com repositório git de mentira. Casos: ordem do mais novo ao mais velho, repetição
 * exata, consumo dos fragmentos, segunda rodada sem nada a compilar, seção duplicada, fragmento inválido, `--dry-run`,
 * CRLF e `--summary`.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { rodaGit, exigeFilhoQueRespondeu } from "./helpers/processo-filho.mjs";

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "scripts", "release_line.py");
const SW = 'const CACHE_NAME = "vox-pwa-v7.176-x";\n';
const BASE = "# Changelog\n\nTexto.\n\n## [Não lançado]\n\n- Ficha: repetido\n\n## [2026-11-29] — SW `v7.175-y` (corte `develop → main`)\n\n- Velho: item antigo\n";
const SECAO = "## [2026-12-01] — SW `v7.176-x` (corte `develop → main`)";

/** Escolhe o executável do Python que responde (`python3` no Linux, `python` no Windows). */
const PYTHON = ["python3", "python"].find((p) => spawnSync(p, ["--version"], { encoding: "utf8" }).status === 0) || "python";

/** Cria a árvore de mentira e devolve o diretório; os fragmentos entram em commits com as datas dadas. */
function arvore(fragmentos, { changelog = BASE } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "release-changelog-"));
  rodaGit(dir, ["init", "-q"]);
  fs.mkdirSync(path.join(dir, "client"));
  fs.writeFileSync(path.join(dir, "client", "sw.js"), SW);
  fs.writeFileSync(path.join(dir, "README.md"), "readme intacto\n");
  fs.writeFileSync(path.join(dir, "CHANGELOG.md"), changelog);
  fs.mkdirSync(path.join(dir, "changelog.d"));
  fs.writeFileSync(path.join(dir, "changelog.d", "README.md"), "# fica\n");
  rodaGit(dir, ["add", "-A"]);
  rodaGit(dir, ["commit", "-q", "-m", "base"]);
  for (const [nome, texto, data] of fragmentos) {
    fs.writeFileSync(path.join(dir, "changelog.d", nome), texto);
    rodaGit(dir, ["add", "-A"]);
    const r = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", nome], {
      cwd: dir, encoding: "utf8", env: { ...process.env, GIT_COMMITTER_DATE: data, GIT_AUTHOR_DATE: data },
    });
    exigeFilhoQueRespondeu(r, `git commit ${nome}`, [0]);
  }
  return dir;
}

/** Roda `release_line.py --changelog` na árvore. */
function compila(dir, extra = []) {
  const r = spawnSync(PYTHON, [SCRIPT, "--changelog", "--root", dir, "--date", "2026-12-01", ...extra], {
    encoding: "utf8", env: { ...process.env, PYTHONIOENCODING: "utf-8" },
  });
  return exigeFilhoQueRespondeu(r, "release_line.py --changelog", [0, 1, 2]);
}

/** Lê um arquivo da árvore. */
const ler = (dir, ...partes) => fs.readFileSync(path.join(dir, ...partes), "utf8");

/** Roda o corpo com a árvore e apaga a pasta no fim. */
function comArvore(fragmentos, opcoes, corpo) {
  const dir = arvore(fragmentos, opcoes);
  try {
    corpo(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const DOIS = [
  ["velho-fragmento.md", "- Mesa: o mais velho\n- Ficha: repetido\n", "2026-11-30T10:00:00Z"],
  ["novo-fragmento.md", "- Perfil: o mais novo\n", "2026-12-01T10:00:00Z"],
];

test("release_line --changelog: a seção nova vem logo após Não lançado, do fragmento mais novo ao mais velho, sem repetição", () => {
  comArvore(DOIS, {}, (dir) => {
    const r = compila(dir);
    assert.equal(r.status, 0, r.stderr);
    const texto = ler(dir, "CHANGELOG.md");
    const esperado = `## [Não lançado]\n\n${SECAO}\n\n- Perfil: o mais novo\n- Mesa: o mais velho\n- Ficha: repetido\n\n## [2026-11-29]`;
    assert.ok(texto.includes(esperado), texto);
    assert.equal(texto.split("- Ficha: repetido").length - 1, 1, "o item repetido aparece uma vez");
    assert.ok(texto.includes("- Velho: item antigo"), "a seção antiga fica");
  });
});

test("release_line --changelog: os fragmentos lidos somem, o README da pasta e o da raiz ficam", () => {
  comArvore(DOIS, {}, (dir) => {
    compila(dir);
    assert.deepEqual(fs.readdirSync(path.join(dir, "changelog.d")), ["README.md"]);
    assert.equal(ler(dir, "README.md"), "readme intacto\n");
  });
});

test("release_line --changelog: a 2ª rodada diz que não há nada a compilar e não muda nada", () => {
  comArvore(DOIS, {}, (dir) => {
    compila(dir);
    const antes = ler(dir, "CHANGELOG.md");
    const r = compila(dir);
    assert.equal(r.status, 0);
    assert.match(r.stdout, /nada a compilar/);
    assert.equal(ler(dir, "CHANGELOG.md"), antes);
  });
});

test("release_line --changelog: com a seção do SW já presente e um fragmento novo, sai com 2 e não escreve", () => {
  comArvore(DOIS, {}, (dir) => {
    compila(dir);
    fs.writeFileSync(path.join(dir, "changelog.d", "outro-fragmento.md"), "- Mesa: depois do corte\n");
    const antes = ler(dir, "CHANGELOG.md");
    const r = compila(dir);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /já tem a seção/);
    assert.equal(ler(dir, "CHANGELOG.md"), antes);
    assert.ok(fs.existsSync(path.join(dir, "changelog.d", "outro-fragmento.md")), "o fragmento fica");
  });
});

test("release_line --changelog: fragmento inválido sai com 2 e não altera nem apaga nada", () => {
  const frags = [...DOIS, ["quebrado-aqui.md", "## Título\n- Ficha: ok\n", "2026-12-01T11:00:00Z"]];
  comArvore(frags, {}, (dir) => {
    const antes = ler(dir, "CHANGELOG.md");
    const r = compila(dir);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /quebrado-aqui\.md:1:/);
    assert.equal(ler(dir, "CHANGELOG.md"), antes);
    assert.equal(fs.readdirSync(path.join(dir, "changelog.d")).length, 4, "3 fragmentos e o README seguem lá");
  });
});

test("release_line --changelog --dry-run: mostra a seção e não muda o disco", () => {
  comArvore(DOIS, {}, (dir) => {
    const antes = ler(dir, "CHANGELOG.md");
    const r = compila(dir, ["--dry-run"]);
    assert.equal(r.status, 0, r.stderr);
    assert.ok(r.stdout.includes(SECAO), r.stdout);
    assert.equal(ler(dir, "CHANGELOG.md"), antes);
    assert.equal(fs.readdirSync(path.join(dir, "changelog.d")).length, 3);
  });
});

test("release_line --changelog: fragmento com CRLF sai em LF", () => {
  comArvore([["com-crlf-aqui.md", "- Mesa: um\r\n- Ficha: dois\r\n", "2026-12-01T10:00:00Z"]], {}, (dir) => {
    const r = compila(dir);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(ler(dir, "CHANGELOG.md").includes("\r"), false);
    assert.ok(ler(dir, "CHANGELOG.md").includes("- Mesa: um\n- Ficha: dois\n"));
  });
});

test("release_line --changelog --summary: a linha em itálico fica entre o cabeçalho e os itens", () => {
  comArvore(DOIS, {}, (dir) => {
    const r = compila(dir, ["--summary", "Mesa e cofre"]);
    assert.equal(r.status, 0, r.stderr);
    assert.ok(ler(dir, "CHANGELOG.md").includes(`${SECAO}\n\n*Mesa e cofre*\n\n- Perfil: o mais novo`));
  });
});

test("release_line --changelog: item de Não lançado sem fragmento também é compilado, e texto solto na seção é recusado", () => {
  comArvore([], {}, (dir) => {
    assert.equal(compila(dir).status, 0);
    assert.ok(ler(dir, "CHANGELOG.md").includes(`${SECAO}\n\n- Ficha: repetido\n`));
  });
  const solto = BASE.replace("- Ficha: repetido\n", "- Ficha: repetido\n\nTexto solto que não é item\n");
  comArvore([], { changelog: solto }, (dir) => {
    const r = compila(dir);
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /Texto solto/);
    assert.equal(ler(dir, "CHANGELOG.md"), solto);
  });
});

test("release_line: as opções do changelog sozinhas, sem --changelog, são recusadas", () => {
  const r = spawnSync(PYTHON, [SCRIPT, "--dry-run"], { encoding: "utf8", env: { ...process.env, PYTHONIOENCODING: "utf-8" } });
  exigeFilhoQueRespondeu(r, "release_line.py --dry-run", [0, 1, 2]);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /só valem com --changelog/);
});
