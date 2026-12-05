# Kit de segurança da mesa (MVP-29, E1)

> **Status:** aceita (v0; código no PR do kit, faixa 13–17 desligada por `MINORS_ENABLED = false`) · **Owner:** mantenedor · **Revisado:** 2026-12-05
> **Relacionados:** [mesa-rede-v0.md](./mesa-rede-v0.md) · [subversus-vtt-v0.md](./subversus-vtt-v0.md) · `client/js/age-gate.js` · `client/js/report.js`

Ferramentas de segurança dentro da mesa, no estilo de mesas de RPG presenciais, mais o E1 (anti-grooming) para a faixa 13–17.

## 1. Ops (`client/js/dungeon/vtt-safety-reducer.js`)

| Op | Quem | Efeito |
|---|---|---|
| `SAFETY_XCARD` | qualquer jogador | soma 1 ao contador `safety.xCard.count`. O estado **não grava o autor** e o redutor não usa o `ts` da op (o remetente o escolhe); o freio de inundação é o intervalo de 2 s no botão. |
| `SAFETY_LINES_SET` | Mestre | troca a lista de linhas e véus (até 20, 120 caracteres cada). |
| `SAFETY_PAUSE_SET` | Mestre | pausa ou retoma; pausada, a mesa só aceita a carta X. |
| `SAFETY_MUTE_SET` | Mestre | silencia ou reativa um jogador: bloqueia crônica, notas e ações de ficha (texto livre). Rolagens seguem. |
| `SAFETY_EXPEL` | Mestre | o jogador deixa de ter qualquer op aceita; o Mestre não se expulsa. O host também corta o peer: para de enviar snapshot e ops a ele e recusa novo `JOIN` do mesmo `routeId` (lista em `safety.expelled`, que sobrevive ao F5). **Limite conhecido:** a chave da sala não muda; com outra conta o expulso pode reentrar pelo mesmo convite. Rotação da chave fica para depois do piloto. |

As cinco entram em `PLAYER_PASS_OPS` (`vtt-sync-filter.js`): o payload não leva segredo do Mestre. Op `SAFETY_*` desconhecida continua caindo em `refreshSnapshot`.

## 2. Limite honesto da carta X

O estado e a tela não mostram quem acionou. Mas o transporte da mesa assina cada op e leva `op.actor`, então o Mestre e os pares **recebem** quem enviou. O anonimato vale na interface e no estado salvo, não contra quem inspeciona o tráfego.

## 3. E1 (`client/js/dungeon/mesa-e1-menor.js`)

- Faixa 13–17 só entra em mesa com responsável vinculado e **por convite direto**; `attachVttPlayerJoin` recusa antes de abrir canal (`menor_sem_responsavel`).
- Falas de desconhecido não aparecem para a faixa 13–17 (só Mestre, a própria pessoa e contatos conhecidos). É só exibição: a fala ainda chega ao aparelho, porque o remetente não conhece a faixa do destinatário. A mesa não tem voz; não há regra de voz.
- A mesa mostra o aviso ao adolescente (denunciar, desvincular, canais oficiais).
- A denúncia da mesa (`mesa-report.js`) grava o registro de `report.js` sem faixa etária e não avisa o denunciado. Motivo grave (inclui "criança") mostra os canais oficiais e não vai ao fluxo comunitário. Limite: a denúncia fica salva só no aparelho de quem denuncia; ninguém da mesa a recebe (`deliver` ainda é vazio).
