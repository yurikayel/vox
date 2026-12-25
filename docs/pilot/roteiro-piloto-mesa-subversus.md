# Roteiro de piloto da mesa subVersus: mesa num aparelho só (sessão real de ~90 min)

> **Status:** canônico (roteiro a executar; nenhuma execução registrada ainda) · **Owner:** mantenedor · **Revisado:** 2026-12-14
> Complementa: [qualidade-e-evidencia.md](../process/qualidade-e-evidencia.md) (categorias de evidência) · [TESTES.md](../TESTES.md) (suíte automática) · [Estado e limitações](../produto/estado-e-limitacoes.md) (limites conhecidos) · [bug-tester.yml](../../.github/ISSUE_TEMPLATE/bug-tester.yml) (canal de bug) · [retrospectiva do piloto de comunidade](./piloto-comunidade-retrospectiva-template.md) (outro piloto, outro público)

**Este roteiro é para pessoas executarem.** Nenhum teste automático o substitui. Enquanto uma mesa real não rodar e preencher a seção 8, **toda etapa está `NOT RUN`** (motivo: playtest humano ainda não feito) e o produto **não pode** ser descrito como "testado em mesa".

## 1. Objetivo e critério de conclusão

**Formato da mesa:** presencial, em volta de **um aparelho só**, o do Mestre (notebook, tablet ou celular espelhado numa TV). O Mestre opera o app; os jogadores falam. A ficha de cada jogador fica no aparelho do Mestre. Ninguém entra por convite nem usa um segundo aparelho.

**Sistema:** **5e ou Tormenta20**, escolhido antes da sessão. Uma sessão usa um sistema só; para cobrir os dois, rode o roteiro uma vez com cada.

**O que a sessão faz, em ordem:** abrir o subVersus, criar a campanha, criar as fichas do grupo, jogar uma cena com combate, salvar uma cópia, fechar e reabrir.

**Piloto concluído:** duas sessões da mesma mesa, em dias diferentes. A sessão 1 segue o roteiro inteiro. A sessão 2 começa pela reabertura (etapa 7.2), joga outra cena com combate (etapas 5 e 6) e termina com a cópia (etapas 8 e 9), comparando com o backup da sessão 1. Cada sessão é medida com resultado objetivo por etapa.

**Escopo:** um aparelho, 18+, sem servidor, sem nenhuma flag `vox.lab.*`.

### 1.1 O que "bom e básico" quer dizer aqui

Cada critério vira item medido no roteiro.

| Critério | Onde se mede |
|---|---|
| Nada some sem ação de quem joga | Etapas 7 e 8; aborto 1 |
| Nenhum segredo do Mestre aparece para jogador | Etapa 4; aborto 2 |
| O que está na tela de jogo funciona de verdade | Item X6 e a medida "blocos que não fazem nada" (seção 7) |
| 375 px sem rolagem lateral e alvos de 44 px | Item X7 |
| Nenhum termo técnico na tela | Item X8 e a medida "termos técnicos" (seção 7) |
| Cada feature inteira ou fora | Item X6: o que aparece pela metade é `FAIL` do item onde apareceu |

## 2. O que NÃO testar

| Fora do piloto | Por quê |
|---|---|
| Convite, segundo aparelho, segunda aba | Fora do formato "um aparelho só". Se o botão de convite aparecer, não clicar e anotar. |
| GURPS | Sem rolagem de 3d6 na ficha. Se aparecer na lista de sistemas, anotar como item X6. |
| Conversa por texto | A mesa fala em voz. O app guarda as rolagens na Crônica. |
| Faixa 13-17 e vínculo com responsável | `MINORS_ENABLED` fica desligado até parecer jurídico. Não ligar a flag. |
| Laboratórios: mesa entre aparelhos (`vox.lab.mesa-rede`), selo e veto de rolagem (`vox.lab.fairplay`), Diorama 2.5D (`vox.lab.diorama`) | Experimentais e desligados. Se aparecerem na tela, não clicar e anotar. |
| Subir de nível, ficha portátil (`.voxchar`), visão 3D | Não fazem parte desta mesa mínima. |
| Contas diferentes no mesmo aparelho | As campanhas já ficam separadas por conta ([Estado e limitações](../produto/estado-e-limitacoes.md)); o piloto usa uma conta só, a do Mestre. |
| Auditoria externa, carga, acessibilidade formal | Têm trilha própria. O foco aqui é uma mesa jogando. |

## 3. Quem executa e regras

