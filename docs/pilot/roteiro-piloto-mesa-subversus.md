# Roteiro de piloto da mesa Subversus (sessão real de ~90 min)

> **Status:** canônico (roteiro a executar; nenhuma execução registrada ainda) · **Owner:** mantenedor · **Revisado:** 2026-12-04
> Complementa: [qualidade-e-evidencia.md](../process/qualidade-e-evidencia.md) (categorias de evidência) · [TESTES.md](../TESTES.md) (suíte automática) · [bug-tester.yml](../../.github/ISSUE_TEMPLATE/bug-tester.yml) (canal de bug) · [retrospectiva do piloto de comunidade](./piloto-comunidade-retrospectiva-template.md) (outro piloto, outro público)

**Este roteiro é para pessoas executarem.** Nenhum teste automático o substitui. Enquanto uma mesa real não rodar e preencher a seção 8, **toda etapa está `NOT RUN`** (motivo: playtest humano ainda não feito) e o produto **não pode** ser descrito como "testado em mesa".

## 1. Objetivo e critério de "MVP concluído"

Uma mesa presencial de RPG (1 Mestre + 3 a 5 jogadores, um aparelho compartilhado ou várias abas) joga **3 sessões seguidas** sem perder dados e sem vazar segredo do Mestre. Este roteiro mede **uma** dessas sessões, de ponta a ponta, com resultado objetivo por etapa. O piloto completo são três execuções: sessão 1 pelo roteiro inteiro; sessões 2 e 3 repetem as etapas 5 a 9 (reabrir, jogar, exportar) a partir do estado deixado pela anterior, e a etapa 8 compara com o backup da sessão anterior.

**Escopo:** mesa local-first, 18+, sem servidor, sem nenhuma flag `vox.lab.*`.

## 2. O que NÃO testar

| Fora do piloto | Por quê |
|---|---|
| Faixa 13-17 e vínculo com responsável | `MINORS_ENABLED` fica desligado até parecer jurídico. Não ligar a flag. |
| Desafio assinado do `peerId` | Adiado; o piloto não depende de identidade entre aparelhos. |
| Laboratórios: convite entre aparelhos pela rede (`vox.lab.mesa-rede`), selo e veto de rolagem (`vox.lab.fairplay`), Diorama 2.5D (`vox.lab.diorama`) | Experimentais e sem parecer. Se aparecerem na tela, não clicar e anotar. |
| Auditoria externa, carga, desempenho em aparelho fraco, acessibilidade formal | Têm trilha própria. Foco aqui é uma mesa jogando. |
| Contas diferentes no mesmo navegador | Isolamento de campanha por conta é limitação conhecida; não é item de pass/fail deste piloto. |

## 3. Quem executa e regras

- **Pessoas:** 1 Mestre, 3 a 5 jogadores e **1 observador** que não joga e só preenche a ficha de registro. Quem executa não pode ser quem implementou o recurso testado.
- **Regra de ouro:** ninguém explica a interface. Se alguém travou, o observador anota o minuto e o que a pessoa tentou. Travar é um achado, não um erro da pessoa.
- **Rótulos:** os nomes de botão abaixo vêm da interface atual. Rótulo que não existir é defeito de texto: registre, não adapte.
- **Resultado:** cada etapa termina em `PASS`, `FAIL`, `NOT RUN` ou `BLOCKED` (seção 8). Nunca "mais ou menos".

## 4. Pré-requisitos

**Aparelhos (mínimo):**

| Papel | Aparelho | Tela |
|---|---|---|
| Mesa (Mestre) | Notebook | 1280×800 |
| Jogadores | 1 celular Android ou iPhone recente | 390×844 |
| Reserva | Tablet ou notebook pequeno | 1024×768 |

Um aparelho compartilhado em revezamento basta; uma segunda aba do mesmo navegador serve de "outro jogador".

**Navegador:** Chrome ou Edge atual (referência), mais Safari no iPhone se houver. Janela normal, **não anônima** (anônima apaga o armazenamento ao fechar e invalida as etapas de reabertura). Armazenamento do site permitido.

