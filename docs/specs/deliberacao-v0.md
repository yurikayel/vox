# Deliberação e apuração do voto (v0)

> **Status:** rascunho (aguarda revisão do mantenedor; nada do que está aqui muda o código ainda) · **Owner:** mantenedor · **Revisado:** 2026-12-11
> **Código que esta spec governa:** `client/js/governance.js` (`computeTally`, `resolveProposalState`, `isEligibleToVote`), `client/js/civic-post.js` (`tallyCivicVotes`), `client/js/assembly-minutes.js` e `client/js/assembly-presence.js` (voto da assembleia), `client/js/app/screens-vote.js` (`castGovernanceVote`, `fetchProposalData`). Os três apuradores são tratados na seção 9.
> **Teste:** [`tests/governanca-invariantes.test.js`](../../tests/governanca-invariantes.test.js) lê a tabela de casos da seção 8 e confere que cada linha tem um caso correspondente.
> **Não substitui o ROADMAP** ([ADR-017](../adr/017-consolidacao-roadmap-unico.md)). Relacionados: [modo assembleia](./modo-assembleia-v0.md), [moderador natural](./moderador-natural-v0.md), [THREAT-MODEL](../THREAT-MODEL.md) (ameaças de voto e de contas falsas), [IDENTITY](../IDENTITY.md) (chaves e assinatura).

## 1. Para que serve

A Vox promete que **o resultado de uma votação sai do registro de votos e de mais nada**: quem tem o mesmo registro chega ao mesmo resultado, em qualquer aparelho, em qualquer ordem de chegada e com qualquer relógio local. Sem servidor de apuração. Esta spec fixa as regras que tornam essa promessa verificável por teste, e diz com clareza o que ela não cobre (seção 7).

Hoje o código não cumpre a promessa por inteiro. A seção 8 marca, caso a caso, o que a base já faz e o que viola.

## 2. Vocabulário

| Termo | Quer dizer |
|---|---|
| **Proposta** | Post `governance-proposal`: `id`, `communityId`, `createdAt` (ou `ts`), `closesAt`, `minQuorum`. |
| **Voto** | Post `governance-vote` assinado: `id`, `proposalId`, `author`, `choice`, `ts`, `sig`. Escolhas: `yes`, `no`, `abstain` (sinônimos em português viram essas três). |
| **Adesão** | Post `membership` assinado: `author` e `ts` da entrada na comunidade. |
| **Registro** | O conjunto de votos e adesões que um aparelho conhece. É um conjunto: não tem ordem. |
| **Chave** | O par (`proposalId`, `author`). Uma chave tem no máximo um voto contado. |
| **Marco de corte** | `createdAt` da proposta. Quem entrou depois dele não vota nela. |
| **Prazo** | `closesAt`. Antes dele a proposta está aberta; a partir dele está encerrada. |

## 3. Estados e transições da proposta

```
              closesAt inválido
 (criação) ─────────────────────────▶ invalid   (terminal: nada é apurado)
     │
     ▼
   open ──── now ≥ closesAt ────┬─ sem quórum ou sem piso ───────▶ expired
                                ├─ sim > não ────────────────────▶ merged
                                └─ sim ≤ não ────────────────────▶ rejected
```

