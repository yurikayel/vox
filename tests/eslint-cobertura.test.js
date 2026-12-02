/**
 * @file Cobertura do lint: todo código de produção do cliente passa pelas regras do ESLint. `client/aviso`, `client/embed`
 * e `client/boot-frame-guard.js` seguem as mesmas regras de `client/js`; `client/vendor` (terceiros) só as 3 regras de
 * eval. Cada pasta é conferida lintando um texto com o caminho de um arquivo real dela, pela API do ESLint.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { ESLint } from "eslint";

const eslint = new ESLint({ cwd: process.cwd() });

/** Rules que valem para o código do cliente e o texto que as quebra (um `ruleId` por linha de código). */
const CODIGO = {
  "no-eval": 'eval("1");',
  "no-new-func": 'new Function("return 1");',
  "no-implied-eval": 'setTimeout("x()", 0);',
  "no-undef": "const a = nomeSemImport;",
  eqeqeq: "const b = 1 == 2;",
  "no-unused-vars": "const naoUsada = 1;",
};

async function regrasQuebradas(filePath, codigo) {
  // Só conta o que é erro (severidade 2): aviso não quebra o validate.
  const [resultado] = await eslint.lintText(codigo, { filePath });
  return { ids: resultado.messages.filter((m) => m.severity === 2).map((m) => m.ruleId), ignorado: resultado.messages.some((m) => /ignored|no matching configuration/i.test(m.message)) };
}

const PASTAS_COM_TODAS_AS_REGRAS = [
  ["client/js", "client/js/app.js"],
  ["client/aviso", "client/aviso/aviso-link.js"],
  ["client/embed", "client/embed/vox-embed.js"],
  ["client/boot-frame-guard.js", "client/boot-frame-guard.js"],
];

for (const [nome, arquivo] of PASTAS_COM_TODAS_AS_REGRAS) {
  for (const [regra, codigo] of Object.entries(CODIGO)) {
    test(`lint: ${nome} aplica ${regra}`, async () => {
      const { ids, ignorado } = await regrasQuebradas(arquivo, codigo);
      assert.equal(ignorado, false, `${arquivo} não está coberto por nenhuma configuração do ESLint`);
      assert.ok(ids.includes(regra), `${arquivo}: esperava ${regra} em "${codigo}", veio ${JSON.stringify(ids)}`);
    });
  }
}

test("lint: o limite de tamanho de função também vale em aviso, embed e boot-frame-guard", async () => {
  const corpo = Array.from({ length: 40 }, (_, i) => `  console.log(${i});`).join("\n");
  const codigo = `export function longa() {\n${corpo}\n}\n`;
  for (const arquivo of ["client/aviso/aviso-link.js", "client/embed/vox-embed.js", "client/boot-frame-guard.js"]) {
    const { ids } = await regrasQuebradas(arquivo, codigo);
    assert.ok(ids.includes("max-lines-per-function"), `${arquivo}: função de 40 linhas devia estourar o limite de 30 (${JSON.stringify(ids)})`);
  }
});

test("lint: client/vendor só leva as 3 regras de eval (código de terceiros não segue as de tamanho nem de nomes)", async () => {
  const arquivo = "client/vendor/arweave-1.15.7.bundle.js";
  for (const regra of ["no-eval", "no-new-func", "no-implied-eval"]) {
    const { ids, ignorado } = await regrasQuebradas(arquivo, CODIGO[regra]);
    assert.equal(ignorado, false, "o vendor está coberto");
    assert.ok(ids.includes(regra), `${regra} vale no vendor`);
  }
  const { ids } = await regrasQuebradas(arquivo, `${CODIGO["no-undef"]}\n${CODIGO.eqeqeq}\n${CODIGO["no-unused-vars"]}`);
  assert.deepEqual(ids, [], "as demais regras não se aplicam ao código de terceiros");
});
