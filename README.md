# 📣 Vox — plataforma comunitária local-first

[![Client](https://img.shields.io/badge/PWA-Vanilla%20ES%20Modules-orange.svg)](./client)
[![License: AGPL v3](https://img.shields.io/badge/License-GNU%20AGPLv3-crimson.svg)](./LICENSE)
[![Offline](https://img.shields.io/badge/PWA-Offline%20Local--First-informational.svg)](./client/sw.js)

**A Vox** é um aplicativo web instalável (PWA) *local-first* para pessoas reais: conta, chaves e dados nascem no seu aparelho, sem servidor central de login, sem leilão de alcance e sem etapa de build.

Na **Praça**, comunidades conversam por feeds, fóruns, enquetes e mensagens diretas cifradas de ponta a ponta. Atrelada à mesma identidade e à mesma arquitetura offline, a Vox também oferece módulos integrados, entre eles **o subVersus**, sua funcionalidade dedicada a roleplay e mesas virtuais.

> [!IMPORTANT]
> **Estado honesto (dez/2026, MVP/Alpha).** A rede pública da Vox segue em laboratório. A validação inicial presencial roda sobre **o subVersus**, e as proteções para menores de 18 anos ficam sob flag desligada (`MINORS_ENABLED`): hoje o app aceita só 18+. Detalhes em [Estado e limitações](./docs/produto/estado-e-limitacoes.md).

## Documentação canônica

| Categoria | Para quê | Comece por |
|---|---|---|
| **Produto** | Visão, Praça, princípios, estado do MVP | [docs/produto](./docs/produto/README.md) |
| **Uso** | Conta, backup, recuperação, Praça e mensagens | [docs/uso](./docs/uso/README.md) |
| **Segurança e legal** | Chaves, criptografia, ameaças, LGPD | [docs/seguranca](./docs/seguranca/README.md) |
| **O subVersus** | Mesa de roleplay, fichas, Escudo do Mestre | [docs/subversus](./docs/subversus/README.md) |
| **Arquitetura** | Cliente PWA, relay, nós e plataformas | [docs/arquitetura](./docs/arquitetura/README.md) |
| **Contribuição** | Ambiente, qualidade, CI, governança | [docs/contribuicao](./docs/contribuicao/README.md) |

Mapa mestre de toda a documentação: [docs/README.md](./docs/README.md). Arquivos da comunidade: [SECURITY](./SECURITY.md) · [CONTRIBUTING](./CONTRIBUTING.md) · [GOVERNANCE](./GOVERNANCE.md) · [CHANGELOG](./CHANGELOG.md) · [LICENSE](./LICENSE).

## Início rápido

Requer Node.js ≥ 22 e Python 3.11+.

```bash
git clone https://github.com/yurikayel/vox.git
cd vox
npm ci
cd client && python -m http.server 8080   # abra http://127.0.0.1:8080/
```

Resto do ambiente, testes, `npm run validate` e `npm run map`: [ambiente e qualidade](./docs/contribuicao/ambiente-e-qualidade.md).

## 📜 Licença

**GNU AGPL-3.0-or-later** ([`LICENSE`](./LICENSE); [ADR-015](./docs/adr/015-licenciamento-agplv3-e-governanca-de-bem-comum.md)).

- **Conteúdo de sistemas de RPG (CC-BY-4.0):** o pacote `5e` da ficha usa só nomes e matemática do SRD 5.2. Este trabalho inclui material do System Reference Document 5.2 ("SRD 5.2") da Wizards of the Coast LLC, disponível em https://www.dndbeyond.com/srd. O SRD 5.2 é licenciado sob a Creative Commons Attribution 4.0 International License (https://creativecommons.org/licenses/by/4.0/legalcode). Os pacotes `t20` e `gurps4e` (quando existirem) trarão apenas estrutura e matemática; textos e catálogos ficam com o jogador ([spec](./docs/specs/ficha-personagem-brainstorm-v0.md), §9).

## Releases e validação

SHA, contagem de testes e versão do Service Worker não ficam neste arquivo. A fonte única é [docs/release-metadata.json](./docs/release-metadata.json), gerada por `npm run release-line`; o histórico está no [CHANGELOG](./CHANGELOG.md).