- **`open`**: `now < closesAt`. Aceita voto e mostra a contagem parcial.
- **`merged`, `rejected`, `expired`**: o estado é função do registro e do prazo. **Depois do prazo o resultado é provisório** (`provisional: true`): voto com `ts` dentro da janela ainda pode chegar pela rede e mudar a contagem. Ele só deixa de ser provisório com o encerramento assinado (4.4), que na v0 está apenas reservado; até lá a tela diz "provisório" ao lado do resultado.
- **`invalid`**: a proposta não tem prazo utilizável (seção 4.1). Terminal e sem contagem.
- **Empate** (`sim` = `não`, com quórum e piso atendidos, logo ao menos 1 a 1) é `rejected`: aprovar exige maioria estrita. A abstenção não entra na maioria. Empate 0 a 0 não passa do piso (4.7): é `expired`.
- **`now` só decide aberta ou encerrada.** Ele nunca muda a contagem de sim, não e abstenção. Duas pessoas com o mesmo registro e relógios diferentes veem a mesma contagem; só o rótulo "aberta" ou "encerrada" pode diferir, e só perto do prazo.
- **O estado gravado na proposta (`proposal.state`) não vale para a apuração.** O estado sai só do registro e do prazo (seção 1). Hoje `resolveProposalState` devolve `proposal.state` sem apurar quando ele é diferente de `open` (`governance.js`, linhas 89 a 91): uma proposta gravada como `merged` aparece aprovada com 0 votos. É a brecha do caso C28. Proposta nova nasce `open`, e quem muda o estado é a apuração.

## 4. Regras

### 4.1 `closesAt` é obrigatório e futuro

- Na criação: `closesAt` é um número finito, maior que `createdAt`. Valores propostos: **mínimo 1 hora, máximo 30 dias, padrão 7 dias** (o app já cria com 7 dias).
- Na apuração: `closesAt` ausente, não numérico, não finito, `≤ 0` ou `≤ createdAt` torna a proposta `invalid`. **Nenhum voto conta e o resultado mostra "sem prazo válido".**
- **O que fazer com `closesAt = 0`** (hoje: a proposta fica aberta para sempre, porque o código lê 0 como "sem prazo"): tratar como `invalid`. Manter "aberta para sempre" faria o resultado depender de quando alguém decide olhar, e ninguém teria como encerrá-la. Proposta antiga com `closesAt = 0` não é apagada; a tela explica que ela não tem prazo e a comunidade abre outra. É decisão do mantenedor se prefere outra saída (seção 10).

### 4.2 Uma chave, um voto: o último vale

- Só votos com `proposalId` igual ao da proposta entram. Voto de outra proposta é ignorado.
- Por chave vale **um** voto: o maior na ordem total **(`ts`, depois `id`)**. `ts` compara como número; `id` compara como texto, byte a byte (sem localidade). Dois votos nunca empatam nessa ordem, porque o `id` é único.
- A escolha vence quem tem a maior chave de ordem, **independente da ordem em que os votos chegaram ao aparelho**. Permutar o registro não muda o resultado.
- **Duplicata** (mesmo `id` repetido) conta uma vez. Idempotente.
- **Voto mutável até o prazo:** o autor pode votar de novo; o último dentro do prazo vale. O voto anterior continua no registro e pode ser mostrado como "substituído".
- Voto com escolha desconhecida (`choice` fora de sim, não, abstenção) é **ignorado antes da escolha do último**: ele não apaga o voto válido anterior do mesmo autor.
- Voto sem `ts` finito e não negativo é inválido.
- Do lado de quem vota: o `ts` do voto novo é `max(relógio local, `createdAt` da proposta, ts do último voto próprio nesta proposta + 1)`. Assim o relógio que voltou atrás nem faz o voto novo perder para o antigo, nem cai antes da abertura (4.4).

### 4.3 Tolerância a `ts` no futuro

O `ts` é declarado pelo autor. Dois limites, em camadas diferentes:

- **Na apuração (determinística, sem relógio local):** `ts > closesAt` é voto tardio (4.4). Isso já impede que um `ts` absurdamente futuro vença a ordem: ele cai fora do prazo e não conta.
- **Na admissão do voto vindo da rede (usa o relógio local):** voto com `ts` maior que o relógio local mais **5 minutos** não entra no registro; o aparelho guarda o motivo ("relógio do autor adiantado") e o autor pode reenviar. A tolerância absorve diferença de relógio entre aparelhos; ela **não** é prova de data (seção 7). Essa guarda **ainda não existe** no código da rede (a admissão de votos do gossip não olha `ts`) e fica fora do RS-13; o feed trata do assunto no RS-07.

