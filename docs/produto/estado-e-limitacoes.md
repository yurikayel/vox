# Estado e limitações (dez/2026, MVP/Alpha)

> **Status:** canônico · **Owner:** mantenedor · **Revisado:** 2026-12-07

[← Raiz](../../README.md) · [← Produto](./README.md)

![Maturidade: o que está pronto sem flag, o que é experimental e vem desligado (vox.lab.mesa-rede, vox.lab.fairplay, vox.lab.diorama) e o que ainda é laboratório](./img/maturidade-e-flags.svg)

## Estado honesto

- **Laboratório:** a rede pública da Vox ainda não está aberta; o piloto humano não começou e faltam parecer jurídico, resposta a conteúdo grave e *bus factor* ≥ 2.
- **Validação presencial sobre o subVersus:** a mesa roda sem servidor, em um aparelho compartilhado ou em duas abas do mesmo navegador. Mesa entre aparelhos (`vox.lab.mesa-rede`), rolagem verificável (`vox.lab.fairplay`) e visão 2.5D (`vox.lab.diorama`) são experimentais e vêm desligados.
- **Faixa de idade:** hoje o app aceita só 18+. O acesso 13+ com conta 18+ de responsável vinculada ainda não está pronto: a constante de build `MINORS_ENABLED` (em `client/js/age-gate.js`) está `false`. Política: [politica-13-parental.md](../product/politica-13-parental.md).
- **O release MVP/Alpha não habilita o piloto 13+.** O código da faixa 13-17 vai junto, mas desligado. Ligar a faixa exige outro build, com `MINORS_ENABLED` em `true` e novo corte do Service Worker; só com ela ligada vale o isolamento completo entre contas do mesmo aparelho.

## Limitações conhecidas

- **Campanhas sem filtro por dono:** a lista lê todas as campanhas salvas no navegador, sem separar por conta.
- **Recarga totalmente offline:** os módulos do subVersus (`client/js/dungeon/`) não estão no cache do Service Worker; sem internet, recarregar a página pode impedir a mesa de abrir. Mantenha a aba aberta.
- **Conta provisória:** sem backup ou saída, perder o aparelho é perder a conta.
- **Sinalização frágil:** poucos nós e sem TURN; a malha entre aparelhos distantes pode não conectar.
- **Iniciativa do Mestre no jogador ([#955](https://github.com/yurikayel/vox/issues/955)) está parcial.** A sincronização tem teste de regressão (`tests/mesa-iniciativa-chega-ao-jogador.test.js`), mas a falha relatada em sessão manual (o jogador vê só o próprio personagem) não foi reproduzida nem confirmada como resolvida na tela. A issue segue aberta.
- **Zoom de 400% com a dock da mesa aberta:** em 320x256 os atalhos Carta X e Denunciar continuam na tela e clicáveis, porque o corpo da dock encolhe para o espaço que sobra e rola por dentro. O preço é uma dock de poucas linhas visíveis nessa janela. Só esse tamanho tem teste (`e2e/test_mesa_denunciar_e2e.py`); janelas ainda mais baixas não foram medidas.
- **DMs do formato antigo (v1) têm prazo:** envelopes v1, sem prova de remetente, são abertos até 05/01/2027 (00:00 UTC), 30 dias depois da data de referência do release (`DM_V2_RELEASE_MS`, 06/12/2026, em `client/js/dm-envelope-v2.js`). Depois disso são descartados; quem não atualizar o app até lá deixa de ser lido por quem atualizou.
- **Guardiões** (divisão de segredo de Shamir) estão parciais.
- **Governança concentrada** em uma pessoa (*bus factor* 1): proposta pública não garante merge.

## Fontes vivas

[FEATURES.md](../FEATURES.md) (o que existe de fato) · [ROADMAP.md](../ROADMAP.md) (plano vivo) · [THREAT-MODEL.md §4](../THREAT-MODEL.md#4-riscos-aceitos-por-enquanto) (riscos aceitos)
