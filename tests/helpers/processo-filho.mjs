/**
 * @file Processo filho nos testes de CLI: separa "o filho não respondeu" (não rodou, morreu por sinal, caiu com um
 * código de falha do sistema, ou o git do preparo falhou) de "o filho respondeu algo diferente do esperado". Sob carga o
 * Windows derruba spawns (`spawnSync git UNKNOWN`, 0xC0000409); sem esta separação o teste falhava com `JSON.parse(undefined)`
 * ou "Command failed" sem causa. A mensagem diz qual dos dois casos é, sem tentar de novo às cegas.
 */
import { spawnSync } from "node:child_process";

/** Mostra o código de saída; acima de 255 também em hexadecimal (0xC0000409 vira legível). */
function codigoLegivel(status) {
  return status > 255 ? `${status} (0x${status.toString(16).toUpperCase()})` : String(status);
}

/** Resume a saída de erro do filho para a mensagem (vazia vira aviso explícito). */
function stderrDe(r) {
  const texto = String(r.stderr ?? "").trim();
  return texto ? texto.slice(0, 400) : "(stderr vazio)";
}

/**
 * Garante que o filho respondeu: rodou, não foi morto por sinal e saiu com um código dos esperados. Um código esperado
 * mas diferente do que o teste quer (a catraca reprovou em vez de aprovar) passa por aqui e é o `assert` do teste que
 * o julga; o que não passa é o filho que nem chegou a responder.
 * @param {{ error?: Error, signal?: string|null, status?: number|null, stderr?: unknown }} r Resultado de `spawnSync`.
 * @param {string} rotulo O que foi executado, para a mensagem.
 * @param {number[]} [esperados] Códigos de saída que o programa usa para responder.
 * @returns {object} O mesmo `r`.
 */
export function exigeFilhoQueRespondeu(r, rotulo, esperados = [0, 1, 2]) {
  if (r.error) throw new Error(`${rotulo}: o processo não rodou (${r.error.code ?? r.error.message}); falha do ambiente, não da resposta do programa.`);
  if (r.signal) throw new Error(`${rotulo}: o processo foi morto pelo sinal ${r.signal} antes de responder; falha do ambiente. ${stderrDe(r)}`);
  if (!esperados.includes(r.status)) {
    throw new Error(`${rotulo}: o processo caiu com o código ${codigoLegivel(r.status)}, fora dos que o programa usa para responder (${esperados.join(", ")}); falha do processo, não da resposta. ${stderrDe(r)}`);
  }
  return r;
}

/**
 * Lê a saída do filho como JSON. Saída vazia ou que não é JSON falha dizendo o código, o stderr e o começo da saída, em
 * vez de um `SyntaxError` de `JSON.parse(undefined)`.
 * @param {{ stdout?: unknown, status?: number|null, stderr?: unknown }} r Resultado de `spawnSync` já checado.
 * @param {string} rotulo O que foi executado, para a mensagem.
 * @returns {any} O valor JSON.
 */
export function jsonDoFilho(r, rotulo) {
  const texto = typeof r.stdout === "string" ? r.stdout : "";
  if (!texto.trim()) throw new Error(`${rotulo}: a saída veio vazia (código ${r.status}); o filho não imprimiu o JSON esperado. ${stderrDe(r)}`);
  try {
    return JSON.parse(texto);
  } catch {
    throw new Error(`${rotulo}: a saída não é JSON (código ${r.status}): ${texto.slice(0, 200)}`);
  }
}

/**
 * Roda `git` num repositório temporário e falha com a causa quando não dá: o comando, o código e o stderr (que o preparo
 * antigo descartava).
 * @param {string} dir Diretório do repositório.
 * @param {string[]} args Argumentos do git.
 * @returns {string} A saída padrão.
 */
export function rodaGit(dir, args) {
  const r = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: dir, encoding: "utf8" });
  const rotulo = `git ${args.join(" ")}`;
  exigeFilhoQueRespondeu(r, rotulo, [0, 1, 128]); // 128: erro fatal do git (não é repositório, ref inexistente), uma resposta
  if (r.status !== 0) throw new Error(`${rotulo}: o git recusou (código ${r.status}). ${stderrDe(r)}`);
  return r.stdout;
}

/**
 * Roda um script com o Node (`process.execPath`) e confirma que o filho respondeu; o `assert` do teste julga o resto.
 * @param {string[]} args Argumentos do Node: o script e as opções dele.
 * @param {object} [opts] Opções do `spawnSync` (`cwd`, `env`...); `encoding` é `utf8` por padrão.
 * @param {number[]} [esperados] Códigos de saída que o programa usa para responder.
 * @returns {import("node:child_process").SpawnSyncReturns<string>} O resultado de `spawnSync`.
 */
export function rodaNode(args, opts = {}, esperados = [0, 1, 2]) {
  const r = spawnSync(process.execPath, args, { encoding: "utf8", ...opts });
  const rotulo = `node ${args.map((a) => String(a).replace(/^.*[\\/]/, "")).join(" ")}`.slice(0, 160);
  return exigeFilhoQueRespondeu(r, rotulo, esperados);
}
