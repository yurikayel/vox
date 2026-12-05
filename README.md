# 📣 Vox — plataforma comunitária local-first

[![Client](https://img.shields.io/badge/PWA-Vanilla%20ES%20Modules-orange.svg)](./client)
[![Identity](https://img.shields.io/badge/Identity-WebCrypto%20P--256-blueviolet.svg)](./docs/IDENTITY.md)
[![License: AGPL v3](https://img.shields.io/badge/License-GNU%20AGPLv3-crimson.svg)](./LICENSE)

**A Vox** é uma plataforma comunitária *local-first*, instalável como PWA e **sem build**: a conta, as chaves e os dados nascem no seu aparelho, sem servidor central de login e sem leilão de alcance. Ela é feita para **pessoas reais com causas reais**: feeds Social e Cívico, comunidades, fórum, enquetes, mensagens diretas cifradas de ponta a ponta e uma rede opcional, sem servidor central. Dentro da Vox, com a mesma conta, mora o **subVersus**, a mesa virtual de roleplay.

![Ecossistema da Vox: a identidade soberana no aparelho sustenta a Praça, as mensagens diretas cifradas, o subVersus e a rede opcional sem servidor central](./docs/img/readme/svg/ecossistema-vox.svg)

## 🚨 Estado honesto (dez/2026)

> [!IMPORTANT]
> - **Laboratório.** A rede ainda não está aberta ao público: o piloto com pessoas reais não começou e faltam parecer jurídico, resposta a conteúdo grave e *bus factor* ≥ 2 ([ROADMAP.md](./docs/ROADMAP.md)).
> - **O recorte presencial de hoje roda sobre o subVersus.** Ele funciona sem servidor, em um aparelho compartilhado ou em duas abas do mesmo navegador. Mesa entre aparelhos, rolagem verificável (Fair Play) e a visão 2.5D são **experimentais e vêm desligadas**.
> - **Faixa de idade.** Hoje o app aceita só 18+. O alvo 13+ com conta 18+ de responsável vinculada ainda não está pronto: a flag `MINORS_ENABLED` está desligada ([política](./docs/product/politica-13-parental.md)).
> - **Sinalização frágil:** poucos nós e sem TURN.

![Maturidade: o que está pronto sem flag, o que é experimental e vem desligado (vox.lab.mesa-rede, vox.lab.fairplay, vox.lab.diorama) e o que ainda é laboratório](./docs/img/readme/svg/maturidade-e-flags.svg)

## 📑 Índice

[O que é a Vox](#-o-que-é-a-vox) · [Segurança, identidade e privacidade](#-segurança-identidade-e-privacidade) · [A Praça e a rede](#-a-praça-e-a-rede) · [O subVersus](#-o-subversus) · [Telas](#️-telas) · [Arquitetura e estrutura](#️-arquitetura-e-estrutura-do-repositório) · [Como rodar](#-como-rodar) · [Como usar](#-como-usar-passo-a-passo) · [Status e limitações](#️-status-e-limitações-conhecidas) · [Contribuir e licença](#-como-contribuir) · [Releases](#-releases-e-validação)

## 🧭 O que é a Vox

**Para quem:** pessoas e comunidades que querem conversar, decidir e se organizar sem depender de uma plataforma central; e, dentro da mesma conta, mestres e jogadores de RPG de mesa que querem uma mesa virtual que rode no próprio aparelho.

**Princípios**

1. **Local-first.** Conta, chaves, campanhas e fichas ficam no aparelho (IndexedDB e armazenamento do navegador).
2. **Sem servidor central de login.** A identidade é uma chave criada no aparelho.
3. **Rede de seguidores.** O conteúdo público é assinado e circula entre aparelhos; você replica o que segue.
4. **Honestidade.** Laboratório é dito como laboratório e limite como limite; o catálogo do que existe de fato é [FEATURES.md](./docs/FEATURES.md).
5. **Código aberto** sob AGPL-3.0-or-later.

**Duas lógicas, uma conta.** A **Praça** (a própria Vox) é para pessoas reais e causas reais. O **subVersus** é para roleplay: personagens e vidas interpretadas. As duas usam a mesma conta, o mesmo cofre e a mesma arquitetura, mas não se misturam.

## 🔐 Segurança, identidade e privacidade

![Identidade e backup: a chave nasce no navegador, protegida por um cofre aberto pela senha; saídas são senha soberana, frase de recuperação, arquivo .voxid e guardiões (parcial); não existe "esqueci minha senha"](./docs/img/readme/svg/identidade-e-backup.svg)

- **Quem manda na conta é uma chave guardada no aparelho** (ECDSA P-256, WebCrypto), dentro de um cofre aberto pela senha. Não existe "esqueci minha senha" num servidor: sem backup, perder o aparelho é perder a conta.
- **Saídas:** senha soberana, frase de recuperação de 12 palavras e arquivo `.voxid`; os **guardiões** (divisão de segredo de Shamir) estão **parciais**. O app avisa e leva você a `#/backup`.
- **Posts e votos são assinados.** Isso prova quem escreveu, não que a pessoa é "uma só".
- **Mensagens diretas (DMs) são cifradas de ponta a ponta;** quem retransmite não lê o conteúdo.
- **O que circula na rede pode ser replicado** por quem a segue. Publicar é sempre ato seu; o app não publica sozinho.
- **Sem alcance comprado nem ranking opaco.**
- **Idade:** autodeclaração e vínculo de chave **não provam** idade nem parentesco, e o app não coleta data de nascimento, documento nem selfie.

Detalhes: [SECURITY.md](./SECURITY.md) (como reportar uma falha), [modelo de ameaças](./docs/THREAT-MODEL.md), [IDENTITY.md](./docs/IDENTITY.md) e [COMPLIANCE-BR.md](./docs/legal/COMPLIANCE-BR.md) (Marco Civil e LGPD).

## 🏛️ A Praça e a rede

A Praça reúne feeds Social e Cívico, comunidades, fórum, enquetes, hashtags, moderação local e DMs. O catálogo completo, com rotas e módulos, está em [FEATURES.md](./docs/FEATURES.md).

A rede não tem servidor central. Todo mundo usa o mesmo cliente; quem quiser sustentar a rede escolhe **um** nó local por aparelho, com painel só em loopback (`127.0.0.1`) — [ADR-011](./docs/adr/011-taxonomia-tripartite-produtos-vox.md):

| Papel | Produto | O que faz |
|---|---|---|
| Só usar | **Vox** (cliente) | PWA, `Vox.exe` ou `vox.apk`, sem configurar servidor. |
| Apoiar | nó **Vox Populi** | Serviço leve: cache SHA-256, relay cego local e painel simples. |
| Manter memória | nó **Vox Memoria** | Memória perene (`relay/central_memory.py`) com cotas; o [Kit steward](./docs/operations/steward-relay-kit.md) o implanta em VPS. |

- **Relay opcional** (`relay/server.py`, porta 3920): cache, inbox de DM e espelho. Endpoints em [relay/README.md](./relay/README.md).
- **Sinalização** (`relay/signaling.py`, porta 3921) ajuda a achar pares; roda em paralelo ao caminho Nostr.
- Hoje a gravação no Arweave está desligada: a preservação passa pela rede de seguidores.

## 🎲 O subVersus

O **subVersus** é uma das funcionalidades oficiais da Vox, dedicada a roleplay e mesa virtual (`#/dungeon`). Usa a mesma conta, o mesmo cofre e a mesma arquitetura, e fica separado da Praça: lá se interpretam personagens e vidas; na Praça falam pessoas reais. Sistemas suportados: **Tormenta20**, **GURPS** e **5e**.

![subVersus, Escudo do Mestre: o Mestre vê a camada do Mestre, notas, NPCs ocultos e PV exato; o jogador vê só o que foi revelado](./docs/img/readme/svg/subversus-escudo-mestre.svg)

Legenda: ✅ no app sem flag · 🧪 experimental, desligado por padrão.

| Recurso | Estado | O que faz |
|---|---|---|
| Primeira mesa | ✅ | Campanhas salvas no navegador e checklist guiado; apagar uma campanha pede confirmação em duas etapas. |
| Mapa | ✅ | Imagem de fundo, tokens, vários andares, portas e áreas de efeito. |
| Névoa de guerra | ✅ | **Cobrir Névoa** esconde o mapa dos jogadores; o Mestre revela. |
| Iniciativa e condições | ✅ | **Rolar Iniciativa**, **Próximo Turno →** e condições por token. |
| Fichas | ✅ | Tormenta20, 5e e GURPS; criação **Rápida**, **Guiada** ou **importada** de `.voxchar`. |
| Notas e dados | ✅ | Notas do Mestre, privadas e compartilhadas; fórmulas como `1d20` e `2d20kh1`; `/gmroll`; **Pedir teste**. |
| Escudo do Mestre | ✅ | **Papel atual** alterna *Mestre* e *Prévia Jogador*; NPCs ocultos e PV exato não chegam ao jogador. |
| Calendário e lore | ✅ | Rodadas, descansos, importação de `.md` e `.canvas`, cofre de lore. |
| Backup | ✅ | `.voxrpg.zip`, `.voxrpg.enc` (cifrado) e crônica em `.md`. |
| Mesa pela rede | 🧪 | `vox.lab.mesa-rede` ([spec](./docs/specs/mesa-rede-v0.md)). |
| Dados verificáveis (Fair Play) | 🧪 | `vox.lab.fairplay`. |
| Visão 2.5D | 🧪 | `vox.lab.diorama`. |

Spec: [subversus-vtt-v0.md](./docs/specs/subversus-vtt-v0.md) · nota do MVP: [nota-lancamento-mvp-presencial.md](./docs/product/nota-lancamento-mvp-presencial.md).

## 🖼️ Telas

Capturas reais do app (tema escuro) rodando localmente, com dados fictícios.

### A Vox

| | |
|---|---|
| ![Visitante vendo o feed, com a faixa convidando a entrar](./docs/img/readme/01-boas-vindas.png) **Boas-vindas** (visitante) | ![Tela "Sua voz. Sua chave." para entrar escolhendo um nome](./docs/img/readme/02-criar-conta-nome.png) **Criar conta** (só um nome; a chave nasce no aparelho) |
| ![Último passo: pacto de convivência com a confirmação da faixa de idade exigida](./docs/img/readme/03-pacto-de-convivencia.png) **Pacto de convivência** | ![Início com o feed Social e a barra lateral](./docs/img/readme/04-inicio-feed.png) **Início / feed** |
| ![Tela de mensagens diretas cifradas](./docs/img/readme/09-mensagens-diretas.png) **Mensagens diretas** | ![Tela de rede e ajustes com o estado do nó](./docs/img/readme/10-rede-e-ajustes.png) **Rede e ajustes** |
| ![Tela de backup e criação da senha soberana](./docs/img/readme/11-backup-e-recuperacao.png) **Backup e recuperação** |  |

### O subVersus

| | |
|---|---|
| ![Acampamento da Mesa com a lista de campanhas do aparelho](./docs/img/readme/05-mesa-acampamento.png) **Mesa: acampamento** | ![Escudo do Mestre com o checklist Primeira mesa](./docs/img/readme/06-mesa-primeira-mesa-mestre.png) **Mesa: Primeira mesa (Mestre)** |
| ![Convite para os jogadores entrarem na mesa](./docs/img/readme/07-mesa-convite-jogadores.png) **Mesa: convite** | ![Mapa tático com a barra de ferramentas em cartão acima do mapa, tokens e névoa de guerra ligada](./docs/img/readme/08-mesa-mapa-e-nevoa.png) **Mesa: ferramentas, mapa e névoa** |
| ![Rastreador de iniciativa recolhível, com a vitalidade de cada combatente na linha, e condições aplicadas a um token](./docs/img/readme/12-mesa-iniciativa-e-condicoes.png) **Mesa: iniciativa com PV e condições** | ![Ficha de personagem com atributos e perícias](./docs/img/readme/13-ficha-de-personagem.png) **Ficha de personagem** |
| ![Mesa em tela de celular de 390 pixels com as ferramentas do mapa abertas numa folha na parte de baixo](./docs/img/readme/14-mesa-celular-390.png) **Mesa no celular (390 px)** |  |

## ⚙️ Arquitetura e estrutura do repositório

![Arquitetura local-first: no aparelho, as camadas app, render e base, labs, dungeon, IndexedDB e Service Worker; opcionais, malha WebRTC, sinalização na porta 3921, relay na porta 3920 e nós locais em 127.0.0.1](./docs/img/readme/svg/arquitetura-local-first.svg)

Camadas e portas de identidade e cofre: [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) e [ADR-035](./docs/adr/035-camadas-e-contextos.md). Protocolo e tags: [ARCHITECTURE.md](./ARCHITECTURE.md).

```text
vox/
├── client/       PWA (JS puro sem build): js/app, js/render, js/identity, js/dungeon (subVersus), sw.js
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

| Quero saber… | Leia |
|---|---|
| O que existe de fato | [FEATURES.md](./docs/FEATURES.md) · [ROADMAP.md](./docs/ROADMAP.md) |
| Decisões | [ADRs](./docs/adr/README.md) · [DECISOES.md](./docs/DECISOES.md) |
| Qualidade e CI | [HARDENING.md](./docs/HARDENING.md) · [TESTES.md](./docs/TESTES.md) |
| Termos | [GLOSSARIO.md](./docs/GLOSSARIO.md) · [docs/README.md](./docs/README.md) · [CHANGELOG.md](./CHANGELOG.md) |

## 🚀 Como rodar

**Pré-requisitos:** Node.js ≥ 22 e Python 3.11+. O cliente não tem etapa de build. Para os testes de navegador (E2E) você também precisa do Playwright para Python e do Chromium (`pip install playwright` e `playwright install chromium`).

```bash
git clone https://github.com/yurikayel/vox.git
cd vox
npm ci                          # dependências de desenvolvimento (lint, testes de mutação)
```

**1. Abrir a Vox (modo desenvolvimento).** Os módulos ES exigem HTTP, não `file://`:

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

Primeiro a conta, o backup e a Praça; a mesa vem depois.

### 1. Primeiro acesso e conta

1. Abra o app e toque em **Entrar no Vox** (texto atual do botão).
2. Escolha um **nome de exibição**. Nenhum e-mail ou senha de serviço de terceiros é exigido: a chave da conta é criada no seu aparelho.
3. Leia e aceite o pacto de convivência; ele pede a confirmação da faixa de idade exigida na fase atual (hoje, 18+).
4. Uma faixa avisa que *a conta só existe neste navegador*: vá em `#/backup` e crie sua saída (senha soberana, frase de recuperação ou arquivo `.voxid`) antes de confiar nela para algo importante.

### 2. Usar a Praça

Leia o feed Social ou Cívico, entre em comunidades, participe de enquetes e troque DMs cifradas. Publicar é sempre ato seu.

### 3. Criar uma mesa no subVersus

1. Abra **Mesa** (`#/dungeon`) no menu; é o **acampamento**.
2. Dê um nome à campanha e toque em **Criar Campanha**.
3. Siga o checklist **Primeira mesa** no escudo do Mestre: mapa, névoa, convite.
4. Em **Papel atual**, escolha *Mestre* ou *Prévia Jogador*.

### 4. Convidar jogadores

No escudo do Mestre, toque em **Gerar Convite da Mesa (P2P)** (`#/dungeon/entrar/...`). No MVP presencial, o jogador entra **no mesmo navegador** (outra aba) ou você passa o aparelho com *Prévia Jogador*. Convite entre aparelhos depende do recurso experimental de mesa pela rede.

### 5. Rodar um combate

1. Carregue o mapa e **Cobrir Névoa** onde os jogadores ainda não foram.
2. Adicione tokens: jogadores na camada de jogadores, monstros na camada do Mestre (ocultos até **Revelar**).
3. **Rolar Iniciativa**, depois **Próximo Turno →**; marque condições no token.
4. Role dados pela bandeja (`1d20`, `2d20kh1`); **Só para o Mestre** ou `/gmroll` para segredos, **Pedir teste** com CD oculta.
5. Ao encerrar, **Exportar .voxrpg.zip** guarda uma cópia fora do navegador.

### 6. Ficha

Em `#/dungeon/ficha/<id>`: crie pelo assistente (**Rápido**, **Guiado** ou **Importar** `.voxchar`), edite e exporte.

## ⚠️ Status e limitações conhecidas

- **Laboratório:** sem público aberto; o piloto humano não começou ([ROADMAP.md](./docs/ROADMAP.md)).
- **Faixa de idade:** hoje só 18+. O acesso 13+ com responsável vinculado não está pronto e a flag `MINORS_ENABLED` está desligada.
- **Campanhas sem filtro por dono:** a lista lê todas as campanhas salvas no navegador, sem separar por conta.
- **Recarga totalmente offline:** os módulos do subVersus (`client/js/dungeon/`) não estão no cache do Service Worker; sem internet, recarregar a página pode impedir a mesa de abrir. Mantenha a aba aberta durante a sessão.
- **Mesa entre aparelhos, Fair Play e 2.5D:** experimentais e desligados por padrão.
- **Conta provisória:** sem backup ou saída, perder o aparelho é perder a conta.
- **Sinalização frágil:** poucos nós e sem TURN; a malha entre aparelhos distantes pode não conectar.
- **Governança concentrada** em uma pessoa (*bus factor* 1): proposta pública não garante merge.
- **Capturas de tela:** as imagens são do tema escuro e ainda mostram a mesa sem o agrupamento atual do subVersus; precisam ser regeneradas.

## 🤝 Como contribuir

1. Leia [CONTRIBUTING.md](./CONTRIBUTING.md) e [GOVERNANCE.md](./GOVERNANCE.md).
2. Parta de `develop`: crie uma branch (`feat/...` ou `fix/...`) e abra o PR **para `develop`** (`develop` vai para `main` por PR no fechamento de cada lote).
3. Assine os commits com **DCO** (`git commit -s`), conforme [CONTRIBUTORS.md](./CONTRIBUTORS.md).
4. Rode **`npm run validate`** antes de pedir revisão.
5. Atualize a documentação junto com a mudança ([norma](./docs/process/documentacao.md)) e crie um fragmento em `changelog.d/`.
6. Falha de segurança: não abra issue pública; siga [SECURITY.md](./SECURITY.md).

## 📜 Licença

**GNU AGPL-3.0-or-later** ([`LICENSE`](./LICENSE); [ADR-015](./docs/adr/015-licenciamento-agplv3-e-governanca-de-bem-comum.md)).

- **Conteúdo de sistemas de RPG (CC-BY-4.0):** o pacote `5e` da ficha usa só nomes e matemática do SRD 5.2. Este trabalho inclui material do System Reference Document 5.2 ("SRD 5.2") da Wizards of the Coast LLC, disponível em https://www.dndbeyond.com/srd. O SRD 5.2 é licenciado sob a Creative Commons Attribution 4.0 International License (https://creativecommons.org/licenses/by/4.0/legalcode). Os pacotes `t20` e `gurps4e` (quando existirem) trarão apenas estrutura e matemática; textos e catálogos ficam com o jogador ([spec](./docs/specs/ficha-personagem-brainstorm-v0.md), §9).


## 📊 Releases e validação

| Campo | Valor |
|---|---|
| **Commit SHA** | `97e21c83` |
| **Suíte de Testes** | **5779** (`5414` JS + `365` Python) |
| **Service Worker** | `vox-pwa-v7.176-boot-offline` |

*Tabela regenerada por `npm run release-line` (grava [docs/release-metadata.json](./docs/release-metadata.json)). Nenhum outro documento deve repetir esses números.*

*Os números da tabela são atualizados só no corte de release e podem ficar atrás de `develop`; a contagem atual está em [release-metadata.json](./docs/release-metadata.json). Binários (`.exe`, `.apk`) só saem em tag `v*` e não acompanham cada versão do PWA.*

O Service Worker pode manter a versão anterior em cache: depois de uma atualização, recarregue ou use `Ctrl+Shift+R`. Antes de tratar um build como validado, confira os checks do CI no commit exato.

