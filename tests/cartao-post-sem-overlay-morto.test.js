/**
 * @file Trava a remoção do overlay de ações do post: o markup dele deixou de ser gerado e sobraram só o estilo, o tratador
 * de clique e dois seletores, que nada alcançava. Nenhum arquivo de código de `client/` pode voltar a citar essas classes nem o tratador.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const CLIENT = join(dirname(fileURLToPath(import.meta.url)), "..", "client");
const TEXTO = /\.(?:js|mjs|css|html|json|webmanifest)$/;
/** `.post-overlay` só como classe inteira: `post-overlay.js` e classes como `post-overlay-x` não contam. */
const PROIBIDOS = [
  /post-actions-overlay/,
  /post-overlay-actions-more/,
  /attachPostOverlayActionMenuHandlers/,
  /\.post-overlay(?![\w.-])/
];

/**
 * Lista os arquivos de texto de uma pasta, descendo nas subpastas.
 *
 * @param {string} dir Pasta inicial.
 * @returns {string[]}
 */
function arquivosDeTexto(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return arquivosDeTexto(p);
    return TEXTO.test(e.name) ? [p] : [];
  });
}

test("cartão de post: nenhum resto do overlay de ações em client/", () => {
  const arquivos = arquivosDeTexto(CLIENT);
  assert.ok(arquivos.length > 100, "a varredura precisa alcançar client/");
  const achados = [];
  for (const arquivo of arquivos) {
    const linhas = readFileSync(arquivo, "utf8").split("\n");
    linhas.forEach((linha, i) => {
      if (PROIBIDOS.some((re) => re.test(linha))) achados.push(`${relative(CLIENT, arquivo)}:${i + 1}`);
    });
  }
  assert.deepEqual(achados, []);
});
