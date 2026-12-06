# Estado e limitações (dez/2026, MVP/Alpha)

> **Status:** canônico · **Owner:** mantenedor · **Revisado:** 2026-12-06

[← Raiz](../../README.md) · [← Produto](./README.md)

![Maturidade: o que está pronto sem flag, o que é experimental e vem desligado (vox.lab.mesa-rede, vox.lab.fairplay, vox.lab.diorama) e o que ainda é laboratório](./img/maturidade-e-flags.svg)

## Estado honesto

- **Laboratório:** a rede pública da Vox ainda não está aberta; o piloto humano não começou e faltam parecer jurídico, resposta a conteúdo grave e *bus factor* ≥ 2.
- **Validação presencial sobre o subVersus:** a mesa roda sem servidor, em um aparelho compartilhado ou em duas abas do mesmo navegador. Mesa entre aparelhos (`vox.lab.mesa-rede`), rolagem verificável (`vox.lab.fairplay`) e visão 2.5D (`vox.lab.diorama`) são experimentais e vêm desligados.
- **Faixa de idade:** hoje o app aceita só 18+. O acesso 13+ com conta 18+ de responsável vinculada ainda não está pronto: a constante de build `MINORS_ENABLED` (em `client/js/age-gate.js`) está `false`. Política: [politica-13-parental.md](../product/politica-13-parental.md).

## Limitações conhecidas

- **Campanhas sem filtro por dono:** a lista lê todas as campanhas salvas no navegador, sem separar por conta.
- **Recarga totalmente offline:** os módulos do subVersus (`client/js/dungeon/`) não estão no cache do Service Worker; sem internet, recarregar a página pode impedir a mesa de abrir. Mantenha a aba aberta.
- **Conta provisória:** sem backup ou saída, perder o aparelho é perder a conta.
- **Sinalização frágil:** poucos nós e sem TURN; a malha entre aparelhos distantes pode não conectar.
- **Guardiões** (divisão de segredo de Shamir) estão parciais.
- **Governança concentrada** em uma pessoa (*bus factor* 1): proposta pública não garante merge.

## Fontes vivas

[FEATURES.md](../FEATURES.md) (o que existe de fato) · [ROADMAP.md](../ROADMAP.md) (plano vivo)