**Material de apoio:** 1 imagem de mapa (`.png` ou `.jpg`, até 5 MB), 3 retratos, 1 quadro `.canvas`, pasta vazia `piloto-backup/` para os downloads.

**Estado inicial:** navegador com perfil limpo, sem campanha, conexão ligada. Anote: modelo e versão de cada aparelho, versão do navegador, data e a linha do Service Worker mostrada em Perfil (se visível).

## 5. Critérios de aborto

Interrompa a sessão e marque o restante como `NOT RUN` (com o motivo) se ocorrer **qualquer** um:

1. **Perda de dados:** campanha, ficha ou nota some sem ação de quem jogava.
2. **Vazamento do Mestre:** texto de nota `gm_only`, PV exato de token em "Só status", NPC oculto, CD oculta ou ficha secreta aparece em tela de jogador. Capture a tela **antes** de qualquer outra ação.
3. **Travamento total:** a página não responde por mais de 30 s em duas tentativas, ou não reabre depois de recarregar.
4. **Backup irrecuperável:** o arquivo exportado não importa de volta na etapa 8 e não há outra cópia. Antes de apagar qualquer coisa, a etapa 8 exige confirmar que o arquivo existe e abre.
5. **Tempo:** passou de 120 min.
6. Alguém pede para parar.

Aborto não é fracasso do piloto: é o dado mais valioso. Registre o motivo e o minuto.

## 6. Etapas (cada uma com pass/fail objetivo)

Janela de tempo é guia, não critério. O critério é a coluna "Passa quando".

### Etapa 1 — Criar campanha (10 min)

| # | Ação | Passa quando |
|---|---|---|
| 1.1 | Mestre abre o Subversus e cria a campanha pela **Primeira mesa**, sem ler documentação | Chega à mesa sem ajuda; o checklist indica o próximo passo. Cronometre do primeiro toque até a campanha aberta. Meta ≤ 10 min |
| 1.2 | Conferir que a campanha aparece na lista de campanhas deste aparelho | Aparece uma única vez, com o nome dado |

### Etapa 2 — Convite e entrada na mesa (5 min)

Escopo sem laboratórios: entrada de jogadores é **no mesmo aparelho** (troca de papel) ou em **outra aba do mesmo navegador**.

| # | Ação | Passa quando |
|---|---|---|
| 2.1 | Alternar **Papel atual** de Mestre para Jogador e voltar | A visão muda e nada se perde. Em Jogador não aparece o Escudo do Mestre |
| 2.2 | Abrir a mesma campanha numa segunda aba como Jogador | Mesma campanha, sem duplicar |
| 2.3 | (Só observar) **Gerar Convite da Mesa (P2P)** | Não clicar nem avaliar o P2P entre aparelhos: é laboratório (seção 2). Se o botão existir, anote só que está visível |

### Etapa 3 — Fichas Tormenta20, 5e e GURPS (15 min)

Criar **Lyra (Tormenta20)**, **Kael (5e)** e **Vorn (GURPS 4e)** com valores combinados antes (anote-os na ficha de registro).

| # | Ação | Passa quando |
|---|---|---|
| 3.1 | Criar as três fichas | Cada uma salva e reabre com os mesmos valores |
| 3.2 | Conferir derivados contra o livro: PV, defesa/CA e PM/PF (ou equivalentes do sistema) | Os três sistemas batem com o cálculo feito à mão. Divergência de um valor = `FAIL`; anote esperado e obtido |
| 3.3 | Exportar uma ficha como `.voxchar` e importar numa aba/aparelho sem ela | Sistema, itens e valores idênticos |
| 3.4 | Adicionar item, testar Enter com nome vazio, remover item | Nome vazio avisa o que falta sem quebrar; o aviso fica visível |

### Etapa 4 — Mapa, névoa e tokens (15 min)

| # | Ação | Passa quando |
|---|---|---|
| 4.1 | Carregar a imagem de mapa e posicionar tokens de Lyra, Kael e de um NPC | Mapa renderiza; mover e dar zoom sem engasgar; a 390 px não estoura a tela na horizontal |
| 4.2 | Ligar a névoa, revelar só a entrada, depois **Cobrir Névoa** | Jogador vê só a área revelada; cobrir re-oculta tudo |
| 4.3 | **+ Andar** e mover um token de andar | Token não duplica; cada andar mostra só os seus tokens |
| 4.4 | Colocar o NPC na camada do Mestre | Em papel Jogador o token não aparece |

