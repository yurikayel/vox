# Nota de lançamento: subVersus, mesa presencial (MVP)

> **Status:** canônico (nota de lançamento do MVP presencial) · **Owner:** mantenedor · **Revisado:** 2026-12-14

Escopo: mesa presencial local-first, em um aparelho compartilhado ou em duas abas do mesmo navegador. Não exige servidor nem gera custo recorrente. O número do corte e a lista de mudanças ficam em [CHANGELOG.md](../../CHANGELOG.md) e em [release-metadata.json](../release-metadata.json).

## O que já está pronto

- **Primeira mesa:** fluxo guiado com checklist, campanhas salvas no navegador (IndexedDB) e confirmação em duas etapas ("Confirmar exclusão") antes de apagar uma campanha.
- **Fichas multi-sistema:** Tormenta20, 5e e GURPS, com assistente de criação (Rápido, Guiado passo a passo e Importar de arquivo `.voxchar`). O assistente pergunta o sistema e cria fichas de 5e e de Tormenta20; GURPS não é oferecido para ficha nova até a ficha rolar 3d6, e as fichas GURPS que já existem continuam abrindo.
- **Mochila e progressão:** inventário com carga, equipamentos e subida de nível.
- **Escudo do Mestre:** botão **Papel atual** alterna entre **Mestre (vê Camada GM)** e **Prévia Jogador (Zero-Spoiler)**. NPCs ocultos ficam na camada do Mestre, e o PV de um token configurado como "status" sai do que o jogador recebe.
- **Notas:** notas `gm_only` ficam só com o Mestre. Notas `player_private` só podem ser criadas e editadas pelo próprio dono, e a projeção para os demais jogadores as omite (correção do [#902](https://github.com/yurikayel/vox/pull/902)).
- **Mesa tática:** **+ Andar**, **Cobrir Névoa**, **Rolar Iniciativa**, **Próximo Turno →**, condições e áreas de efeito.
- **Pedir teste:** no painel **Pedir teste aos jogadores** (só para o Mestre), o botão **Pedir teste** envia o pedido de perícia com CD pública ou oculta a até 8 jogadores ([#900](https://github.com/yurikayel/vox/pull/900)).
- **Rolagens secretas:** chip **Só para o Mestre** e comando `/gmroll`.
- **Calendário e lore:** **+1 Rodada**, **+10 min**, **Descanso Curto**, **Descanso Longo**; importação de `.md` e `.canvas`; cofre de lore com divisão de segredo (Shamir).
- **Backup:** **Exportar .voxrpg.zip**, **Exportar Cifrado (.voxrpg.enc)**, **Exportar Crônica .md** e importação desses formatos.

## Limites conhecidos

1. **Campanhas separadas por conta, no mesmo armazenamento (D3).** Cada conta do navegador vê só as próprias campanhas; campanha gravada antes da separação fica sem dono até uma conta assumi-la. A separação é da tela, não protege de quem controla o aparelho. Detalhes em [Estado e limitações](../produto/estado-e-limitacoes.md).
2. **Offline com exceções (D5).** Depois de uma visita com internet, a mesa abre e recarrega sem internet (módulos de `dungeon/` em `SHELL_ASSETS`, no `client/sw.js`). O assistente de criação de ficha, a ficha portátil (`.voxchar`) e a ligação entre aparelhos ficam fora do cache: crie as fichas com a internet ligada.

## Recursos experimentais (desligados por padrão)

Fora do compromisso deste MVP: `vox.lab.mesa-rede` (sincronização entre aparelhos), `vox.lab.fairplay` (rolagem verificável) e `vox.lab.diorama` (visão 2.5D).

## Para a primeira sessão

- Ao encerrar, use **Exportar .voxrpg.zip** para guardar uma cópia fora do navegador.
- Com um aparelho só, passe-o ao jogador com **Papel atual: Prévia Jogador (Zero-Spoiler)** ativo, ou use uma segunda aba na tela de Mesa.
