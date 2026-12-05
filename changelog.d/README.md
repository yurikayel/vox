# changelog.d — notas de lançamento por PR

Cada PR com mudança visível ao usuário cria **um arquivo** aqui, em vez de editar o `CHANGELOG.md` (que dava conflito em toda a fila de PRs).

## Como escrever

- Caminho: `changelog.d/<slug>.md`. O `slug` casa `^[a-z0-9][a-z0-9-]{2,79}$`; o recomendado é o nome da branch com `/` trocado por `-` (`fix/dm-rascunho` vira `fix-dm-rascunho.md`).
- Conteúdo: UTF-8 sem BOM, uma ou mais entradas, uma por linha, no formato `- Área: texto`. Linha vazia é permitida. Cabeçalho (`#`) não é.
- A área tem de 2 a 80 caracteres e não leva `:`. O texto tem até 1.600 caracteres e começa com algo que não é espaço.

```
- Ficha: o erro de "Adicionar ação" aparece junto do campo e some ao corrigir.
```

## O que acontece depois

- No CI, `node scripts/check-changelog.mjs` confere o formato (reprova fragmento inválido, e apagar ou renomear fragmento fora do corte) e avisa quando `client/` ou `relay/` mudam sem fragmento. Por enquanto editar o `CHANGELOG.md` à mão só gera aviso.
- No corte, `python scripts/release_line.py --changelog [--summary "texto"] [--dry-run]` junta os fragmentos (e o que ainda estiver em *Não lançado*) numa seção datada do `CHANGELOG.md`, tira as repetições exatas e apaga os fragmentos lidos. `--dry-run` mostra a seção sem escrever.

Este `README.md` não é fragmento e fica.
