# 🎲 Vox e subVersus — comunidade e mesa de RPG, local-first

[![Client](https://img.shields.io/badge/PWA-Vanilla%20ES%20Modules-orange.svg)](./client)
[![License: AGPL v3](https://img.shields.io/badge/License-GNU%20AGPLv3-crimson.svg)](./LICENSE)
[![Service Worker](https://img.shields.io/badge/SW-v7.176--boot--offline-informational.svg)](./client/sw.js)

**Vox** é um aplicativo web instalável (PWA) *local-first*: sua conta, suas chaves e seus dados nascem no seu aparelho, sem servidor central de login e sem build. Ele reúne duas coisas no mesmo cliente:

- **subVersus (a Mesa):** a mesa de roleplay, onde ficam personagens e vidas interpretadas: uma mesa virtual de RPG de mesa para mestres e jogadores, com mapa, névoa, iniciativa, condições, fichas, notas e rolagem de dados. Sistemas suportados: **Tormenta20**, **GURPS** e **5e**.
- **O Vox (a Praça):** o espaço de pessoas reais e causas reais: feed, comunidades, enquetes e mensagens diretas cifradas, sem leilão de alcance.

![Visão geral: o Vox (pessoas reais, causas reais) e o subVersus (mesa de roleplay) compartilham a mesma base local-first no aparelho; um nó local opcional roda só em 127.0.0.1](./docs/img/readme/diagrama-00-visao-geral.svg)

> **Regra de nomes.** O Vox representa só pessoas reais e causas reais. O subVersus é só roleplay. O produto de mesa se chama **subVersus**, nunca "Vox Mesa".

> [!IMPORTANT]
> **Estado honesto (dez/2026).** A Mesa é um **MVP presencial**: funciona sem servidor, em um aparelho compartilhado ou em duas abas do mesmo navegador. Sincronizar mesas entre aparelhos, rolagem verificável (Fair Play) e a visão 2.5D existem como **recursos experimentais, desligados por padrão**. A rede ainda é um laboratório: o piloto com público não começou. Hoje o app aceita **só maiores de 18 anos**: o alvo 13+ com conta 18+ de responsável vinculada ainda não está pronto e fica desligado (`MINORS_ENABLED = false`). Detalhes em [Status e limitações](#-status-e-limitações-conhecidas).

## 📑 Índice

[O que é](#-o-que-é-o-vox) · [Funcionalidades](#-funcionalidades) · [Diagramas](#-diagramas) · [Telas](#-telas) · [Como rodar](#-como-rodar) · [Como usar](#-como-usar-passo-a-passo) · [Segurança](#-segurança-e-privacidade-em-linguagem-simples) · [Arquitetura](#-arquitetura) · [Estrutura](#-estrutura-do-repositório) · [Contribuir](#-como-contribuir) · [Licença](#-licença) · [Status](#-status-e-limitações-conhecidas)

## 🧭 O que é o Vox

**Para quem:** mestres e jogadores de RPG de mesa que querem uma mesa virtual que funcione no próprio aparelho, sem conta em serviço de terceiros e sem mensalidade; e comunidades locais que querem conversar sem depender de uma plataforma central.

**Princípios**

1. **Local-first.** Conta, chaves, campanhas e fichas ficam no aparelho (IndexedDB e armazenamento do navegador). O app abre sem rede depois da primeira visita.
2. **Permaweb e rede de seguidores.** O conteúdo público é assinado e circula entre aparelhos (você replica o que segue). Nenhum servidor central é obrigatório para usar o app.
3. **Sem servidor central de login.** A identidade é uma chave criada no aparelho.
4. **Honestidade.** O que é laboratório é dito como laboratório; o que é limite é dito como limite ([FEATURES.md](./docs/FEATURES.md) é o catálogo do que existe de fato).
5. **Código aberto (AGPL-3.0-or-later).**

## 🛠️ Funcionalidades

Legenda: ✅ no app sem flag · 🧪 experimental, desligado por padrão.

### Mesa de RPG (`#/dungeon`)

| Recurso | Estado | O que faz |
|---|---|---|
| Primeira mesa | ✅ | Campanhas salvas no navegador e checklist guiado ("Primeira mesa") para criar campanha, pôr mapa, gerar convite e começar. Apagar uma campanha pede confirmação em duas etapas. |
| Mapa | ✅ | Imagem de fundo, tokens, vários andares (**+ Andar**), portas e áreas de efeito. |
| Névoa de guerra | ✅ | **Cobrir Névoa** esconde o mapa dos jogadores; o Mestre revela. |
| Iniciativa e turnos | ✅ | **Rolar Iniciativa** e **Próximo Turno →**, com rastreador na tela. |
| Condições | ✅ | Marcar condições (ex.: Envenenado) em cada token. |
| Fichas | ✅ | Tormenta20, 5e e GURPS; criação **Rápida**, **Guiada em 7 passos** ou **importada** de `.voxchar`; inventário com carga, equipamentos e subida de nível. |
| Notas | ✅ | Notas só do Mestre, notas privadas de cada jogador e notas compartilhadas. |
| Dados | ✅ | Fórmulas como `1d20`, `2d20kh1`; **Só para o Mestre** e `/gmroll` para rolagens secretas; **Pedir teste** aos jogadores com CD pública ou oculta. |
| Escudo do Mestre | ✅ | **Papel atual** alterna entre *Mestre* (vê a camada do Mestre) e *Prévia Jogador* (o que o jogador vê). NPCs ocultos e o PV exato de tokens em modo "status" não chegam ao jogador. |
| Calendário e lore | ✅ | Rodadas, descansos, importação de `.md` e `.canvas`, cofre de lore com divisão de segredo. |
| Backup | ✅ | Exportar `.voxrpg.zip`, `.voxrpg.enc` (cifrado) e crônica em `.md`; importar de volta. |
| Mesa pela rede | 🧪 | Sincronização entre aparelhos (`vox.lab.mesa-rede`, [spec](./docs/specs/mesa-rede-v0.md)). |
| Dados verificáveis (Fair Play) | 🧪 | `vox.lab.fairplay`. |
| Visão 2.5D | 🧪 | `vox.lab.diorama`. |

Lista de rotas, módulos e testes: [FEATURES.md](./docs/FEATURES.md) · nota do MVP: [nota-lancamento-mvp-presencial.md](./docs/product/nota-lancamento-mvp-presencial.md).

### Comunidade, identidade e segurança

- **Praça:** feeds Social e Cívico, comunidades, fórum, enquetes e hashtags.
- **Mensagens diretas (DM)** cifradas de ponta a ponta; cada mensagem leva o remetente provado por assinatura.
- **Identidade:** conta criada no aparelho (ECDSA P-256 via WebCrypto), cofre protegido por senha, frase de recuperação e arquivo `.voxid`; **guardiões** (divisão de segredo de Shamir) estão parciais.
- **Backup e saída da conta:** tela `#/backup`; o app avisa que a conta só existe no navegador até você criar uma saída.
- **Rede:** tela `#/settings/network` e nós locais opcionais (veja [Arquitetura](#-arquitetura)).

## 🗺️ Diagramas

Ilustrações em SVG (fundo próprio, legíveis em tema claro e escuro), em [`docs/img/readme/`](./docs/img/readme/).

### Arquitetura

![Arquitetura: no aparelho ficam o PWA, o IndexedDB, o Service Worker, o subVersus e as chaves; para fora, malha WebRTC entre pares e, opcionais, sinalização, nó local e relay](./docs/img/readme/diagrama-01-arquitetura.svg)

### Local-first: ler e sincronizar

![Leitura em cascata (aparelho, seguidores, nó local, gateways Arweave só de leitura) e troca entre aparelhos com HAVE, WANT e BLOB](./docs/img/readme/diagrama-02-local-first-sync.svg)

### Identidade e chaves

![Fluxo: nome, chave P-256 criada no aparelho, cofre aberto pela senha e saída de recuperação (frase, arquivo .voxid ou guardiões, parcial)](./docs/img/readme/diagrama-03-identidade-chaves.svg)

### Ciclo de uma mesa

![Cinco passos da mesa (criar, preparar, convidar, jogar, guardar) e o que o Mestre e o jogador veem](./docs/img/readme/diagrama-04-ciclo-da-mesa.svg)

### Modelo de privacidade

![Três grupos: só no aparelho, circula assinado e cifrado de ponta a ponta; idade autodeclarada não é provada](./docs/img/readme/diagrama-05-modelo-de-privacidade.svg)

### Camadas do cliente

![Camadas app, render e base, mais dungeon (subVersus), labs e Service Worker](./docs/img/readme/diagrama-06-camadas-do-cliente.svg)

### Estado do MVP

![Três colunas: no app sem flag, experimental e desligado, ainda não pronto (incluindo o acesso 13+)](./docs/img/readme/diagrama-07-estado-do-mvp.svg)

## 🖼️ Telas

Capturas reais do app (tema escuro) rodando localmente, com dados fictícios.

| | |
|---|---|
| ![Visitante vendo o feed, com a faixa convidando a entrar no Vox](./docs/img/readme/01-boas-vindas.png) **Boas-vindas** (visitante) | ![Tela "Sua voz. Sua chave." para entrar no Vox escolhendo um nome](./docs/img/readme/02-criar-conta-nome.png) **Criar conta** (só um nome; a chave nasce no aparelho) |
| ![Último passo: pacto de convivência com confirmação de maioridade](./docs/img/readme/03-pacto-de-convivencia.png) **Pacto de convivência** | ![Início com o feed Social e a barra lateral](./docs/img/readme/04-inicio-feed.png) **Início / feed** |
| ![Acampamento da Mesa com a lista de campanhas do aparelho](./docs/img/readme/05-mesa-acampamento.png) **Mesa: acampamento** | ![Escudo do Mestre com o checklist Primeira mesa](./docs/img/readme/06-mesa-primeira-mesa-mestre.png) **Mesa: Primeira mesa (Mestre)** |
| ![Convite para os jogadores entrarem na mesa](./docs/img/readme/07-mesa-convite-jogadores.png) **Mesa: convite** | ![Mapa tático com a barra de ferramentas em cartão acima do mapa, tokens e névoa de guerra ligada](./docs/img/readme/08-mesa-mapa-e-nevoa.png) **Mesa: ferramentas, mapa e névoa** |
| ![Rastreador de iniciativa recolhível, com a vitalidade de cada combatente na linha, e condições aplicadas a um token](./docs/img/readme/12-mesa-iniciativa-e-condicoes.png) **Mesa: iniciativa com PV e condições** | ![Ficha de personagem com atributos e perícias](./docs/img/readme/13-ficha-de-personagem.png) **Ficha de personagem** |
| ![Tela de mensagens diretas cifradas](./docs/img/readme/09-mensagens-diretas.png) **Mensagens diretas** | ![Tela de rede e ajustes com o estado do nó](./docs/img/readme/10-rede-e-ajustes.png) **Rede e ajustes** |
| ![Tela de backup e criação da senha soberana](./docs/img/readme/11-backup-e-recuperacao.png) **Backup e recuperação** | ![Mesa em tela de celular de 390 pixels com as ferramentas do mapa abertas numa folha na parte de baixo](./docs/img/readme/14-mesa-celular-390.png) **Mesa no celular (390 px)** |

## 🚀 Como rodar

**Pré-requisitos:** Node.js ≥ 22 e Python 3.11+. O cliente não tem etapa de build. Para os testes de navegador (E2E) você também precisa do Playwright para Python e do Chromium (`pip install playwright` e `playwright install chromium`).

```bash
git clone https://github.com/yurikayel/vox.git
cd vox
npm ci                          # dependências de desenvolvimento (lint, testes de mutação)
```

**1. Abrir o app (modo desenvolvimento).** Os módulos ES exigem HTTP, não `file://`:

```bash
cd client
python -m http.server 8080      # abra http://127.0.0.1:8080/
```

Depois de uma atualização o Service Worker pode servir a versão antiga em cache: recarregue com `Ctrl+Shift+R`. Guia completo para quem desenvolve: [client/DEV.md](./client/DEV.md).

**2. Comandos do `package.json` (na raiz do repositório)**

| Comando | Para quê |
|---|---|
| `npm test` | Suíte JS (`node:test`) e testes do relay (`unittest`). |
| `npm run test:client` / `npm run test:relay` | Só o cliente / só o relay Python. |
| `npm run test:e2e` | Testes de navegador com Playwright (`e2e/`). |
| `npm run lint` · `npm run lint:all` | ESLint do cliente / do repositório todo. |
| `npm run validate` | **Antes de abrir PR:** lint, lint do relay, orçamento do shell, segredos, complexidade, documentação, camadas, símbolos e testes. |
| `npm run audit:docs` | Confere JSDoc, links relativos e índice dos docs. |
| `npm run coverage` | Cobertura JS e Python. |
| `npm start` | Sinalização WebRTC (`relay/signaling.py`, porta 3921). |

**3. Relay e nós opcionais (Python, só biblioteca padrão)**

```bash
cd relay
python server.py                # relay completo em http://127.0.0.1:3920 (cache, inbox, memória)
```

Com o relay ligado, a tela `#/settings/network` mostra o estado do nó. Endpoints: [relay/README.md](./relay/README.md). Nós de apoio e de memória: [vox-populi/](./vox-populi/) e [steward-relay-kit.md](./docs/operations/steward-relay-kit.md).

**4. Android.** O wrapper nativo está em [android/](./android/) (Java puro). Para compilar e assinar localmente são necessários JDK 21+ e Android SDK Build-Tools 35; no PowerShell: `powershell -ExecutionPolicy Bypass -File android/build.ps1`. Detalhes em [android/README.md](./android/README.md). Binários de release: [Releases](https://github.com/yurikayel/vox/releases).

## 📖 Como usar, passo a passo

### 1. Primeiro acesso e conta

1. Abra o app e toque em **Entrar no Vox**.
2. Escolha um **nome de exibição**. Nenhum e-mail ou senha de serviço de terceiros é exigido: a chave da conta é criada no seu aparelho.
3. Confirme a maioridade e aceite o pacto de convivência.
4. Você cai no **início (feed)**. Uma faixa avisa que *a conta só existe neste navegador*: vá em `#/backup` e crie sua saída (senha soberana, frase de recuperação ou arquivo `.voxid`) antes de confiar nela para algo importante.

### 2. Criar uma mesa

1. Abra **Mesa** (`#/dungeon`) no menu; é o **acampamento**.
2. Dê um nome à campanha e toque em **Criar Campanha**.
3. Siga o checklist **Primeira mesa** no escudo do Mestre: criar a campanha, pôr um mapa, ligar a névoa, gerar o convite.
4. Em **Papel atual**, escolha *Mestre* para ver tudo ou *Prévia Jogador* para conferir o que os jogadores veem.

### 3. Convidar jogadores

1. No escudo do Mestre, toque em **Gerar Convite da Mesa (P2P)**; o link tem o formato `#/dungeon/entrar/...`.
2. No MVP presencial, o jogador entra **no mesmo navegador** (outra aba) ou você passa o aparelho com *Prévia Jogador* ligada. Convite entre aparelhos diferentes depende do recurso experimental de mesa pela rede.

### 4. Rodar um combate

1. Na **Mesa**, carregue o mapa e **Cobrir Névoa** onde os jogadores ainda não foram.
2. Adicione tokens: jogadores na camada de jogadores, monstros na camada do Mestre (ficam ocultos até **Revelar**).
3. **Rolar Iniciativa**, depois **Próximo Turno →** a cada vez.
4. Selecione um token e marque condições (ex.: Envenenado).
5. Role dados pela bandeja (`1d20`, `2d20kh1`); use **Só para o Mestre** ou `/gmroll` para segredos, e **Pedir teste** para pedir perícias com CD oculta.
6. Ao encerrar, use **Exportar .voxrpg.zip** para guardar uma cópia fora do navegador.

### 5. Ficha

Em `#/dungeon/ficha/<id>`: crie pelo assistente (**Rápido**, **Guiado** ou **Importar** `.voxchar`), edite atributos, itens e habilidades, e exporte para levar a outra mesa.

## 🔐 Segurança e privacidade em linguagem simples

- **Quem manda na sua conta é uma chave guardada no seu aparelho.** Não existe "esqueci minha senha" num servidor: se você perder o aparelho sem backup, a conta some. Por isso o app insiste em criar uma saída (backup, frase, `.voxid`).
- **Posts e mensagens são assinados.** Isso prova quem escreveu; não prova que a pessoa é "uma só".
- **DMs são cifradas de ponta a ponta.** Quem retransmite não lê o conteúdo.
- **O Mestre vê mais do que o jogador, de verdade.** Camada do Mestre, notas do Mestre, NPCs ocultos e PV exato de tokens em modo "status" não são enviados ao jogador; o teste automático confere isso.
- **O que circula na rede pode ser replicado** por quem a segue. Publicar é sempre ato seu; o app não publica sozinho.
- **Sem alcance comprado nem ranking opaco.**
- **Idade:** hoje só vale 18+, por autodeclaração. Autodeclaração e vínculo de chave **não provam** idade nem parentesco, e o app não coleta data de nascimento, documento nem selfie. O acesso 13+ com responsável vinculado está em [desenho](./docs/product/politica-13-parental.md), desligado por padrão e sem parecer jurídico.

Para o detalhe: [SECURITY.md](./SECURITY.md) (como reportar uma falha com responsabilidade), [modelo de ameaças](./docs/THREAT-MODEL.md) e [IDENTITY.md](./docs/IDENTITY.md). Conformidade com a lei brasileira: [COMPLIANCE-BR.md](./docs/legal/COMPLIANCE-BR.md).

## ⚙️ Arquitetura

![Arquitetura do Vox: aparelho com PWA, IndexedDB, Service Worker, subVersus e chaves; malha WebRTC, sinalização, nó local e relay opcionais](./docs/img/readme/diagrama-01-arquitetura.svg)

- **Cliente** (`client/`): JavaScript puro em módulos ES, sem bundler. Camadas `app` → `render` → `base`, mais `labs` ([docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md), [ADR-035](./docs/adr/035-camadas-e-contextos.md)). A Mesa mora em `client/js/dungeon/`.
- **Relay** (`relay/`): Python com biblioteca padrão; sinalização WebRTC e relay completo são dois processos.
- **Nós opcionais:** `Vox Populi` (apoio leve) e `Vox Memoria` (memória perene), um por aparelho, só em loopback ([ADR-011](./docs/adr/011-taxonomia-tripartite-produtos-vox.md)).
- Protocolo e tags: [ARCHITECTURE.md](./ARCHITECTURE.md).

## 📁 Estrutura do repositório

```text
vox/
├── client/       PWA (JS puro sem build): js/app, js/render, js/identity, js/dungeon (Mesa), sw.js
├── relay/        Backend Python: signaling.py, server.py, blind_relay.py, deploy/
├── android/      Wrapper Android (Java puro) e build.ps1
├── vox-populi/   Serviço systemd para Linux / Raspberry Pi
├── packaging/    Instaladores desktop, Vox Memoria para Windows e kits de steward
├── workers/      Cloudflare Workers (ex.: credenciais TURN)
├── rust/         Nós em Rust
├── tools/        Utilitários de desenvolvimento
├── scripts/      Qualidade e CI: complexidade, camadas, docs-audit, release-line
├── tests/        Suíte do cliente (node:test); testes do relay em relay/test_*.py
├── e2e/          Testes de navegador (Playwright, Python)
└── docs/         Documentação canônica; índice em docs/README.md; capturas e diagramas em docs/img/readme/
```

Índice completo da documentação: [docs/README.md](./docs/README.md) · [GLOSSARIO.md](./docs/GLOSSARIO.md) · [ROADMAP.md](./docs/ROADMAP.md) · [CHANGELOG.md](./CHANGELOG.md).

| Quero saber… | Leia |
|---|---|
| O que existe de fato, com rotas e testes | [FEATURES.md](./docs/FEATURES.md) |
| O plano vivo | [ROADMAP.md](./docs/ROADMAP.md) |
| Protocolo, tags e camadas | [ARCHITECTURE.md](./ARCHITECTURE.md) · [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) |
| Identidade e chaves | [IDENTITY.md](./docs/IDENTITY.md) |
| Ameaças e segurança | [THREAT-MODEL.md](./docs/THREAT-MODEL.md) · [SECURITY.md](./SECURITY.md) |
| Decisões de arquitetura | [ADRs](./docs/adr/README.md) · [DECISOES.md](./docs/DECISOES.md) |
| A Mesa (subVersus) | [spec](./docs/specs/subversus-vtt-v0.md) · [nota do MVP presencial](./docs/product/nota-lancamento-mvp-presencial.md) |
| A política 13+ com responsável | [politica-13-parental.md](./docs/product/politica-13-parental.md) |
| Qualidade, testes e CI | [HARDENING.md](./docs/HARDENING.md) · [TESTES.md](./docs/TESTES.md) |

## 🤝 Como contribuir

1. Leia [CONTRIBUTING.md](./CONTRIBUTING.md) e [GOVERNANCE.md](./GOVERNANCE.md).
2. Parta de `develop`: crie uma branch (`feat/...` ou `fix/...`) e abra o PR **para `develop`** (`develop` vai para `main` por PR no fechamento de cada lote). Não faça commit direto nelas.
3. Assine os commits com **DCO** (`git commit -s`, linha `Signed-off-by`), conforme [CONTRIBUTORS.md](./CONTRIBUTORS.md).
4. Rode **`npm run validate`** antes de pedir revisão.
5. Atualize a documentação junto com a mudança ([norma de documentação](./docs/process/documentacao.md)) e acrescente uma linha em **Não lançado** no [CHANGELOG.md](./CHANGELOG.md).
6. Falha de segurança: não abra issue pública; siga [SECURITY.md](./SECURITY.md).

## 📜 Licença

**GNU AGPL-3.0-or-later** ([`LICENSE`](./LICENSE); [ADR-015](./docs/adr/015-licenciamento-agplv3-e-governanca-de-bem-comum.md)).

- **Conteúdo de sistemas de RPG (CC-BY-4.0):** o pacote `5e` da ficha usa só nomes e matemática do SRD 5.2. Este trabalho inclui material do System Reference Document 5.2 ("SRD 5.2") da Wizards of the Coast LLC, disponível em https://www.dndbeyond.com/srd. O SRD 5.2 é licenciado sob a Creative Commons Attribution 4.0 International License (https://creativecommons.org/licenses/by/4.0/legalcode). Os pacotes `t20` e `gurps4e` (quando existirem) trarão apenas estrutura e matemática; textos e catálogos ficam com o jogador ([spec](./docs/specs/ficha-personagem-brainstorm-v0.md), §9).

## ⚠️ Status e limitações conhecidas

- **Laboratório:** sem público aberto; o piloto humano não começou ([ROADMAP.md](./docs/ROADMAP.md)).
- **Campanhas sem filtro por dono:** a lista lê todas as campanhas salvas no navegador, sem separar por conta.
- **Recarga totalmente offline:** os módulos da Mesa (`client/js/dungeon/`) não estão no cache do Service Worker; sem internet, recarregar a página pode impedir a Mesa de abrir. Mantenha a aba aberta durante a sessão.
- **Mesa entre aparelhos, Fair Play e 2.5D:** experimentais e desligados por padrão.
- **Menores de 18 anos:** o alvo 13+ com conta 18+ de responsável vinculada **ainda não está pronto**; a flag `MINORS_ENABLED` está desligada ([política](./docs/product/politica-13-parental.md)). Sem ela, o pacto só aceita maiores de 18.
- **Capturas de tela:** as imagens de Telas vêm do tema escuro e ainda mostram a Mesa sem o agrupamento atual do subVersus; precisam ser regeneradas.
- **Conta provisória:** sem backup ou saída, perder o aparelho é perder a conta.
- **Sinalização frágil:** poucos nós e sem TURN; a malha entre aparelhos distantes pode não conectar.
- **Governança concentrada** em uma pessoa (*bus factor* 1): proposta pública não garante merge.

## 📊 Releases e validação

| Campo | Valor |
|---|---|
| **Commit SHA** | `8270c291` |
| **Suíte de Testes** | **5903** (`5538` JS + `365` Python) |
| **Service Worker** | `vox-pwa-v7.176-boot-offline` |

*Tabela regenerada por `npm run release-line` (grava [docs/release-metadata.json](./docs/release-metadata.json)). Nenhum outro documento deve repetir esses números.*

*Os números da tabela são atualizados só no corte de release e podem ficar atrás de `develop`; a contagem atual está em [release-metadata.json](./docs/release-metadata.json). Binários (`.exe`, `.apk`) só saem em tag `v*` e não acompanham cada versão do PWA.*

O Service Worker pode manter a versão anterior em cache: depois de uma atualização, recarregue ou use `Ctrl+Shift+R`. Antes de tratar um build como validado, confira os checks do CI no commit exato.

