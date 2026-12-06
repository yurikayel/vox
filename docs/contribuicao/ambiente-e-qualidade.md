# Ambiente e qualidade

> **Status:** canônico · **Owner:** mantenedor · **Revisado:** 2026-12-06

[← Raiz](../../README.md) · [← Contribuição](./README.md)

**Requisitos:** Node.js ≥ 22 (`engines` do `package.json`) e Python 3.11+ (o CI roda 3.11, 3.12 e 3.15). O cliente não tem build. Para os testes de navegador: `pip install playwright` e `playwright install chromium`.

```bash
git clone https://github.com/yurikayel/vox.git
cd vox
npm ci
cd client && python -m http.server 8080   # abra http://127.0.0.1:8080/
```

Os módulos ES exigem HTTP, não `file://`. Depois de uma atualização, recarregue com `Ctrl+Shift+R` (o Service Worker pode servir a versão antiga).

| Comando | Para quê |
|---|---|
| `npm test` | Suíte JS (`node:test`) e testes do relay (`unittest`). |
| `npm run test:e2e` | Testes de navegador (`e2e/`). |
| `npm run lint` · `npm run lint:all` | ESLint. |
| `npm run validate` | Antes de abrir PR: lint, orçamento do shell, segredos, complexidade, documentação, camadas, símbolos e testes. |
| `npm run audit:docs` | JSDoc, links relativos, órfãos e banners de status. |
| `npm run coverage` | Cobertura JS e Python. |
| `npm run map` | Mapa do projeto em Markdown (imports, rotas `#/...`, flags `vox.lab.*` e fronteiras críticas); sai no terminal ou em arquivo com `-- --out <arquivo>`, e nunca é versionado. |
| `npm start` | Sinalização WebRTC (`relay/signaling.py`, porta 3921). |

Relay completo: `cd relay && python server.py` (porta 3920). Guia do cliente: [client/DEV.md](../../client/DEV.md). Mais: [scripts e CI](./scripts-e-ci.md).