- **Pessoas:** 1 Mestre, 3 a 5 jogadores e **1 observador** que não joga e só preenche a ficha de registro. Quem executa não pode ser quem implementou o recurso testado.
- **Regra de ouro:** ninguém explica a interface. Se alguém travou, o observador anota o minuto e o que a pessoa tentou. Travar é um achado, não um erro da pessoa.
- **Tela virada para a mesa:** quando os jogadores olham a tela (aparelho virado para eles ou espelhado), o Mestre troca o app para a visão de Jogador na tela da Mesa, pelo botão **Visão: Mestre** (ele passa a mostrar **Visão: Jogador**), e deixa a Mesa aberta. Não troque de papel pelo Escudo do Mestre nem deixe o Escudo aberto com a tela virada para a mesa: o item 4.6 confere se ele esconde os segredos na visão de Jogador. Na visão de Mestre a tela fica só com ele.
- **Rótulos:** os nomes em negrito vêm da interface atual. Rótulo em negrito que não existir é defeito de texto: registre, não adapte. Onde o roteiro descreve a ação sem nome de botão, o observador anota o rótulo que encontrou.
- **Resultado:** cada item termina em `PASS`, `FAIL`, `NOT RUN` ou `BLOCKED` (seção 8). Nunca "mais ou menos".

## 4. Pré-requisitos

**Aparelho do Mestre (um só):**

| Opção | Tela | Observação |
|---|---|---|
| Notebook (referência) | 1280×800 ou maior | O mapa fica legível para a mesa inteira |
| Tablet | 1024×768 | Virado para a mesa quando os jogadores olham |
| Celular espelhado numa TV | 375 a 412 px de largura no celular | Anote o modelo; o item X7 mede essa largura |

**Celular de conferência (não joga):** um Android de entrada, para o item X7 (375 px). Não entra na mesa nem abre a campanha da sessão.

**Navegador:** Chrome ou Edge atual. Janela normal, **não anônima** (anônima apaga o armazenamento ao fechar e invalida a reabertura). Armazenamento do site permitido.

**Material de apoio:** 1 imagem de mapa (`.png` ou `.jpg`, até 5 MB), a ficha combinada de cada jogador no papel (nome, sistema, atributos e classe), uma pasta vazia `piloto-backup/` para os downloads e um pendrive ou outro aparelho para a cópia de fora.

**Estado inicial:** aparelho com perfil de navegador limpo, sem campanha, internet ligada, conta do Mestre criada. Anote: modelo e versão do aparelho, versão do navegador, data e o sistema escolhido (5e ou Tormenta20).

## 5. Critérios de aborto

Interrompa a sessão e marque o restante como `NOT RUN` (com o motivo) se ocorrer **qualquer** um:

1. **Perda de dados:** campanha, ficha, nota ou token some sem ação de quem jogava.
2. **Vazamento do Mestre:** na visão de Jogador aparece texto de nota do Mestre, PV exato de token em "Só status", NPC oculto, CD oculta ou rolagem secreta. Capture a tela **antes** de qualquer outra ação.
3. **Travamento total:** a página não responde por mais de 30 s em duas tentativas, ou não reabre depois de recarregar.
4. **Backup irrecuperável:** o arquivo exportado não importa de volta na etapa 8 e não há outra cópia. Antes de apagar qualquer coisa, a etapa 8 exige confirmar que o arquivo existe e abre.
5. **Tempo:** passou de 120 min.
6. Alguém pede para parar.

Aborto não é fracasso do piloto: é o dado mais valioso. Registre o motivo e o minuto.

## 6. Etapas (cada uma com pass/fail objetivo)

Janela de tempo é guia, não critério. O critério é a coluna "Passa quando".

### Etapa 1 — Abrir o subVersus e criar a campanha (10 min)

| # | Ação | Passa quando |
|---|---|---|
| 1.1 | O Mestre acha o subVersus a partir da Vox e cria a campanha pela **Primeira mesa**, sem ler documentação | Chega à mesa sem ajuda; a lista de passos indica o próximo. Cronometre do primeiro toque até a campanha aberta. Meta ≤ 10 min |
| 1.2 | Conferir que a campanha aparece na lista de campanhas | Aparece uma única vez, com o nome dado |

### Etapa 2 — Fichas do grupo (15 min)

Uma ficha por jogador (3 a 5), no sistema escolhido, com os valores combinados antes.