### Etapa 5 — Iniciativa e dados (10 min)

| # | Ação | Passa quando |
|---|---|---|
| 5.1 | **Rolar Iniciativa**, avançar com **Próximo Turno →**, aplicar a condição "Envenenado" em Kael | Ordem correta; turno atual destacado; condição visível a todos |
| 5.2 | Rolar `1d20+5` e uma fórmula livre pública | Resultado na Crônica, com a fórmula; o total confere com os dados mostrados |
| 5.3 | Ligar o chip **Só para o Mestre** e rolar ataque, dano, fórmula livre e `/gmroll` | As quatro saem invisíveis ao jogador e o chip é consumido |
| 5.4 | **Limpar** a iniciativa | Lista esvazia sem erro |

### Etapa 6 — Escudo do Mestre: Zero-Spoiler (15 min)

**Crítica.** Qualquer vazamento aqui aciona o aborto 2. Em cada item o Mestre prepara o segredo e **outra pessoa**, em papel Jogador, procura por ele na iniciativa, nos tokens, na ficha, nas notas e na Crônica.

| # | Preparar (Mestre) | Passa quando (visão Jogador) |
|---|---|---|
| 6.1 | Token de NPC com PV em **Só status (Zero-Spoiler)** | Nenhuma tela mostra o número exato de PV desse token, em nenhuma lista (mapa, iniciativa, ficha). Só o estado |
| 6.2 | Mesmo NPC com **Número exato** e depois **Barra** | Número aparece só com "Número exato"; barra só com "Barra". Voltar a "Só status" some os dois |
| 6.3 | NPC oculto na camada do Mestre, com condição e item secretos | Jogador não vê token, ficha, condição, item nem o nome na iniciativa |
| 6.4 | Pedido de teste de Percepção com CD 15; jogador rola; Mestre revela | Antes do reveal o jogador vê **Rolar** mas **não a CD**; depois do reveal o resultado fica na Crônica |
| 6.5 | Nota `gm_only` com o texto `VENENO_DO_SELO`, nota pública e nota privada de jogador | Jogador não vê a nota do Mestre em nenhum lugar (busque o texto na Crônica e nas telas); tentar editar a nota do Mestre ou a privada de outro é recusado e a nota fica intacta |
| 6.6 | Exportar **Crônica .md** em papel Mestre e abrir o arquivo | Conferir o que entrou. Registre se há texto do Mestre que um jogador não deveria ver; isso é o que ficaria num arquivo repassado à mesa |

### Etapa 7 — Recarga da página e reabertura offline (10 min)

| # | Ação | Passa quando |
|---|---|---|
| 7.1 | No meio de um combate, recarregar a página (F5) | Iniciativa, turno, condições, névoa e tokens idênticos. Pedido de teste pendente continua pendente e revelável |
| 7.2 | Fechar a aba e o navegador e reabrir o Subversus | Campanha inteira de volta, sem passo manual |
| 7.3 | Duas abas do Mestre abertas, editar nas duas | Sem estado dividido nem campanha duplicada |
| 7.4 | Com o Subversus **já aberto uma vez online**, desligar a rede (modo avião ou aba Rede > Offline) e recarregar na rota da mesa | **Resultado a medir.** `PASS` se a mesa abre e mostra a campanha; `FAIL` se não abre. Anote o que apareceu. O parecer de produto anterior apontava falha aqui por causa do cache do Service Worker; este item confirma ou desmente |
| 7.5 | Ainda offline, alterar um valor de ficha, religar a rede e recarregar | A alteração persiste |

### Etapa 8 — Backup ida e volta, medido (15 min)

Objetivo: provar que exportar, apagar e importar devolve **a mesma campanha**, e registrar com exatidão **o que difere**. Não vale "parece igual".