### 4.4 Janela do voto: tardio e antes da abertura, visíveis, não contam

A janela é **fechada nos dois extremos: `createdAt ≤ ts ≤ closesAt`**. A apuração só olha o `ts` do voto, nunca o relógio local.

- Voto com `ts > closesAt` é **tardio**. A fronteira é **inclusiva**: `ts = closesAt` ainda vale, é o último instante do voto (o mesmo limite que a assembleia usa hoje, `signedAt > closesAt`). O rótulo da proposta passa a "encerrada" em `now ≥ closesAt`; a diferença é de um instante e só muda o rótulo.
- Voto com `ts < createdAt` é **antes da abertura**: não pode ter sido dado a esta proposta. Caso típico: relógio atrasado de quem vota. O app evita assinar assim (4.2), então esse voto vem de outro cliente ou de um relógio que mudou depois.
- Voto tardio ou antes da abertura **não conta** e **não apaga** o voto anterior do mesmo autor. Os dois nunca somam na contagem nem no quórum.
- Os dois **aparecem**, para ninguém achar que o voto sumiu: o tardio em `lateVotes` ("fora do prazo") e ambos em `votesDetail` com o motivo.
- **Encerramento assinado (`governance-close`): só reservado, sem efeito na v0.** O nome e os campos (`proposalId`, `closedAt`, SHA-256 da lista ordenada dos `id` dos votos contados) ficam reservados para a Onda 2 ou depois. Quando existir, ele não muda quem conta (isso é função do registro); serve para um aparelho que chega depois descobrir que o seu registro difere do que a moderação viu, e para tirar o "provisório" do resultado. Sem ele, a apuração vale igual.

### 4.5 Assinatura obrigatória

- Todo voto e toda adesão precisam de assinatura que confere: autor derivado da chave anexada e `sig` válida sobre a forma canônica (`client/js/signed-verify.js`, `verifyPayload`).
- Voto ou adesão com assinatura inválida **não existe** para a apuração: não conta, não entra na ordem do "último vale" e não conta para o quórum. Voto forjado não apaga voto válido.
- A conferência é assíncrona (WebCrypto) e a apuração é função pura. O contrato proposto: quem chama confere antes e entrega a apuração um **predicado síncrono** `verify(item) → boolean`, injetado (`computeTally({ proposal, votes, memberships, now, verify })`). A forma final do contrato é do RS-03; as regras desta seção não mudam com ela.
- O que hoje não existe: `computeTally` não confere assinatura nenhuma. A conferência fica, no melhor caso, em quem grava o post (seção 9).

### 4.6 Corte de adesão

- Só conta voto de quem tem adesão válida (4.5) com `ts ≤ createdAt` da proposta. Entrar no mesmo instante do marco de corte vale.
- Quem entrou **depois** da criação da proposta não vota nela. Isso barra "encher a comunidade para ganhar a votação" (brigading).
- **Mais de uma adesão do mesmo autor:** vale a de menor `ts` (a primeira entrada), qualquer que seja a ordem do registro. Sair e voltar não está modelado na v0.
- Voto de quem não tem adesão, ou tem só adesão posterior ao corte, é mostrado como inelegível, com o motivo, e não soma.
- O marco é `createdAt` declarado na proposta. Antedatar `createdAt` ou `ts` de adesão é o limite da seção 7.

### 4.7 Quórum

