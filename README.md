# 📣 Vox — plataforma comunitária local-first

[![Client](https://img.shields.io/badge/PWA-Vanilla%20ES%20Modules-orange.svg)](./client)
[![License: AGPL v3](https://img.shields.io/badge/License-GNU%20AGPLv3-crimson.svg)](./LICENSE)
[![Offline](https://img.shields.io/badge/PWA-Offline%20Local--First-informational.svg)](./client/sw.js)

**[Entrar na Vox](https://yurikayel.github.io/vox/)** · **[Ver a documentação](./docs/README.md)**

## Boas-vindas

**A Vox** é um lugar para pessoas reais conversarem e se organizarem sem depender de uma empresa no meio. É um aplicativo web que você instala como qualquer app (um PWA), e tudo nasce no seu aparelho: sua conta, suas chaves e seus dados. Não há servidor central de login, ninguém compra alcance e não há etapa de build para rodar o código.

Na **Praça**, comunidades conversam por feeds, fóruns, enquetes e mensagens diretas cifradas de ponta a ponta. Com a mesma conta e a mesma arquitetura offline, a Vox também traz módulos integrados, entre eles **o subVersus**, a funcionalidade dedicada a roleplay e mesas virtuais.

> [!IMPORTANT]
> **Estado honesto (dez/2026, MVP/Alpha).** A rede pública da Vox segue em laboratório. A validação inicial presencial roda sobre **o subVersus**, e as proteções para menores de 18 anos ficam sob flag desligada (`MINORS_ENABLED`): hoje o app aceita só 18+. Detalhes em [Estado e limitações](./docs/produto/estado-e-limitacoes.md).

## Por onde começar

Cada tema tem a sua pasta de documentação, com um índice curto:

- **[Produto](./docs/produto/README.md):** o que é a Vox, para quem serve, a Praça e os princípios, e um retrato franco do que está pronto, do que é experimental e do que ainda falta.
- **[Uso](./docs/uso/README.md):** o caminho de quem usa: criar a conta, guardar a saída (senha, frase de recuperação, arquivo `.voxid`) e conversar na Praça.
- **[Segurança e legal](./docs/seguranca/README.md):** como a conta e as conversas são protegidas, o que circula na rede e o que a lei brasileira (Marco Civil e LGPD) exige.
- **[O subVersus](./docs/subversus/README.md):** a mesa de roleplay: Escudo do Mestre, primeira mesa e combate, fichas de Tormenta20, GURPS e 5e, e a mesa pela rede, ainda experimental.
- **[Arquitetura](./docs/arquitetura/README.md):** como a Vox é montada: o cliente no aparelho, as camadas do código e as peças opcionais de rede (relay, nós locais, Android).
- **[Contribuição](./docs/contribuicao/README.md):** como rodar, testar e validar, o que cada auditoria confere e como funcionam o fluxo de PR, a governança e os releases.

O mapa completo está em [docs/README.md](./docs/README.md). Arquivos da comunidade: [SECURITY](./SECURITY.md) · [CONTRIBUTING](./CONTRIBUTING.md) · [GOVERNANCE](./GOVERNANCE.md) · [CHANGELOG](./CHANGELOG.md) · [LICENSE](./LICENSE).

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
