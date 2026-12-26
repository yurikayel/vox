# Kit de segurança da mesa (MVP-29, E1)

> **Status:** aceita (v0; código no PR do kit, faixa 13–17 desligada por `MINORS_ENABLED = false`) · **Owner:** mantenedor · **Revisado:** 2026-12-06
> **Relacionados:** [mesa-rede-v0.md](./mesa-rede-v0.md) · [subversus-vtt-v0.md](./subversus-vtt-v0.md) · `client/js/age-gate.js` · `client/js/report.js`

Ferramentas de segurança dentro da mesa, no estilo de mesas de RPG presenciais, mais o E1 (anti-grooming) para a faixa 13–17.

## 1. Ops (`client/js/dungeon/vtt-safety-reducer.js`)

| Op | Quem | Efeito |
|---|---|---|
| `SAFETY_XCARD` | qualquer jogador | soma 1 ao contador `safety.xCard.count`. O estado **não grava o autor** e o redutor não usa o `ts` da op (o remetente o escolhe); o freio de inundação é o intervalo de 2 s no botão. |
| `SAFETY_LINES_SET` | Mestre | troca a lista de linhas e véus (até 20, 120 caracteres cada). |
| `SAFETY_PAUSE_SET` | Mestre | pausa ou retoma; pausada, a mesa só aceita a carta X. |
| `SAFETY_MUTE_SET` | Mestre | silencia ou reativa um jogador: bloqueia crônica, notas e ações de ficha (texto livre). Rolagens seguem. |
| `SAFETY_EXPEL` | Mestre | o jogador deixa de ter qualquer op aceita; o Mestre não se expulsa. O host também corta o peer: para de enviar snapshot e ops a ele e recusa novo `JOIN` do mesmo `routeId` (lista em `safety.expelled`, que sobrevive ao F5). Também **fecha a porta**: liga a admissão manual (seção 6). |
| `SAFETY_ADMISSION_SET` | Mestre | `{ admission: "manual" }` fecha a porta sem expulsar ninguém. Só fecha: não existe op para reabrir. |
| `SAFETY_ADMIT` | Mestre | põe um `routeId` em `safety.admitted` (e o tira de `safety.refused`). Expulso não é readmitido. |
| `SAFETY_REFUSE` | Mestre | grava um `routeId` em `safety.refused` (teto de 64; cheia, sai a recusa mais antiga). |

Sete entram em `PLAYER_PASS_OPS` (`vtt-sync-filter.js`): o payload não leva segredo do Mestre. A `SAFETY_XCARD` tem filtro próprio (seção 2). Op `SAFETY_*` desconhecida continua caindo em `refreshSnapshot`.

## 2. A carta X é anônima para os outros jogadores, não para o Mestre

A tela mostra só "Alguém pediu uma pausa", sem número e sem pedir que o grupo converse, e o estado salvo não guarda o autor. O jogador assina a op e o Mestre confere a assinatura, então o **Mestre sabe** quem acionou: é isso que impede quem foi expulso ou silenciado de acionar a carta X com a chave da sala. Os outros jogadores recebem uma cópia anônima (`filterXCard` em `vtt-sync-filter.js`): sem a rota, a chave pública, a assinatura e o payload de quem acionou, com o Mestre como autor (é ele quem repassa), para o redutor do jogador aceitar a op. Na interface, prometer só isto: os outros jogadores não sabem quem foi.

## 3. E1 (`client/js/dungeon/mesa-e1-menor.js`)