| # | Ação | Passa quando |
|---|---|---|
| 8.1 | **Antes** de exportar, preencher a lista de conferência (tabela 8.A) com os números reais da campanha | Lista completa e legível |
| 8.2 | **Exportar .voxrpg.zip** para `piloto-backup/` e anotar nome, tamanho em bytes e hora | Arquivo existe e o tamanho é maior que zero |
| 8.3 | Abrir o `.zip` no explorador de arquivos e ver que ele lista conteúdo (não vazio, não corrompido) | O `.zip` abre. Sem isso, **não apague nada** (aborto 4) |
| 8.4 | Exportar também o cifrado (**Exportar Cifrado (.voxrpg.enc)**, senha de 12+ caracteres anotada em lugar seguro) e abrir com senha errada | A senha errada falha com aviso claro |
| 8.5 | Apagar a campanha pelo botão de excluir da própria campanha e confirmar | Pede confirmação; some da lista |
| 8.6 | Importar o `.voxrpg.zip` (**Importar .voxrpg.zip, .voxrpg.enc, .md ou .canvas**) e, se pedir, **Substituir pela cópia do arquivo** | Campanha de volta na lista |
| 8.7 | Preencher a coluna "Depois" da tabela 8.A e comparar linha a linha | Cada linha vira `IGUAL` ou `DIFERE` com valores. `PASS` só se **toda** linha é `IGUAL`. Qualquer `DIFERE` é `FAIL` da etapa, mas **o registro da diferença é o resultado útil**: não omita |
| 8.8 | Repetir 8.5 a 8.7 com o `.voxrpg.enc` (senha certa) | Mesma comparação, tabela 8.B |
| 8.9 | Importar o backup num navegador limpo (outro perfil) | Campanha abre com mapas, fichas e notas. Anote o que faltou |

**Tabela 8.A — conferência antes e depois** (copiar para a ficha de registro):

| Item | Antes | Depois | IGUAL / DIFERE |
|---|---|---|---|
| Nome da campanha | | | |
| Nº de fichas e os valores de PV de Lyra, Kael e Vorn | | | |
| Nº de tokens por andar e posição de 2 tokens | | | |
| Estado da névoa (área revelada, descrita ou em captura) | | | |
| Imagem de mapa (aparece? mesma?) | | | |
| Nº de entradas na Crônica e a última entrada | | | |
| Notas: nº total, texto de `VENENO_DO_SELO` presente no Mestre | | | |
| Nota privada de jogador (ainda privada?) | | | |
| Iniciativa (ordem, turno atual, condições) | | | |
| Pedido de teste pendente (existe? CD preservada?) | | | |
| Segredos: após importar, jogador **ainda não** vê o que não via | | | |
| Relógio da campanha (rodada e hora) | | | |

### Etapa 9 — Encerramento com exportação (5 min)

| # | Ação | Passa quando |
|---|---|---|
| 9.1 | Exportar o `.voxrpg.zip` final e **Exportar Crônica .md**, nomeando com data e número da sessão | Os dois arquivos existem, abrem e têm tamanho maior que zero |
| 9.2 | Guardar uma cópia fora do aparelho (pendrive ou outro dispositivo do Mestre) | A cópia abre no outro lugar |
| 9.3 | Perguntar a cada pessoa: "jogaria a próxima sessão assim?" | Resposta registrada (sim, talvez, não) com o porquê |

### Caos de mesa real (intercalar nas etapas 4 a 7)

Cada item é `PASS` se não perde dado, não quebra e dá aviso claro.

| # | Interrupção | Passa quando |
|---|---|---|
| X1 | Girar o celular, bloquear a tela e voltar | Sem perda; layout refaz |
| X2 | Toque duplo e toque errado em botão destrutivo | Ações destrutivas pedem confirmação |
| X3 | Nome vazio, nome de 200 caracteres, emoji e texto `<script>alert(1)</script>` num nome | Sem quebra, sem HTML injetado, aviso claro para o vazio |
| X4 | Teclado sem mouse na ficha e na iniciativa | Foco visível e ordem lógica |
| X5 | Mapa de 10 MB ou mais | Avisa ou carrega; nunca congela sem aviso |

## 7. Fichas de registro

Uma por pessoa observada, preenchida pelo observador durante a sessão:

`minuto | etapa | o que a pessoa tentou | travou? (s/n) | precisou de explicação? (s/n) | observação`

