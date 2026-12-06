# Mesa presencial

> **Status:** canônico · **Owner:** mantenedor · **Revisado:** 2026-12-06

[← Raiz](../../README.md) · [← O subVersus](./README.md)

![subVersus, Escudo do Mestre: o Mestre vê a camada do Mestre, notas, NPCs ocultos e PV exato; o jogador vê só o que foi revelado](./img/subversus-escudo-mestre.svg)

O recorte de hoje é **presencial**: funciona sem servidor, num aparelho compartilhado ou em duas abas do mesmo navegador. Convite entre aparelhos diferentes depende do recurso experimental `vox.lab.mesa-rede`.

- **Papel atual** alterna entre *Mestre* e *Prévia Jogador*.
- Camada do Mestre, notas do Mestre, NPCs ocultos e PV exato de tokens em modo "status" não chegam ao jogador.
- **Gerar Convite da Mesa (P2P)** cria o link `#/dungeon/entrar/...`.

| Recurso | Estado |
|---|---|
| Mesa presencial, mapa, névoa, iniciativa, fichas, dados, backup | ✅ sem flag |
| Mesa pela rede | 🧪 `vox.lab.mesa-rede` |
| Dados verificáveis (Fair Play) | 🧪 `vox.lab.fairplay` |
| Visão 2.5D | 🧪 `vox.lab.diorama` |

Spec: [subversus-vtt-v0.md](../specs/subversus-vtt-v0.md) · nota do MVP: [nota-lancamento-mvp-presencial.md](../product/nota-lancamento-mvp-presencial.md).