- Quórum = quantidade de **votos contados** de qualquer escolha: `sim + não + abstenção`. **A abstenção conta no quórum e não entra na maioria** (`sim > não`). Em círculo pequeno, quem comparece e se abstém não deve derrubar o quórum. Voto tardio, antes da abertura, forjado, inelegível ou substituído não entra. Hoje o código soma só `sim + não` (`governance.js`, `resolveProposalState`).
- **Piso de votos decisivos**: além do quórum, o resultado só vale se `sim + não ≥ ceil(minQuorum / 2)`. Sem o piso, abstenções que completam o quórum bastariam para aprovar com um único `sim`. O piso é sempre pelo menos 1.
- **Sem quórum ou sem piso: `expired`**, qualquer que seja o lado da maioria. Ninguém decidiu, e `rejected` seria uma decisão por maioria que não aconteceu (o mesmo estado que a spec já usa para quórum insuficiente). Casos: C30 (só abstenções), C32 e C36.
- `minQuorum` ausente, `0` ou inválido vale `1` (piso 1). O app cria propostas com `minQuorum = 2`, piso 1. Um quórum de 1 é frágil: por isso a regra por comunidade fica para a spec das comunidades nichadas.
- Com `sim + não ≥ minQuorum` o piso já está atendido; ele só age quando abstenções completam o quórum.

### 4.8 Resultado

O resultado de uma apuração tem: contagem de `yes`, `no` e `abstain`; `state`; `provisional` (verdadeiro depois do prazo, enquanto não houver encerramento assinado); `lateVotes` (votos tardios, visíveis e fora da contagem); e `votesDetail`, com o motivo de cada exclusão. `provisional` e `lateVotes` são contrato proposto: a base ainda não os tem. **Todo resultado diz "N chaves"**, nunca "N pessoas" (seção 7).

## 5. Propriedades que o teste confere

Para todo registro gerado e toda ordem dele:

| ID | Propriedade |
|---|---|
| P1 | Permutar votos e adesões não muda o resultado. |
| P2 | Repetir um voto (mesmo `id`) não muda o resultado. |
| P3 | Por chave, conta no máximo um voto, e é o de maior (`ts`, `id`). |
| P4 | Voto com `ts > closesAt` ou `ts < createdAt` não conta, não apaga o anterior e não entra no quórum. |
| P5 | Voto ou adesão com assinatura inválida não conta. |
| P6 | Não-membro, adesão posterior ao corte e voto de outra proposta não contam. |
| P7 | A contagem não depende de `now`; só o rótulo `open` ou encerrada depende. |
| P8 | O resultado confere com uma implementação de referência escrita direto a partir desta spec. |

## 6. Quem confere o quê

| Camada | Confere | Usa relógio local? |
|---|---|---|
| Quem vota | escolha válida; `ts` novo maior que o último voto próprio | sim |
| Admissão (rede) | assinatura; `ts` até 5 min no futuro; formato | sim |
| Apuração (função pura) | tudo da seção 4 | **não** (o `now` só rotula o estado) |

### 6.1 Conferência fora do app

`node scripts/verify-deliberation.mjs <pacote.json> --signatures` apura o pacote exportado pela tela da proposta e confere a assinatura ECDSA P-256 de cada post (modo `ecdsa_p256` no recibo). Além da autoria (a rota do autor vem da chave anexada), confere a função: voto é `governance-vote`, adesão é `membership` e proposta é `governance-proposal`, todos da comunidade da proposta. A proposta tem de ter assinatura válida: sem ela o recibo sai `invalid` (prazo e quórum forjados não apuram). Sem `--signatures` só a forma é conferida (`structural_only`). O pacote lista em `omitted` o que não pôde entrar (post sem assinatura, como a adesão sintética do fundador de comunidade antiga); quem depende disso aparece como "não é membro" na conferência, e a CLI avisa.

## 7. O que a Vox não promete