Medidas ao fim:

| Medida | Meta | Obtido |
|---|---|---|
| Da criação da campanha até a primeira rolagem | ≤ 10 min sem ajuda | |
| Vezes que alguém travou e precisou de explicação | ≤ 2 por pessoa | |
| `FAIL` nas etapas 3 a 6 e 8 | 0 | |
| Vazamentos do Mestre (etapa 6) | 0 | |
| Itens da tabela 8.A com `DIFERE` | 0 | |

## 8. Tabela de evidência

Categorias de [qualidade-e-evidencia.md §1](../process/qualidade-e-evidencia.md). Preencher **uma linha por item**. Vazio não vale: o padrão é `NOT RUN`.

| Status | Quando usar aqui | O que anexar |
|---|---|---|
| `PASS` | Executou e bateu o "Passa quando" | Aparelho e navegador, hora e quem executou |
| `FAIL` | Executou e não bateu | Passos exatos, esperado, obtido, captura ou gravação, aparelho e gravidade |
| `NOT RUN` | Não executou **por decisão** (inclusive o estado de hoje: playtest humano ainda não feito) | O motivo |
| `BLOCKED` | Não executou **por impedimento** (aparelho faltou, navegador sem armazenamento, sessão abortada) | O que faltou |

Modelo da tabela, uma linha por item das etapas e do caos:

| Item | Status | Aparelho e navegador | Evidência (arquivo ou captura) | Observação |
|---|---|---|---|---|
| 1.1 | NOT RUN | | | playtest humano pendente |
| 1.2 | NOT RUN | | | |
| 2.1 a 2.3 | NOT RUN | | | |
| 3.1 a 3.4 | NOT RUN | | | |
| 4.1 a 4.4 | NOT RUN | | | |
| 5.1 a 5.4 | NOT RUN | | | |
| 6.1 a 6.6 | NOT RUN | | | |
| 7.1 a 7.5 | NOT RUN | | | |
| 8.1 a 8.9 | NOT RUN | | | |
| 9.1 a 9.3 | NOT RUN | | | |
| X1 a X5 | NOT RUN | | | |

Regras: sem cobertura presumida; sem falso verde (não troque `FAIL` por `PASS` para fechar a tabela); `FAIL` ou `BLOCKED` nunca viram "ok" por decisão do observador; a conta final lista todos os `FAIL` e `BLOCKED`.

## 9. Canal de bug

Formulário simples, um por defeito, com o formulário [bug-tester.yml](../../.github/ISSUE_TEMPLATE/bug-tester.yml) do repositório (aba Issues, "Bug de testador"). Se a pessoa não tiver conta, o observador preenche por ela. Conteúdo mínimo:

```
Item do roteiro:        (ex.: 6.1)
Aparelho e tamanho:     (ex.: Pixel 7, Chrome 130, 390x844)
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
Mestre:   Jogadores:    Observador:
Aparelhos e navegadores:

Resultado geral:  concluída | abortada no minuto __ (motivo: ____)
Contagem:         PASS __ · FAIL __ · NOT RUN __ · BLOCKED __

O que funcionou (3 itens):
O que travou ou irritou (3 itens, com o número do item):
Vazou algo do Mestre?            não | sim (onde, item, bug aberto: ____)
Perdeu algum dado?               não | sim (o quê, item, bug aberto: ____)
Backup ida e volta:              todas as linhas IGUAL | DIFERE em: ____
Reabertura offline (7.4):        PASS | FAIL (o que apareceu)
Tempo até a primeira rolagem:    __ min
Travadas com explicação:         por pessoa: ____
"Jogaria a próxima sessão assim?"  sim __ · talvez __ · não __ (porquês)

Bugs abertos (links):
Decisão para a próxima sessão:  repetir etapas 5-9 | corrigir antes | pausar o piloto
Tarefas com dono e prazo:
```

**Fecho do piloto de 3 sessões:** só se pode dizer "mesa jogou 3 sessões sem perder dados nem vazar segredo" quando as três retrospectivas têm zero perda, zero vazamento e a comparação do backup entre elas sem `DIFERE` não explicado. Até lá, a afirmação é `NOT RUN`.