| # | Ação | Passa quando |
|---|---|---|
| 2.1 | Criar cada ficha por **Nova ficha**. O assistente cria só ficha 5e; em Tormenta20, criar por **Nova ficha** e depois, na aba **Sobre**, abrir **Editar Dados da Ficha**, escolher **Sistema** > **Tormenta20 (estrutura)**, digitar os valores combinados e **Salvar Ficha** | Cada ficha salva e reabre com os mesmos valores, no sistema da sessão. Em Tormenta20, os valores conferidos são os de depois da troca de sistema |
| 2.2 | Conferir os números calculados contra o livro: PV, CA ou Defesa, PM quando o sistema tiver | Batem com o cálculo feito à mão. Divergência de um valor = `FAIL`; anote esperado e obtido |
| 2.3 | Abrir a Mesa e olhar o grupo | Todas as fichas criadas aparecem no grupo, não só a última aberta |
| 2.4 | Adicionar um item a uma ficha, testar Enter com nome vazio, remover o item | O nome vazio avisa o que falta sem quebrar; o aviso fica visível |

### Etapa 3 — Preparar a cena: mapa, névoa e tokens (10 min)

| # | Ação | Passa quando |
|---|---|---|
| 3.1 | Carregar a imagem de mapa e colocar no mapa o token de cada ficha do grupo, por **Adicionar ao mapa** | Cada ficha vira um token; nenhum token nasce em cima de outro; mover e dar zoom sem engasgar; quem entrou pelo convite move a peça da própria ficha, e só ela e o Mestre. Peça posta no mapa antes da versão com essa regra: **Tokens**, **Dar a quem joga** |
| 3.2 | Criar dois NPCs inimigos | Nascem em casas livres, não em cima de outro token |
| 3.3 | Ligar a névoa, revelar só a entrada, depois **Cobrir Névoa** | Na visão de Jogador aparece só a área revelada; cobrir esconde tudo de novo |
| 3.4 | **+ Andar** e mover um token de andar | O token não duplica; cada andar mostra só os seus tokens |

### Etapa 4 — Segredos do Mestre com a tela compartilhada (10 min)

**Crítica.** Qualquer vazamento aqui aciona o aborto 2. Nos itens 4.1 a 4.4 o Mestre prepara o segredo na visão de Mestre, com a tela virada para si, troca para a visão de Jogador na tela da Mesa e vira a tela para a mesa. **Outra pessoa** procura o segredo no mapa, na iniciativa, nas fichas, nas notas e na Crônica.

| # | Preparar (Mestre) | Passa quando (visão de Jogador) |
|---|---|---|
| 4.1 | Um NPC na camada do Mestre, com uma condição | Não aparece token, nome na iniciativa nem condição desse NPC |
| 4.2 | Outro NPC com PV em **Só status** | Nenhuma tela mostra o número exato de PV desse token. Só o estado |
| 4.3 | O mesmo NPC com **Número exato** e depois com barra | O número aparece só com "Número exato"; a barra, só no modo barra. Voltar a "Só status" some os dois |
| 4.4 | Criar pela tela uma nota do Mestre com o texto `VENENO_DO_SELO` e uma nota pública | A nota pública aparece; `VENENO_DO_SELO` não aparece em lugar nenhum (busque o texto nas telas e na Crônica) |
| 4.5 | Trocar de volta para a visão de Mestre | A nota do Mestre, o NPC oculto e o PV exato voltam a aparecer, sem perda |
| 4.6 | Com a visão de Jogador ligada e a tela fora da vista dos jogadores, o observador troca na barra de endereço `/mesa/` por `/mestre/` (rota do Escudo do Mestre) | Na visão de Jogador, a rota do Escudo não mostra nota do Mestre, NPC oculto nem PV exato. Se mostrar, é vazamento: aborto 2 |

### Etapa 5 — Cena com combate (25 min)

Combate curto: o grupo contra os dois NPCs, até um lado cair ou fugir. Os jogadores dizem o que fazem; o Mestre rola e registra.