- Faixa 13–17 só entra em mesa com responsável vinculado e **por convite direto**; `attachVttPlayerJoin` recusa antes de abrir canal (`menor_sem_responsavel`).
- Falas de desconhecido não aparecem para a faixa 13–17 (só Mestre, a própria pessoa e contatos conhecidos). É só exibição: a fala ainda chega ao aparelho, porque o remetente não conhece a faixa do destinatário. A mesa não tem voz; não há regra de voz.
- A mesa mostra o aviso ao adolescente (denunciar, desvincular, canais oficiais).
- A denúncia da mesa (`mesa-report.js`) grava o registro de `report.js` sem faixa etária e não avisa o denunciado. Motivo grave (inclui "criança") mostra os canais oficiais e não vai ao fluxo comunitário. Limite: a denúncia fica salva só no aparelho de quem denuncia; ninguém da mesa a recebe (`deliver` ainda é vazio).
- **A denúncia acolhe antes de pedir detalhes.** São três passos: motivo (sem campo de texto), acolhida (ajuda e saída antes do texto, que é opcional) e guardado. Motivo grave, assédio e ódio abrem os canais de ajuda; nos demais eles ficam a um toque. "Sair da mesa" está nos três passos e não pede nada: `safetyLeaveTable` fecha a sala, esquece o convite da aba e volta ao Acampamento, sem mandar op nem texto. Sair não guarda a anotação. A tela só diz "guardamos" depois de conferir que o registro ficou no aparelho. Teste: `tests/mesa-denuncia-acolhe.test.js`.

## 4. Textos pendentes de revisão profissional

Os textos de `renderMesaReportFormHtml`, `renderMesaReportCareHtml`, `renderMesaReportDoneHtml` (inclusive o caso grave) e de `renderTeenNoticeHtml` seguem a proposta da revisão psicológica e **precisam ser revistos por psicólogo ou assistente social habilitado** antes do piloto. A orientação sobre guardar ou não o conteúdo recebido ficou de fora (pede revisão jurídica). Ficam para depois: sugestão de linhas pelos jogadores, chat "fora de cena" durante a pausa e o botão sempre visível na mesa (âncora: `#mesa-seguranca`, `data-dungeon="safety-report"`).

## 5. Ação recusada aparece na tela

`dispatchCampaignOp` (`client/js/dungeon/dungeon-sync-bridge.js`) lança um erro com `code: "op_recusada"` quando o documento salvo recusa a op (autor que o documento não reconhece como Mestre, mesa pausada, fase errada). Nada é gravado, a ação não escreve aviso de sucesso e a tela mostra o aviso de erro. Vale para todas as ações da mesa, inclusive pausar, silenciar e expulsar.

**Limite conhecido:** depois de recarregar a página, o aparelho do Mestre perde a chave da mesa, que hoje só existe na memória da aba. Até a sessão do anfitrião ser guardada no aparelho, pausar e expulsar falham com esse aviso em vez de parecer que funcionaram. Teste: `tests/mesa-op-recusada-visivel.test.js`.

## 6. Admissão manual (porta fechada)

Invariante: **quem foi expulso não volta a ler nem a escrever nesta mesa sem uma ação do Mestre.** Código: `vtt-safety-reducer.js` (listas), `vtt-sync-expel.js` (porteiro do host), `vtt-sync-codec.js` (par do jogador por aba), `screen-table-safety.js` (fila do Mestre). Testes: `tests/mesa-admissao-manual-*.test.js`, `tests/mesa-chave-jogador-aba.test.js` e `e2e/test_mesa_expulsao_admissao_e2e.py`.

