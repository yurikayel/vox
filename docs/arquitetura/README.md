# Arquitetura

> **Status:** canônico · **Owner:** mantenedor · **Revisado:** 2026-12-06

[← Raiz](../../README.md)

Como a Vox é montada: um cliente estático no aparelho e peças opcionais de rede.

![Arquitetura local-first: no aparelho, as camadas app, render e base, labs, dungeon, IndexedDB e Service Worker; opcionais, malha WebRTC, sinalização na porta 3921, relay na porta 3920 e nós locais em 127.0.0.1](./img/arquitetura-local-first.svg)

| Documento | O que traz |
|---|---|
| [Cliente PWA](./cliente-pwa.md) | Camadas, pastas e decisões do cliente. |
| [Nós e plataformas](./nos-e-plataformas.md) | Relay, nós locais, steward e Android. |