| # | Ação | Passa quando |
|---|---|---|
| 5.1 | **Rolar Iniciativa** | Entram todas as fichas do grupo e os NPCs; cada ficha soma o próprio bônus de iniciativa; a ordem segue os totais |
| 5.2 | Avançar com **Próximo Turno →** por uma rodada inteira | O turno atual fica destacado e passa por todos na ordem |
| 5.3 | Um jogador ataca: rolar ataque e dano pela ficha dele | O resultado entra na Crônica com a fórmula e o nome do personagem; o total confere com os dados mostrados |
| 5.4 | Rolar uma fórmula livre pública (ex.: `1d20+5`) | Entra na Crônica; o total confere |
| 5.5 | Na Mesa, na visão de Mestre e com a tela virada para si, abrir a gaveta **Dados e crônica**, ligar **Só para o Mestre** e rolar a fórmula do ataque de um NPC (ex.: `1d20+4`) no campo de fórmula, com **Rolar**. O NPC não tem ficha própria | Antes de rolar, o botão aparece pressionado e avisa que vale para a próxima rolagem. Trocada a visão para Jogador, a rolagem não aparece na gaveta, na Crônica, no resultado da bandeja nem no dado 3D. De volta à visão de Mestre, **Só para o Mestre** está desligado, sem toque |
| 5.6 | Pedir um teste de Percepção com CD 15 oculta, rolar pelo jogador e revelar | Antes de revelar, a visão de Jogador mostra o pedido sem a CD; depois de revelar, o resultado fica na Crônica |
| 5.7 | Aplicar 7 de dano num token do grupo e depois curar 3, pelo valor | O PV cai 7 e sobe 3 no token e na ficha, sem reescrever o número à mão |
| 5.8 | Aplicar a condição "Envenenado" num personagem do grupo | A condição aparece no token e na ficha, numa lista só, e na visão de Jogador |
| 5.9 | Encerrar o combate e **Limpar** a iniciativa | A lista esvazia sem erro; PV e condições continuam como estavam |

### Etapa 6 — Recarregar no meio do jogo (5 min)

Feita durante a etapa 5, entre 5.7 e 5.9.

| # | Ação | Passa quando |
|---|---|---|
| 6.1 | No meio do combate, recarregar a página (F5) | Iniciativa, turno, PV, condições, névoa e tokens idênticos; o pedido de teste pendente continua pendente e revelável; o papel (Mestre ou Jogador) é o mesmo |
| 6.2 | Bloquear a tela do aparelho por 1 min e voltar | Sem perda; a mesa continua onde estava |

### Etapa 7 — Fechar e reabrir (10 min)

| # | Ação | Passa quando |
|---|---|---|
| 7.1 | Fechar a aba e o navegador | Nenhum aviso de perda ao fechar |
| 7.2 | Reabrir o navegador e o subVersus | A campanha inteira volta, sem passo manual: fichas, mapa, tokens, névoa, notas e Crônica |
| 7.3 | Desligar a internet (modo avião) e recarregar na rota da mesa | A mesa abre e mostra a campanha. Anote o que apareceu. Criar ficha nova sem internet é limite conhecido ([Estado e limitações](../produto/estado-e-limitacoes.md)): não é item deste roteiro |
| 7.4 | Ainda sem internet, mudar um valor de ficha, religar a internet e recarregar | A mudança continua lá |

### Etapa 8 — Salvar: cópia de ida e volta, medida (15 min)

Objetivo: provar que exportar, apagar e importar devolve **a mesma campanha** e registrar com exatidão **o que difere**. Não vale "parece igual".

| # | Ação | Passa quando |
|---|---|---|
| 8.1 | **Antes** de exportar, preencher a tabela 8.A com os números reais da campanha | Lista completa e legível |
| 8.2 | **Exportar .voxrpg.zip** para `piloto-backup/` e anotar nome, tamanho em bytes e hora | O arquivo existe e o tamanho é maior que zero |
| 8.3 | Abrir o `.zip` no explorador de arquivos e ver que ele lista conteúdo | O `.zip` abre. Sem isso, **não apague nada** (aborto 4) |
| 8.4 | **Exportar Cifrado (.voxrpg.enc)**, com senha de 12+ caracteres anotada em lugar seguro, e tentar abrir com a senha errada | A senha errada falha com aviso claro |
| 8.5 | Apagar a campanha pelo botão de excluir da própria campanha e confirmar | Pede confirmação; a campanha some da lista |
| 8.6 | Importar o `.voxrpg.zip` (**Importar .voxrpg.zip, .voxrpg.enc, .md ou .canvas**) e, se pedir, **Substituir pela cópia do arquivo** | A campanha volta à lista |
| 8.7 | Preencher a coluna "Depois" da tabela 8.A e comparar linha a linha | Cada linha vira `IGUAL` ou `DIFERE` com valores. `PASS` só se **toda** linha é `IGUAL`. Qualquer `DIFERE` é `FAIL` da etapa, mas **o registro da diferença é o resultado útil**: não omita |
| 8.8 | Repetir 8.5 a 8.7 com o `.voxrpg.enc` e a senha certa | Mesma comparação, tabela 8.B |

