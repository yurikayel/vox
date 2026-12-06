# Gênero da marca nos textos

> **Status:** canônico (norma) · **Owner:** mantenedor / revisor · **Revisado:** 2026-12

A marca **Vox** é feminina: "a Vox", "da Vox", "na Vox", "à Vox", "pela Vox", "numa Vox". **subVersus** é masculino: "o subVersus", "do subVersus". O `npm run audit:brand` (parte do `npm run validate` e do CI) reprova o contrário nos textos que a pessoa lê.

## O que é checado

- `client/**` (`.js` e `.html`) e `README.md`, linha a linha.
- Reprova: `o/do/no/ao/pelo/num/dum Vox` (maiúsculo incluído) e `a/da/na/pela/à subVersus`.
- Não conta: `LICENSE`, nomes de arquivo, URLs, identificadores (o padrão exige espaço entre artigo e marca) e nome composto com gênero próprio, em que "Vox" é seguido de palavra com inicial maiúscula (`o Vox Relay`, `no Vox Populi`).

## Exceções

1. **Frase exata** em [`scripts/brand-gender.allow.json`](../../scripts/brand-gender.allow.json), com o motivo. Só vale para o que não é a marca sozinha (nome de terceiro, citação literal, atribuição de licença). Nunca para fazer texto da interface passar.
2. **Dívida** em [`scripts/brand-gender-debt.json`](../../scripts/brand-gender-debt.json): catraca por arquivo, que só diminui. Para pagar, corrija o texto e rode `npm run audit:brand -- --prune`.

O detector e a varredura são testados em `tests/brand-gender-audit.test.js`.
