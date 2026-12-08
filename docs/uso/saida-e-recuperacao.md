# Saída e recuperação

> **Status:** canônico · **Owner:** mantenedor · **Revisado:** 2026-12-06

[← Raiz](../../README.md) · [← Uso](./README.md)

![Identidade e backup: a chave nasce no navegador, protegida por um cofre aberto pela senha; saídas são senha soberana, frase de recuperação, arquivo .voxid e guardiões (parcial); não existe "esqueci minha senha"](./img/identidade-e-backup.svg)

- A chave da conta (ECDSA P-256) fica num **cofre** aberto pela senha, no seu aparelho.
- **Não existe "esqueci minha senha"** num servidor: sem backup, perder o aparelho é perder a conta.
- **Saídas:** senha soberana, frase de recuperação de 12 palavras e arquivo `.voxid`. Os **guardiões** (divisão de segredo de Shamir) estão **parciais**.
- A tela `#/backup` guia a criação da saída.

Decisões: [ADR-025](../adr/025-cofre-v2-so-a-senha-abre.md) (cofre v2), [ADR-032](../adr/032-login-perene-a-conta-nasce-com-saida.md) (frase e guardiões) e [ADR-037](../adr/037-cofre-na-malha.md) (cofre na malha). Telas: [backup e recuperação](../produto/telas-vox.md).
