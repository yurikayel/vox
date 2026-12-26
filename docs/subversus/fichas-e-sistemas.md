# Fichas e sistemas

> **Status:** canônico · **Owner:** mantenedor · **Revisado:** 2026-12-06

[← Raiz](../../README.md) · [← Mesa presencial](./mesa-presencial.md)

Sistemas suportados: **Tormenta20**, **GURPS** e **5e**. A criação é **Rápida**, **Guiada** ou **importada** de `.voxchar`, em `#/dungeon/ficha/<id>`, com inventário, equipamentos e subida de nível.

"Ficha salva" só aparece depois de gravar no aparelho. Se a gravação falha (armazenamento cheio ou bloqueado), a tela diz o que fazer e o que foi digitado continua no formulário, até salvar, importar por cima ou tocar em "Descartar o que digitei". Mochila, ações, descansos e nível seguem a mesma regra: o aviso separa o que foi gravado, o que espera o Mestre e o que vale só nesta tela.

O endereço decide a ficha aberta, também depois de recarregar, e a mudança grava nela. Na primeira abertura depois de atualizar da v7.181, o endereço `#/dungeon/ficha/lyra` que ela deixava na barra abre a ficha ativa da campanha. O Grupo, no Acampamento, e a lista "Fichas da campanha", no Grimório, levam a cada ficha. Na mesa de outra pessoa, o jogador abre inteiras só as fichas dele; a de outra pessoa abre como resumo (nome, CA e a Vida que o Mestre deixa ver), sem botão que grave.

Importar um `.md` por cima de uma ficha ou nota que já existe troca só o que o arquivo traz. Na ficha ficam a mochila, o sistema, o dono, as reservas e o histórico; na nota, o quadro, o alfinete, a pasta e os anexos. Um `.canvas` com o nome de uma nota troca só o quadro dela e a deixa só para o Mestre. O segredo guardado fica, a não ser que o arquivo traga o bloco "Segredo do Mestre" editado. Se o arquivo traz segredo e nenhum texto, o texto que estava à vista também vai para o segredo. Citação depois do bloco, mesmo com linha em branco no meio, é segredo. O aviso diz quando o texto, o segredo ou as etiquetas ficaram por não estar no arquivo; `tags: []` tira as etiquetas. A linha ou a frase igual a uma do segredo guardado continua segredo, mesmo que o arquivo a traga no texto; o resto do parágrafo ou da lista fica à vista, e o aviso cita o que ficou escondido. Para mostrar o trecho, use Editar. Uma frase reescrita, um trecho com menos de 12 letras no meio de uma linha, ou uma frase do segredo dentro de outra maior não são reconhecidos. Um `%%` sem par ao lado do bloco de segredo esconde dali em diante. Texto novo depois do bloco segue público, e o aviso diz isso. Uma nota fechada no app não abre pelo arquivo: mostrar é escolha na própria nota. A particular continua particular. O aviso diz sempre quem vê a nota no fim. Se o id do arquivo é o da ficha de quem joga, o Acampamento pergunta antes: criar outra ficha, só do Mestre, trocar a dela ou não importar. O arquivo da ficha leva o sistema (`sistema:`), que vale para a ficha nova; a que já existe mantém o seu.

No Tormenta20 o atributo aparece e é editado como no livro (0, +2), e a ficha mostra PM em vez de espaços de magia. No arquivo `.md` ele segue como valor guardado (12 para +2).

O pacote `5e` usa só nomes e matemática do SRD 5.2, sob CC-BY-4.0; a atribuição completa está na [licença do README](../../README.md#licença). Os pacotes `t20` e `gurps4e` trazem apenas estrutura e matemática; textos e catálogos ficam com o jogador ([spec](../specs/ficha-personagem-brainstorm-v0.md), §9).