- **Não promete "1 pessoa = 1 voto".** Só "1 chave = 1 voto, entre chaves admitidas antes do corte". Sem proteção contra contas falsas (verificação de pessoa, prova de identidade, limite de entrada), quem controla muitas chaves e entra **antes** da criação da proposta tem muitos votos. Resultado nunca é "à prova de fazenda de contas". A tela mostra "N chaves", não "N pessoas" (THREAT-MODEL, ameaça de contas falsas).
- **Não promete relógio confiável.** `ts` e `createdAt` são declarados pelo autor. Quem antedata um voto para dentro do prazo, ou antedata a própria adesão para antes do corte, é aceito: é o **limite aceito da v0**, não uma prova. O encerramento assinado reduz a janela, não a fecha.
- **Não promete que todo aparelho tem todo voto.** O resultado é função do registro que o aparelho conhece. Registro diferente, resultado diferente; por isso o encerramento assinado leva o hash dos votos contados.
- **Não promete sigilo do voto.** O voto é assinado e público na comunidade.
- **Não promete moderação do conteúdo da proposta.** Esta spec trata só da contagem.
- **Não cobre `communityCreate`.** Quem pode criar comunidade e com que condição é outro assunto.

## 8. Tabela de casos (entrada do teste)

Cenário fixo de todos os casos, salvo onde a linha diz outro:

- Proposta `P` na comunidade `c1`: `createdAt = 1000`, `closesAt = 2000`, `minQuorum = 1`, `now = 3000` (encerrada).
- Adesões válidas: `A` em 500, `B` em 800, `C` em 1000. `D` entra em 1500 (depois do corte). `E` não é membro.
- Voto escrito como `autor escolha @ts #id`. Assinatura válida salvo indicação. `sim` = `yes`, `não` = `no`.
- Coluna **Hoje**: o que o código de `develop` faz com esta linha. **ok** = já cumpre. **viola** = hoje o resultado difere do esperado (o teste marca esse caso como pendente até a correção do RS-13).