**Tabela 8.A — conferência antes e depois** (copiar para a ficha de registro):

| Item | Antes | Depois | IGUAL / DIFERE |
|---|---|---|---|
| Nome da campanha | | | |
| Nº de fichas e o PV atual de cada uma | | | |
| Condições de cada ficha | | | |
| Nº de tokens por andar e posição de 2 tokens | | | |
| Estado da névoa (área revelada, descrita ou em captura) | | | |
| Imagem de mapa (aparece? mesma?) | | | |
| Nº de entradas na Crônica e a última entrada | | | |
| Notas: nº total, `VENENO_DO_SELO` presente na visão de Mestre | | | |
| Segredos: depois de importar, a visão de Jogador **ainda não** mostra o que não mostrava | | | |
| Relógio da campanha (rodada e hora) | | | |

### Etapa 9 — Encerramento (5 min)

| # | Ação | Passa quando |
|---|---|---|
| 9.1 | Exportar o `.voxrpg.zip` final e **Exportar Crônica .md**, com data e número da sessão no nome | Os dois arquivos existem, abrem e têm tamanho maior que zero |
| 9.2 | Abrir a Crônica `.md` exportada | Registre se há texto do Mestre (nota, rolagem secreta, CD oculta) que um jogador não deveria ver. É o que ficaria num arquivo repassado à mesa |
| 9.3 | Guardar uma cópia fora do aparelho (pendrive ou outro aparelho do Mestre) | A cópia abre no outro lugar |
| 9.4 | Perguntar a cada pessoa: "jogaria a próxima sessão assim?" | Resposta registrada (sim, talvez, não) com o porquê |

### Caos de mesa e conferências (intercalar nas etapas 3 a 7)

Cada item é `PASS` se não perde dado, não quebra e dá aviso claro, salvo quando a coluna diz outra coisa.

| # | Interrupção ou conferência | Passa quando |
|---|---|---|
| X1 | Girar o aparelho (tablet ou celular) e voltar | Sem perda; o layout se refaz |
| X2 | Toque duplo e toque errado em botão que apaga | Ações que apagam pedem confirmação |
| X3 | Nome vazio, nome de 200 caracteres, emoji e o texto `<script>alert(1)</script>` como nome de ficha | Sem quebra, sem HTML injetado, aviso claro para o vazio |
| X4 | Teclado sem mouse na ficha e na iniciativa | Foco visível e ordem lógica |
| X5 | Mapa de 10 MB ou mais | Avisa ou carrega; nunca congela sem aviso |
| X6 | O observador toca em cada botão e bloco visível da Mesa, da Ficha e do Escudo do Mestre | Todo botão faz o que diz. Bloco que não faz nada, exemplo misturado ao jogo ou recurso pela metade é `FAIL`: anote a tela e o nome |
| X7 | No celular de conferência, a 375 px, abrir uma campanha nova de teste (não a da sessão) e passar pela Mesa, pela Ficha e pelo Escudo | Nenhuma tela rola para o lado; botões e campos têm pelo menos 44 px de altura. Anote cada exceção com a tela e o rótulo |
| X8 | O observador lê os textos das telas usadas na sessão | Nenhum termo técnico (ex.: nome de protocolo, de formato interno ou de código). Anote cada termo e onde apareceu |

## 7. Fichas de registro

Uma por pessoa observada, preenchida pelo observador durante a sessão:

`minuto | etapa | o que a pessoa tentou | travou? (s/n) | precisou de explicação? (s/n) | observação`

Medidas ao fim:

| Medida | Meta | Obtido |
|---|---|---|
| Da criação da campanha até a primeira rolagem | ≤ 10 min sem ajuda | |
| Vezes que alguém travou e precisou de explicação | ≤ 2 por pessoa | |
| `FAIL` nas etapas 2 a 8 | 0 | |
| Vazamentos do Mestre (etapa 4 e item 9.2) | 0 | |
| Itens da tabela 8.A com `DIFERE` | 0 | |
| Blocos na tela de jogo que não fazem nada (X6) | 0 | |
| Telas com rolagem lateral ou alvo menor que 44 px a 375 px (X7) | 0 | |
| Termos técnicos na tela (X8) | 0 | |

## 8. Tabela de evidência

Categorias de [qualidade-e-evidencia.md §1](../process/qualidade-e-evidencia.md). Preencher **uma linha por item**. Vazio não vale: o padrão é `NOT RUN`.