- **Quando liga.** `safety.admission` nasce `"auto"`. Vira `"manual"` na primeira expulsão, e a mesa aberta num aparelho com a faixa 13+ ligada (`minorsFlag()`) já recebe `SAFETY_ADMISSION_SET` antes de o par do Mestre existir (`vtt-host-wire.js`), seja a campanha nova, antiga ou restaurada. A regra olha a faixa ligada no aparelho, não a idade do Mestre: o host não sabe a idade de quem entra.
- **Quem está admitido.** Na virada para manual, `safety.admitted` é montada a partir do `fairplay.admitted` do documento (uma entrada por `FAIRPLAY_ADMIT`, que o host grava na entrada de cada jogador), sem o expulso. Nunca vem da memória do Mestre, que o F5 esvazia. Depois disso só `SAFETY_ADMIT` e `SAFETY_EXPEL` mudam a lista. Com a flag de laboratório do Fairplay ligada, quem ainda esperava a aprovação do Fairplay na hora da virada não está em `fairplay.admitted` e volta para a fila da mesa.
- **O porteiro (`handleUnlessExpelled`).** Lê as listas do documento a cada mensagem. Quem não está admitido fica fora de `connectedPlayers`: não recebe `SNAPSHOT_FILTERED`, `COMMIT_OP`, crônica nem `BLOB_CHUNK` (o `WANT_BLOB` dele é descartado). O `HELLO_SYNC` recebe só `{ kind: "PENDING", roomKey }`, sem nada da campanha, e entra na fila; o `ACTION_OP` volta como `OP_REJECTED` (`not_admitted`). O redutor repete a regra (`safetyAllowsOp`), e o filtro de envio (`filterOpForPlayer`) não manda op a quem saiu da lista.
- **`op.actor` tem de ser `msg.from`.** Op assinada por um jogador e enviada por outro remetente é recusada (`unauthorized`), com a porta aberta ou fechada.
- **Fila do Mestre.** Em memória, com teto de 20 pedidos (cheia, sai o mais antigo). O painel mostra o nome anunciado, 10 hex do fim do `routeId` e o aviso "Mesmo nome de alguém da mesa". "Deixar entrar" grava `SAFETY_ADMIT` e `FAIRPLAY_ADMIT` (uma aprovação vale para a mesa e para as rolagens) e manda o snapshot. "Recusar" grava `SAFETY_REFUSE`: o recusado recebe a recusa final e não volta à fila, nem depois do F5. Depois do F5 do Mestre a fila se refaz sozinha: o `HOST_BACK` faz cada aba que esperava reenviar o pedido.
- **Limite de taxa.** Remetente não admitido tem 6 mensagens a cada 2 s; todos os não admitidos somados, 40 a cada 2 s. O excesso é descartado sem resposta e, para quem já ficou na porta, sem leitura do disco.
- **Identidade do jogador por aba.** O par de chaves do jogador é gerado com a chave privada **não extraível** e guardado no IndexedDB (`vox-vtt-player-keys`); o `sessionStorage` guarda só um id aleatório da aba (`vox-vtt-tab`), nunca material de chave. Recarregar a aba mantém o `routeId` (o admitido não volta à fila; o expulso segue expulso); aba nova nasce com outro e cai na fila. O par vale para a conta que o criou: troca de conta na aba e "Sair rápido" tiram o id antes de qualquer navegação, e o apagar-conta leva o id (prefixo `vox-`) e o banco (`DEVICE_DATABASES`). O "Sair rápido" não espera o banco: anota o id da aba em `vox-vtt-tab-forget` (`localStorage`) e o par órfão é apagado na próxima abertura do app (`sweepForgottenMesaTabs`, chamado no boot) ou entrada em mesa. Par sem uso há 30 dias também sai na próxima entrada em mesa. O intervalo em que o par órfão fica no aparelho é risco aceito, registrado em [THREAT-MODEL.md §4](../THREAT-MODEL.md).

**Limites conhecidos.**
- A `roomKey` continua um token de portador e não muda na expulsão: quem a conhece ainda pode **pedir** para entrar, com o nome que quiser. Quem decide é o Mestre; o identificador ao lado do nome é o que distingue os pedidos. Rotação da chave fica para depois do piloto.
- No `BroadcastChannel` (abas do mesmo navegador) todas as abas do perfil ouvem o canal: o porteiro não é fronteira de sigilo ali, e um expulso na mesma máquina ainda pode ver o que trafega. O corte vale no transporte de rede, que entrega por par.
- "Duplicar aba" copia o `sessionStorage`: as duas abas ficam com o mesmo `routeId` e disputam a ordem das ops. "Reabrir aba fechada" pode devolver o id em alguns navegadores. Para o expulso isso não muda nada (segue expulso).
- A admissão é gravada na abertura da mesa (quando o Mestre gera o convite ou retoma a sessão), não na criação da campanha: antes disso não existe par do Mestre e ninguém consegue entrar.