| ID | Registro | Esperado | Hoje |
|---|---|---|---|
| C01 | A sim @1500 #v1 | sim 1, não 0; `merged` | ok |
| C02 | A sim @1200 #v1, A não @1300 #v2 | não 1, sim 0; `rejected` | ok |
| C03 | o mesmo de C02, com o registro na ordem inversa | igual a C02 | ok |
| C04 | A sim @1200 #v1, A não @1200 #v2 | vale o maior `id`: não 1; em qualquer ordem | viola |
| C05 | A sim @1200 #v1 duas vezes | sim 1 | ok |
| C06 | A sim @2001 #v1 (`ts` = `closesAt` + 1) | 0 votos contados; `expired`; o voto aparece em `lateVotes` | viola |
| C07 | A sim @1500 #v1, A não @2500 #v2 | sim 1, não 0 (o tardio não apaga o anterior) | viola |
| C08 | A sim @2000 #v1 (`ts` = `closesAt`) | sim 1 (a fronteira é inclusiva) | ok |
| C09 | A sim @1500 #v1 com assinatura inválida | 0 votos contados; `expired` | viola |
| C10 | A sim @1500 #v1 assinado, depois `choice` trocada para não | 0 votos contados (assinatura não confere mais) | viola |
| C11 | A sim @1200 #v1 válido, A não @1300 #v2 com assinatura inválida | sim 1, não 0 (o forjado não apaga o válido) | viola |
| C12 | E sim @1500 #v1 | 0 votos contados; E inelegível, motivo "não é membro" | ok |
| C13 | D sim @1600 #v1 | 0 votos contados; D inelegível, motivo "adesão posterior ao corte" | ok |
| C14 | C sim @1500 #v1 (adesão de C em 1000, igual ao corte) | sim 1 | ok |
| C15 | F sim @1500 #v1, com adesão de F @900 de assinatura inválida | 0 votos contados | viola |
| C16 | B sim @1500 #v1; B com duas adesões, @800 e @1700, nas duas ordens | sim 1 (vale a menor adesão) | viola |
| C17 | A sim @1500 #v1 com `proposalId` = `P2` | 0 votos contados | viola |
| C18 | `closesAt = 0`; A sim @1500 #v1 | `invalid`; 0 votos contados | viola |
| C19 | `closesAt` ausente, `NaN`, negativo ou texto; A sim @1500 | `invalid` em todos | viola |
| C20 | `closesAt = 1000` (igual a `createdAt`); A sim @500 #v1 | `invalid`; 0 votos contados | viola |
| C21 | `minQuorum = 2`; A sim @1500 | sim 1; `expired` | ok |
| C22 | `minQuorum = 2`; A sim @1500, B sim @2500 (tardio) | sim 1; `expired` (tardio não completa quórum) | viola |
| C23 | `minQuorum = 2`; A sim @1500, B abstenção @1500 | sim 1, abstenção 1; `merged` (a abstenção completa o quórum e fica fora da maioria; piso 1 atendido) | viola |
| C24 | A sim @1500, B não @1500 | sim 1, não 1; `rejected` | ok |
| C25 | o registro de C01 com `now = 1500` e com `now = 3000` | a mesma contagem; estado `open` e `merged` | ok |
| C26 | `minQuorum = 1`, `now = 1500`; A sim @1200 | sim 1; `open` | ok |
| C27 | A sim @1200 #v1, A "talvez" @1300 #v2 | sim 1 (escolha desconhecida é ignorada) | viola |
| C28 | `proposal.state` gravado como `merged`; nenhum voto | `expired` (o estado gravado não vale; 0 votos não atingem o quórum) | viola |
| C29 | A sim @999 #v1 (`ts` < `createdAt`, relógio atrasado) | 0 votos contados; `expired`; o voto aparece em `votesDetail` como antes da abertura | viola |
| C30 | `minQuorum = 2`; A abstenção @1500, B abstenção @1500 | abstenção 2; `expired` (quórum atingido só por abstenções, piso 1 não atendido) | ok |
| C31 | o registro de C01 com `now = 3000` e com `now = 1500` | `provisional` verdadeiro depois do prazo e falso antes | viola |
| C32 | `minQuorum = 5`; 4 abstenções (A, B, C, G), H sim | sim 1, abstenção 4; `expired` (quórum 5 atingido, piso 3 não) | ok |
| C33 | `minQuorum = 5`; 2 abstenções (A, B), 3 sim (C, G, H) | sim 3, abstenção 2; `merged` (quórum 5 e piso 3 atendidos) | viola |
| C34 | `minQuorum = 5`; 1 abstenção (A), 3 sim (B, C, G) | sim 3, abstenção 1; `expired` (4 votos não chegam ao quórum 5, mesmo com o piso 3 atendido) | ok |
| C35 | `minQuorum = 5`; 3 sim (A, B, C), 2 não (G, H) | sim 3, não 2; `merged` | ok |
| C36 | `minQuorum = 5`; 4 abstenções (A, B, C, G), H não | não 1, abstenção 4; `expired`, não `rejected` (piso não atendido vale para os dois lados) | ok |
| C37 | `minQuorum = 3`; 2 sim (A, B), 1 abstenção (C) | sim 2, abstenção 1; `merged` (piso `ceil(3/2) = 2` atendido no limite) | viola |

## 9. Os três apuradores de hoje

O código tem três contagens que podem dar resultado diferente para o mesmo registro:

| Apurador | Onde | Prazo | Assinatura | Desempate de `ts` | Corte de adesão |
|---|---|---|---|---|---|
| Governança | `computeTally` em `governance.js` | **não filtra** voto tardio | **não confere** | só `ts`; empate depende da ordem do array | sim |
| Assembleia | `normalizeSingleVote` em `assembly-minutes.js` e `assembly-presence.js` | filtra com fronteira inclusiva (`signedAt > closesAt`, igual à regra desta spec); `closesAt = 0` vira "sem prazo" | só exige o campo `sig` não vazio | `scripts/assembly-minutes.mjs` apura no mesmo núcleo (`tallyAgendaVotes`): `signedAt` maior e, no empate, a maior `sig` (binária); voto depois de `closedAt` não conta | não se aplica |
| Enquete cívica | `tallyCivicVotes` em `civic-post.js` | **não tem** prazo | **não confere** | `>=` no `ts`/`editedAt`: o último do array vence o empate | não |