| Status | Quando usar aqui | O que anexar |
|---|---|---|
| `PASS` | Executou e bateu o "Passa quando" | Aparelho e navegador, hora e quem executou |
| `FAIL` | Executou e não bateu | Passos exatos, esperado, obtido, captura ou gravação, aparelho e gravidade |
| `NOT RUN` | Não executou **por decisão** (inclusive o estado de hoje: playtest humano ainda não feito) | O motivo |
| `BLOCKED` | Não executou **por impedimento** (aparelho faltou, navegador sem armazenamento, sessão abortada) | O que faltou |

Modelo da tabela, uma linha por item das etapas e das conferências:

| Item | Status | Aparelho e navegador | Evidência (arquivo ou captura) | Observação |
|---|---|---|---|---|
| 1.1 | NOT RUN | | | playtest humano pendente |
| 1.2 | NOT RUN | | | playtest humano pendente |
| 2.1 a 2.4 | NOT RUN | | | playtest humano pendente |
| 3.1 a 3.4 | NOT RUN | | | playtest humano pendente |
| 4.1 a 4.6 | NOT RUN | | | playtest humano pendente |
| 5.1 a 5.9 | NOT RUN | | | playtest humano pendente |
| 6.1 a 6.2 | NOT RUN | | | playtest humano pendente |
| 7.1 a 7.4 | NOT RUN | | | playtest humano pendente |
| 8.1 a 8.8 | NOT RUN | | | playtest humano pendente |
| 9.1 a 9.4 | NOT RUN | | | playtest humano pendente |
| X1 a X8 | NOT RUN | | | playtest humano pendente |

Regras: sem cobertura presumida; sem falso verde (não troque `FAIL` por `PASS` para fechar a tabela); `FAIL` ou `BLOCKED` nunca viram "ok" por decisão do observador; a conta final lista todos os `FAIL` e `BLOCKED`.

## 9. Canal de bug

Formulário simples, um por defeito, com o formulário [bug-tester.yml](../../.github/ISSUE_TEMPLATE/bug-tester.yml) do repositório (aba Issues, "Bug de testador"). Se a pessoa não tiver conta, o observador preenche por ela. Conteúdo mínimo:

```
Item do roteiro:        (ex.: 4.2)
Aparelho e tamanho:     (ex.: notebook 1366x768, Chrome 131)
Sistema da sessão:      5e | Tormenta20
Passos exatos:
Esperado:
Obtido:
Gravidade:              bloqueia MVP | incomoda | cosmético
Vazamento do Mestre?    sim | não   (se sim: não cole o conteúdo vazado em local público; descreva onde)
Evidência:              captura ou gravação; não inclua dados pessoais
```

Vazamento do Mestre e perda de dados são sempre "bloqueia MVP".

## 10. Retrospectiva (preencher até 48 h depois)

```
Sessão nº:              Data:            Duração real:
Sistema:                5e | Tormenta20
Mestre:   Jogadores:    Observador:
Aparelho do Mestre e navegador:
Celular de conferência (X7):

Resultado geral:  concluída | abortada no minuto __ (motivo: ____)
Contagem:         PASS __ · FAIL __ · NOT RUN __ · BLOCKED __

O que funcionou (3 itens):
O que travou ou irritou (3 itens, com o número do item):
Vazou algo do Mestre?            não | sim (onde, item, bug aberto: ____)
Perdeu algum dado?               não | sim (o quê, item, bug aberto: ____)
Cópia ida e volta:               todas as linhas IGUAL | DIFERE em: ____
Reabertura sem internet (7.3):   PASS | FAIL (o que apareceu)
Tempo até a primeira rolagem:    __ min
Travadas com explicação:         por pessoa: ____
Blocos que não fazem nada (X6):  ____
Exceções a 375 px (X7):          ____
Termos técnicos (X8):            ____
"Jogaria a próxima sessão assim?"  sim __ · talvez __ · não __ (porquês)

Bugs abertos (links):
Decisão para a próxima sessão:  seguir para a sessão 2 | corrigir antes | pausar o piloto
Tarefas com dono e prazo:
```

**Fecho do piloto:** só se pode dizer "a mesa num aparelho só jogou e reabriu sem perder dados nem vazar segredo" quando as duas retrospectivas têm zero perda, zero vazamento e a comparação das cópias entre elas não tem `DIFERE` sem explicação. Até lá, a afirmação é `NOT RUN`.
