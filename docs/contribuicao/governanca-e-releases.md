# Governança e releases

> **Status:** canônico · **Owner:** mantenedor · **Revisado:** 2026-12-06

[← Raiz](../../README.md) · [← Contribuição](./README.md)

1. Leia [CONTRIBUTING.md](../../CONTRIBUTING.md) e [GOVERNANCE.md](../../GOVERNANCE.md).
2. Parta de `develop`: crie uma branch e abra o PR **para `develop`** (`develop` vai para `main` por PR no fechamento de cada lote).
3. Assine os commits com DCO (`git commit -s`): [CONTRIBUTORS.md](../../CONTRIBUTORS.md) · [AUTHORS.md](../../AUTHORS.md).
4. Rode `npm run validate` e atualize a documentação junto com a mudança; crie um fragmento em `changelog.d/`.
5. Falha de segurança: siga [SECURITY.md](../../SECURITY.md); não abra issue pública.

**Releases:** o histórico está em [CHANGELOG.md](../../CHANGELOG.md); SHA, contagem de testes e versão do Service Worker ficam em [release-metadata.json](../release-metadata.json), gerado por `npm run release-line`.

**Licença:** [ADR-015](../adr/015-licenciamento-agplv3-e-governanca-de-bem-comum.md) e [licenca-e-contribuicoes.md](../legal/licenca-e-contribuicoes.md). **Operação sem o mantenedor:** [pacote anti-bus-factor](../operations/pacote-anti-bus-factor.md). Mapa da arquitetura do repo: [ARCHITECTURE.md](../../ARCHITECTURE.md).