Pontos que esta spec decide para os três: fronteira **inclusiva** no prazo (`ts > closesAt` é tardio, como a assembleia já faz; só a governança e a enquete mudam), desempate por `id` com comparação binária, assinatura conferida por `verify` injetado, `closesAt` sem valor utilizável é inválido. Unificar os três num apurador só é o RS-03; esta spec não muda código.

## 10. Decisões do mantenedor

Decididas em 2026-12-11 (opção recomendada) e escritas acima como regra:

1. **Quórum e abstenção** (4.7): a abstenção conta no quórum e não entra na maioria. Emenda de 2026-12-11: aprovar também exige um piso de votos decisivos, `sim + não ≥ ceil(minQuorum / 2)`; sem o piso o estado é `expired` (ninguém decidiu), não `rejected`.
2. **Janela** (4.4): `[createdAt, closesAt]` fechada nos dois extremos, voto tardio visível e fora da contagem, resultado "provisório" depois do prazo.
3. **`closesAt = 0`** (4.1): `invalid`, nunca "aberta para sempre".
4. **Desempate** (4.2): `(ts, id)`, comparação binária, a mesma regra nos três apuradores.
5. **Encerramento assinado** (4.4): só reservado, sem efeito na v0.
6. **`ts` no futuro** (4.3): a guarda de admissão fica fora do RS-13.

Padrões mantidos desde o rascunho, ainda reversíveis editando esta spec e o teste:

- **Voto mutável até o prazo** (4.2), como hoje.
- **`ts` autodeclarado** (seção 7): limite aceito da v0, dito na tela.
- **Mínimo e máximo do prazo** (4.1): 1 hora e 30 dias.
- **Tolerância de relógio na admissão** (4.3): 5 minutos.
- **Voto com `ts < createdAt`** (4.4): não conta e fica visível. Alternativa: contar, como hoje; seria aceitar o relógio atrasado ao custo de aceitar também voto antedatado.

## 11. Pacote e recibo exportados pela tela

Na tela da proposta, "Baixar pacote" gera `vox-deliberation-bundle-v0`: `proposal`, `votes`, `memberships` e `now` no topo (entrada válida de `scripts/verify-deliberation.mjs`), mais `omitted` (`votes`, `memberships` e `details` com o motivo). Os posts saem na forma em que foram assinados (a que `sig` cobre), nunca na forma de tela do cache, que acrescenta campos e quebra a assinatura. Só entram posts com `sig` e `pubKey`, e das adesões só as de quem votou nesta proposta. A adesão sintética do fundador de comunidade antiga não tem assinatura: fica em `omitted` com o motivo `adesao_sintetica_do_fundador` (e a tela avisa), e a conferência fora do app conta esse fundador como "não é membro" (a tela o conta). "Baixar recibo do meu voto" gera `vox-vote-receipt-v0`, **informativo**: traz o voto assinado inteiro e o resumo SHA-256 dele; o verificador não lê esse arquivo, e quem quer saber se o voto entrou na contagem procura o valor de `voteId` no campo `id` de `winners` do recibo de apuração. Listas ordenadas por `(ts, id)`; depois do prazo o `now` gravado é o `closesAt`; `exportedAt` e `omitted` ficam fora do `logHash`. Assim dois aparelhos com o mesmo registro de uma votação encerrada obtêm o mesmo `resultHash`. Os arquivos são gerados no aparelho, sem rede. Hoje o módulo da exportação carrega sob demanda e **ainda não está no precache**: offline o botão avisa que não funciona (pendência do PR de release, que mexe em `client/sw.js`).

---

**Versão:** 0.1 · 2026-12-11
