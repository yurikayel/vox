# Estado e limitações (dez/2026, MVP/Alpha)

> **Status:** canônico · **Owner:** mantenedor · **Revisado:** 2026-12-15

[← Raiz](../../README.md) · [← Produto](./README.md)

![Maturidade: o que está pronto sem flag, o que é experimental e vem desligado (vox.lab.mesa-rede, vox.lab.fairplay, vox.lab.diorama) e o que ainda é laboratório](./img/maturidade-e-flags.svg)

## Estado honesto

- **Laboratório:** a rede pública da Vox ainda não está aberta; o piloto humano não começou e faltam parecer jurídico, resposta a conteúdo grave e *bus factor* ≥ 2.
- **Validação presencial sobre o subVersus:** a Mesa tem entrada própria na navegação da Vox ("subVersus: jogar RPG", na barra de baixo do celular e no menu lateral do computador) e não mostra mais faixa de laboratório. Ela roda sem servidor, em um aparelho compartilhado ou em duas abas do mesmo navegador. Para jogadores em outros celulares, o Mestre marca a opção no convite, sem chave nenhuma; funciona melhor no mesmo Wi-Fi. A chave `vox.lab.mesa-rede` continua valendo só para teste. Rolagem verificável (`vox.lab.fairplay`) e visão 2.5D (`vox.lab.diorama`) são experimentais e vêm desligados.
- **Faixa de idade:** hoje o app aceita só 18+. O acesso 13+ com conta 18+ de responsável vinculada ainda não está pronto: a constante de build `MINORS_ENABLED` (em `client/js/age-gate.js`) está `false`. Política: [politica-13-parental.md](../product/politica-13-parental.md).
- **O release MVP/Alpha não habilita o piloto 13+.** O código da faixa 13-17 vai junto, mas desligado. Ligar a faixa exige outro build, com `MINORS_ENABLED` em `true` e novo corte do Service Worker; só com ela ligada vale o isolamento completo entre contas do mesmo aparelho.

## Limitações conhecidas

- **Campanhas separadas por conta, no mesmo armazenamento:** cada conta do aparelho vê e grava só as próprias campanhas. Campanha gravada antes dessa separação fica sem dono: aparece para qualquer conta do aparelho e só passa a ser de uma conta quando ela a assume. A separação vale para a tela e para a API da mesa, não para quem controla o aparelho, porque todas as contas usam o mesmo armazenamento do navegador (`client/js/dungeon/vtt-store.js`).
- **Mesa offline, com exceções:** depois de uma visita com internet, a mesa abre sem internet, também ao recarregar a página: os módulos de `client/js/dungeon/` estão no cache do Service Worker (teste `e2e/test_offline_boot_e2e.py`). Ficam fora do cache o assistente de criação de ficha ("Nova ficha"), a ficha portátil (`.voxchar`) e a ligação entre aparelhos; sem internet, esses três não abrem. Crie as fichas com a internet ligada.
- **O assistente "Nova ficha" cria só ficha 5e:** o sistema do assistente é fixo (`WIZARD_SYSTEM_ID` em `client/js/dungeon/sheet-wizard.js`). Para Tormenta20, crie a ficha e troque o sistema em **Editar Dados da Ficha** > **Sistema** > **Tormenta20 (estrutura)**.
- **Escudo do Mestre na visão de Jogador:** trocar para Jogador não fecha o Escudo; a rota dele continua mostrando as notas do Mestre. Com a tela virada para os jogadores, troque a visão na tela da Mesa e não abra o Escudo.
- **Botão "Só para o Mestre" na Ficha e na Mesa, não no Escudo:** na Mesa ele fica na gaveta **Dados e crônica**, abaixo do mapa, e aparece pressionado enquanto está ligado. Ligado em qualquer das duas telas, vale para a próxima rolagem feita em qualquer tela, inclusive a fórmula da Mesa (o caminho para o ataque de um NPC, que não tem ficha), e desliga sozinho depois dela.
- **Conta provisória:** sem backup ou saída, perder o aparelho é perder a conta.
- **Sinalização frágil:** poucos nós e sem TURN; a malha entre aparelhos distantes pode não conectar.
- **Iniciativa do Mestre no jogador ([#955](https://github.com/yurikayel/vox/issues/955)) está parcial.** A sincronização tem teste de regressão (`tests/mesa-iniciativa-chega-ao-jogador.test.js`), mas a falha relatada em sessão manual (o jogador vê só o próprio personagem) não foi reproduzida nem confirmada como resolvida na tela. A issue segue aberta.
- **Zoom de 400% com a dock da mesa aberta:** em 320x256 os atalhos Carta X e Denunciar continuam na tela e clicáveis, porque o corpo da dock encolhe para o espaço que sobra e rola por dentro. O preço é uma dock de poucas linhas visíveis nessa janela. Só esse tamanho tem teste (`e2e/test_mesa_denunciar_e2e.py`); janelas ainda mais baixas não foram medidas.
- **DMs do formato antigo (v1) têm prazo:** envelopes v1, sem prova de remetente, são abertos até 05/01/2027 (00:00 UTC), 30 dias depois da data de referência do release (`DM_V2_RELEASE_MS`, 06/12/2026, em `client/js/dm-envelope-v2.js`). Depois disso são descartados; quem não atualizar o app até lá deixa de ser lido por quem atualizou.
- **Guardiões** (divisão de segredo de Shamir) estão parciais.
- **Governança concentrada** em uma pessoa (*bus factor* 1): proposta pública não garante merge.

## Fontes vivas

[FEATURES.md](../FEATURES.md) (o que existe de fato) · [ROADMAP.md](../ROADMAP.md) (plano vivo) · [THREAT-MODEL.md §4](../THREAT-MODEL.md#4-riscos-aceitos-por-enquanto) (riscos aceitos)
