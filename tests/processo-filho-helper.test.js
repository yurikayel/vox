/**
 * @file O helper de processo filho dos testes de CLI separa "o filho não respondeu" (não rodou, sinal, código de falha do
 * sistema como 0xC0000409, git do preparo que falhou) de "o filho respondeu outra coisa" (a catraca reprovou): o primeiro
 * falha com mensagem que diz a causa, sem `SyntaxError` de `JSON.parse(undefined)`; o segundo passa para o `assert` do teste.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { exigeFilhoQueRespondeu, jsonDoFilho, rodaGit } from "./helpers/processo-filho.mjs";

const falha = (re) => (e) => !(e instanceof SyntaxError) && re.test(e.message);
const filho = (codigo, saida = "") => spawnSync(process.execPath, ["-e", `process.stdout.write(${JSON.stringify(saida)}); process.exit(${codigo})`], { encoding: "utf8" });

test("a) resposta do programa (0, 1 ou 2) passa para o assert do teste, inclusive a reprovação", () => {
  for (const status of [0, 1, 2]) {
    const r = { status, stdout: "x", stderr: "" };
    assert.equal(exigeFilhoQueRespondeu(r, "catraca"), r);
  }
});

test("b) filho que caiu com código de falha do sistema falha dizendo o código em hexadecimal e que não foi resposta", () => {
  assert.throws(() => exigeFilhoQueRespondeu({ status: 3221226505, stderr: "" }, "catraca"), falha(/catraca.*3221226505 \(0xC0000409\).*falha do processo, não da resposta/));
});

test("c) código fora dos esperados, mesmo pequeno, é queda e não resposta (processo real)", () => {
  assert.throws(() => exigeFilhoQueRespondeu(filho(7), "catraca"), falha(/código 7.*fora dos que o programa usa/));
});

test("d) processo que não chegou a rodar (spawn falhou) diz o código do erro e que é do ambiente", () => {
  const e = Object.assign(new Error("spawnSync x UNKNOWN"), { code: "UNKNOWN" });
  assert.throws(() => exigeFilhoQueRespondeu({ error: e, status: null, stdout: null }, "catraca"), falha(/não rodou \(UNKNOWN\).*falha do ambiente/));
});

test("e) processo morto por sinal diz o sinal e o stderr", () => {
  assert.throws(() => exigeFilhoQueRespondeu({ signal: "SIGKILL", status: null, stderr: "sem memória" }, "catraca"), falha(/sinal SIGKILL.*sem memória/));
});

test("f) saída vazia ou ausente falha dizendo isso, com o código e o stderr, e nunca com SyntaxError", () => {
  for (const stdout of [undefined, null, "", "  \n"]) {
    assert.throws(() => jsonDoFilho({ stdout, status: 1, stderr: "boom" }, "catraca --json"), falha(/a saída veio vazia \(código 1\).*boom/));
  }
});

test("g) saída que não é JSON mostra o começo dela; JSON válido volta como objeto", () => {
  assert.throws(() => jsonDoFilho({ stdout: "Error: Cannot find module", status: 1 }, "catraca --json"), falha(/não é JSON \(código 1\): Error: Cannot find module/));
  assert.deepEqual(jsonDoFilho({ stdout: '{"files":3}', status: 1 }, "catraca --json"), { files: 3 });
});

test("h) filho real que imprime JSON e reprova (código 1) é lido normalmente", () => {
  const r = exigeFilhoQueRespondeu(filho(1, '{"violations":{}}'), "catraca");
  assert.deepEqual(jsonDoFilho(r, "catraca --json"), { violations: {} });
});

test("i) git do preparo que o repositório recusa mostra o comando, o código e o stderr do git", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "filho-"));
  try {
    rodaGit(dir, ["init", "-q"]);
    assert.throws(() => rodaGit(dir, ["checkout", "-q", "ramo-que-nao-existe"]), falha(/git checkout -q ramo-que-nao-existe: o git recusou \(código 1\)\. .*ramo-que-nao-existe/s));
    assert.equal(rodaGit(dir, ["rev-parse", "--is-inside-work-tree"]).trim(), "true");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("j) git que nem roda (diretório que não existe) falha como falha do ambiente, não como recusa", () => {
  const sumido = path.join(os.tmpdir(), `filho-sumido-${process.pid}-${Date.now()}`);
  assert.throws(() => rodaGit(sumido, ["status"]), falha(/git status: o processo não rodou \(ENOENT\).*falha do ambiente/));
});
