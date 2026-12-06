# Cliente PWA

> **Status:** canônico · **Owner:** mantenedor · **Revisado:** 2026-12-06

[← Raiz](../../README.md) · [← Arquitetura](./README.md)

JavaScript puro em módulos ES, sem bundler. Camadas `app` → `render` → `base`, mais `labs` (experimentos atrás de flag); o subVersus mora em `client/js/dungeon/`. O CI confere as dependências entre camadas (`npm run audit:layers`).

Dados em IndexedDB; o Service Worker mantém o app abrindo sem rede.

Fontes: [docs/ARCHITECTURE.md](../ARCHITECTURE.md) (camadas e portas) · [ARCHITECTURE.md](../../ARCHITECTURE.md) (protocolo e tags) · [ADRs](../adr/README.md) (ex.: [ADR-035](../adr/035-camadas-e-contextos.md)).
