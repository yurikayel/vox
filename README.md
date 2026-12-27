# 📣 Vox — Local-First Community Platform & Tabletop RPG PWA

[![CI](https://github.com/yurikayel/vox/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/yurikayel/vox/actions/workflows/ci.yml)
[![CodeQL](https://github.com/yurikayel/vox/actions/workflows/codeql.yml/badge.svg?branch=main)](https://github.com/yurikayel/vox/actions/workflows/codeql.yml)
[![License: AGPL-3.0-or-later](https://img.shields.io/badge/License-AGPL--3.0--or--later-crimson.svg)](./LICENSE)
[![Live Demo](https://img.shields.io/badge/Live%20Demo-GitHub%20Pages-2ea44f.svg)](https://yurikayel.github.io/vox/)

**[Live Demo / Entrar na Vox](https://yurikayel.github.io/vox/)** · **[Docs (PT-BR)](./docs/README.md)** · **[Contributing](./CONTRIBUTING.md)** · **[Release Metadata](./docs/release-metadata.json)**

**Vox** is a local-first, offline-capable Progressive Web App for community spaces (**Praça**: feeds, forums, polls, signed proposals, and sender-authenticated v2 E2EE direct messages) and tabletop RPG sessions (**subVersus**: layered maps with fog of war, dice, initiative, and 5e/Tormenta20/GURPS sheets) — built with zero-build Vanilla ES Modules, WebRTC P2P networking, optional Python 3.11+ stdlib relays (`relay/`), a zero-dependency Rust workspace node (`rust/` — `vox-core`, `vox-node`), AST-enforced code hardening, and `8,000+` automated tests (exact count in [`docs/release-metadata.json`](./docs/release-metadata.json)). Offline DM delivery requires a self-hosted relay; the public network remains lab-stage (no human pilot yet, 18+ only, no public TURN server). Try the live demo at [https://yurikayel.github.io/vox/](https://yurikayel.github.io/vox/). *Full documentation below is in Portuguese (PT-BR).*

### Visual Tour

<table>
  <tr>
    <td><img src="./docs/img/readme/04-inicio-feed.png" alt="Vox social and civic feed (Praça)" width="420" /></td>
    <td><img src="./docs/img/readme/09-mensagens-diretas.png" alt="Vox end-to-end encrypted direct messages" width="420" /></td>
  </tr>
  <tr>
    <td align="center"><em>Praça — social &amp; civic feed</em></td>
    <td align="center"><em>E2EE direct messages</em></td>
  </tr>
  <tr>
    <td><img src="./docs/img/readme/12-mesa-iniciativa-e-condicoes.png" alt="subVersus initiative tracker, conditions, chronicle, and dice tray" width="420" /></td>
    <td><img src="./docs/img/readme/13-ficha-de-personagem.png" alt="subVersus 5e SRD 5.2 character sheet" width="420" /></td>
  </tr>
  <tr>
    <td align="center"><em>subVersus — initiative, conditions &amp; dice</em></td>
    <td align="center"><em>subVersus — character sheet (5e SRD 5.2)</em></td>
  </tr>
</table>

<p align="center">
  <img src="./docs/arquitetura/img/arquitetura-local-first.svg" alt="Vox local-first architecture diagram" width="760" />
</p>

## Boas-vindas

**A Vox** é um lugar para pessoas reais conversarem e se organizarem sem depender de uma empresa no meio. É um aplicativo web que você instala como qualquer app (um PWA), e tudo nasce no seu aparelho: sua conta, suas chaves e seus dados. Não há servidor central de login, ninguém compra alcance e não há etapa de build para rodar o código.

Na **Praça**, comunidades conversam por feeds, fóruns, enquetes e mensagens diretas cifradas de ponta a ponta. Com a mesma conta e a mesma arquitetura offline, a Vox também traz módulos integrados, entre eles **o subVersus**, a funcionalidade dedicada a roleplay e mesas virtuais.

> [!IMPORTANT]
> **Estado honesto (dez/2026, MVP/Alpha `v7.182`).** A rede pública da Vox segue em laboratório: o piloto com pessoas ainda não começou. A validação inicial presencial roda sobre **o subVersus**, e as proteções para menores de 18 anos ficam sob flag desligada (`MINORS_ENABLED`): hoje o app aceita só 18+. Quase tudo abaixo foi provado por teste automatizado, e pouca coisa por gente usando em aparelhos diferentes. Detalhes em [Estado e limitações](./docs/produto/estado-e-limitacoes.md).

## O que já existe, sem enfeite

Cada linha diz o que você encontra hoje ao abrir o app. A legenda é curta:

| | Estado | Quer dizer |
|---|---|---|
| ✅ | funciona | está no app publicado e tem teste automatizado |
| 🟡 | parcial | funciona, com um limite conhecido que a linha conta |
| 🧪 | laboratório | existe atrás de uma chave local e vem desligado |
| 🔒 | desligado | o código está lá e fica desligado de propósito |
| 💤 | planejado | decidido ou escrito, e nenhuma tela usa ainda |

### A Praça: conversa e comunidade

| Funcionalidade | Estado | Hoje, de verdade |
|---|---|---|
| Feed Social e Cívico, com foto, áudio e vídeo leves | ✅ funciona | Posts assinados circulam de aparelho em aparelho; sem ninguém conectado, você vê o que já está guardado no seu. |
| Republicar com citação, hashtags e enquetes de 2 a 6 opções | ✅ funciona | Tudo assinado pela sua chave e conferido por quem recebe. |
| Comunidades com fórum e tópicos | ✅ funciona | Sem rede, a tela avisa "sem conexão" em vez de mostrar conteúdo de exemplo. |
| Moderação: fixar, trancar, ocultar e canal só da moderação | ✅ funciona | A regra vale na leitura de cada aparelho; não existe painel central. |
| Denúncia e pedido de mediação | ✅ funciona | Vão por mensagem cifrada à moderação da comunidade, com os canais oficiais indicados nos casos graves. |
| Propostas com voto assinado | ✅ funciona | O texto proposto e cada voto levam assinatura. |
| Modo Assembleia (pauta, presença, voto com prazo, ata) | 🟡 parcial | Está no app; o fluxo completo ainda não foi validado com uma assembleia de verdade. |
| Avisos assinados da coordenação e termo de convivência | 🧪 laboratório | Atrás de `vox.lab.aviso`. |
| Moderador natural (a partir dos convites) | 🧪 laboratório | Atrás de `vox.lab.moderador`. |
| Feira (classificados assinados) | ✅ funciona | Anúncio dentro da comunidade; a Vox não intermedeia a venda. |
| Pix em posts e perfis | ✅ funciona | Gera o código de pagamento no aparelho; a Vox não guarda nem move dinheiro. |
| Compartilhar em outras redes | 🟡 parcial | O envio manual funciona; a replicação automática depende de um servidor configurado para isso. |

### Pessoas, conversas privadas e conta

| Funcionalidade | Estado | Hoje, de verdade |
|---|---|---|
| Conta local, sem servidor de login | ✅ funciona | As chaves nascem e ficam cifradas no aparelho. Em aba privada a conta vive só enquanto a aba estiver aberta, com aviso na tela. |
| Perfis, `@` e diretório de pessoas | ✅ funciona | Quem ainda não escolheu nome só é achado pela chave. |
| Convite com vínculo assinado | ✅ funciona | Quem entra assina o aceite, e quem convidou confirma. |
| Mensagens diretas cifradas de ponta a ponta | 🟡 parcial | O formato atual prova quem enviou. Com as duas pessoas fora do ar, a entrega depende de um relay, e ainda não há um relay público completo. Mensagens do formato antigo são lidas até 05/01/2027. |
| Frase de recuperação, arquivo `.voxid` e backup por link ou QR | ✅ funciona | Sem nenhuma dessas saídas, perder o aparelho é perder a conta; o app insiste nisso com uma faixa. |
| Cofre guardado com pessoas de confiança | 🟡 parcial | As cópias cifradas funcionam; pedir a conta de volta passa por um relay. |
| Guardiões (segredo dividido entre pessoas) | 🟡 parcial | Dividir, devolver e trocar existem; o caminho inteiro ainda não está fechado. |
| Baixar seus posts e gerar um backup navegável offline | ✅ funciona | Um arquivo seu, conferível pela assinatura, sem servidor. |
| Entrada só para 18+ | ✅ funciona | Autodeclarada e guardada só no aparelho. |
| Faixa de 13 a 17 anos com responsável vinculado | 🔒 desligado | O código vai junto com `MINORS_ENABLED = false`. Ligar pede outro build e um piloto que ainda não aconteceu. |

### O subVersus: a mesa de RPG

| Funcionalidade | Estado | Hoje, de verdade |
|---|---|---|
| Campanhas, mapa em camadas com névoa, dados e crônica | ✅ funciona | Sem servidor, em um aparelho compartilhado ou em duas abas do mesmo navegador. |
| Fichas de 5e, Tormenta20 e GURPS, e ficha portátil `.voxchar` | ✅ funciona | Só estrutura e matemática dos sistemas; os textos dos livros ficam com quem joga. |
| Iniciativa do Mestre na tela do jogador | 🟡 parcial | Tem teste de regressão, mas uma falha vista em sessão manual não foi reproduzida nem dada como resolvida ([#955](https://github.com/yurikayel/vox/issues/955)). |
| Kit de segurança: carta X, linhas e véus, pausar, silenciar, expulsar e denunciar | ✅ funciona | A denúncia feita na mesa fica só no aparelho. |
| Admissão manual pelo Mestre | ✅ funciona | Depois da primeira expulsão, quem chega espera na porta até o Mestre deixar entrar. O link de convite não muda quando alguém é expulso. |
| Mesa sem internet | ✅ funciona | Reabre depois de recarregar a página. A visão 2.5D, o assistente de ficha e a importação de `.voxchar` pedem rede na primeira vez. |
| Entrada do subVersus na Vox | ✅ funciona | "subVersus: jogar RPG" fica na barra de baixo do celular e no menu lateral do computador, sem chave nenhuma. A idade segue a regra da conta. |
| Mesa entre aparelhos diferentes | 🟡 parcial | O Mestre marca "Jogadores em outros celulares" no convite, sem chave nenhuma. Funciona melhor no mesmo Wi-Fi: sem servidor de retransmissão, certas redes móveis podem não ligar. A chave `vox.lab.mesa-rede` fica só para teste. |
| Rolagem verificável e visão 2.5D | 🧪 laboratório | Atrás de `vox.lab.fairplay` e `vox.lab.diorama`. |

### Rede e instalação

| Funcionalidade | Estado | Hoje, de verdade |
|---|---|---|
| App instalável que abre sem internet | ✅ funciona | Depois da primeira visita, o app abre do que ficou guardado no aparelho. |
| Malha direta entre aparelhos | 🟡 parcial | Depende de poucos nós para os aparelhos se acharem e não tem servidor de retransmissão: quem está atrás de certas redes móveis pode não conectar. |
| "Esconder meu IP" | 🟡 parcial | O botão existe e não tem efeito prático enquanto não houver servidor de retransmissão. |
| Relay opcional (caixa de mensagens, espelho de comunidade, cofre) | 🟡 parcial | O código e os testes estão em `relay/`; cada grupo sobe o seu, e não existe um público e completo. |
| Gravação permanente em rede pública de arquivamento | 🔒 desligado | Pausada por configuração: hoje tudo circula só entre aparelhos. |
| Módulos escritos e ainda sem tela | 💤 planejado | Ficam em `client/js/labs/parado/`, com testes, fora do que o app instala. |

O catálogo completo, com rota e módulo de cada item, está em [FEATURES](./docs/FEATURES.md).

## O que ainda não foi testado em aparelho real

Os testes automatizados rodam em navegador de bancada. Isto aqui ninguém mediu em campo ainda:

- a mesa entre aparelhos em redes móveis, e a rolagem verificável com três ou mais pessoas;
- a troca de posts entre dois aparelhos de verdade e a conexão entre dois navegadores em redes diferentes;
- a visão 2.5D em celular de entrada;
- leitor de tela e foco por teclado nas fichas, com uma pessoa conferindo;
- o piloto com gente: ele ainda não começou.

## Para quem quer colaborar

A Vox é uma rede social comunitária que roda no aparelho de cada pessoa. O cliente é um PWA em módulos ES puros, sem framework e sem build. Os servidores são opcionais e pequenos: ajudam aparelhos a se acharem e guardam mensagens cifradas que não conseguem ler.

Vale a pena por três motivos. É **local-first**: dá para desenvolver e testar quase tudo sem subir servidor. Não há **servidor central obrigatório**: o desenho tira do caminho quem poderia vender alcance ou trancar os dados. E é **AGPL**: o que você escreve continua um bem comum, inclusive em quem hospedar uma variante.

No dia a dia isso vira pouca cerimônia: zero build no cliente, relay só com a biblioteca padrão do Python e mais de 8.000 testes automatizados que rodam na sua máquina (o número exato fica em [release-metadata.json](./docs/release-metadata.json)).

### Rodar em cinco comandos

Requer Node.js ≥ 22 e Python 3.11+.

```bash
git clone https://github.com/yurikayel/vox.git
cd vox
npm ci
npm test
cd client && python -m http.server 8080   # abra http://127.0.0.1:8080/
```

`npm start` sobe a sinalização local e `python relay/server.py` o relay completo; nenhum dos dois é necessário para abrir o app. Antes de pedir merge, rode `npm run validate` (lint, auditorias e a suíte inteira). O resto está em [ambiente e qualidade](./docs/contribuicao/ambiente-e-qualidade.md).

Dois atalhos para se achar no código: `npm run map` gera o mapa do projeto, e `npm run storybook` abre a galeria de componentes (antes, uma vez, `npm --prefix design-system ci`).

### Estrutura do repositório

| Pasta | O que mora ali |
|---|---|
| [`client/`](./client) | O app: `js/` em camadas, `sw.js` (Service Worker) e `js/dungeon/` (o subVersus). |
| [`relay/`](./relay) | Servidores opcionais em Python, só com a biblioteca padrão, e os testes deles. |
| [`tests/`](./tests) e [`e2e/`](./e2e) | Testes do cliente com `node:test` e testes de ponta a ponta em navegador. |
| [`docs/`](./docs/README.md) | Produto, uso, segurança, arquitetura, decisões (`adr/`) e especificações (`specs/`). |
| [`scripts/`](./scripts) | Auditorias do `validate`, mapa do projeto e linha de release. |
| [`design-system/`](./design-system) | Galeria dos componentes de interface. |
| `rust/`, `android/`, `vox-populi/` | Nó dedicado e empacotamentos, em estágios diferentes de maturidade. |

### Onde há trabalho de verdade

Nada disto é tarefa inventada para iniciante; são dívidas medidas e riscos aceitos por escrito.

- **Código acima do limite.** Função, aninhamento e complexidade já quebram o CI com dívida zero. Restam, na medição de 12/11/2026, 25 arquivos acima de 350 linhas e 23 casos de teste acima de 45; a complexidade cognitiva nem é medida ainda. Tabela em [HARDENING](./docs/HARDENING.md).
- **Abrir a faixa 13+.** Antes do piloto, mapas e avatares da mesa precisam de dono ou de cifra por conta: hoje ficam num armazém único por aparelho ([riscos aceitos](./docs/THREAT-MODEL.md#4-riscos-aceitos-por-enquanto)).
- **Convite da mesa.** O link é um token de portador e não troca quando alguém é expulso; a admissão manual segura o problema, e a troca de chave ficou para depois do piloto.
- **Rede.** Falta servidor de retransmissão, falta um segundo nó de sinalização e falta medir tudo isso em campo.
- **Caixa de mensagens do relay.** O depósito não é autenticado e há um teto por endereço: quem conhece um endereço pode lotar a caixa dele por algumas horas.
- **Módulos parados.** Vários estão prontos e testados, esperando só uma tela que os use ([FEATURES §7](./docs/FEATURES.md#7-lacunas-que-bloqueiam-funcionar-sem-o-mantenedor)).
- **Governança.** Hoje uma pessoa decide os merges. Proposta pública não garante merge, e mudar isso faz parte do trabalho ([GOVERNANCE](./GOVERNANCE.md)).

O plano vivo, item a item, está no [ROADMAP](./docs/ROADMAP.md).

### Como contribuir

1. Leia o [CONTRIBUTING](./CONTRIBUTING.md): cabe em cinco minutos.
2. Crie um branch `feat/`, `fix/` ou `docs/` e faça commits pequenos, em português, no estilo `tipo(escopo): resumo`.
3. Abra o PR para **`develop`**. O mantenedor leva `develop` para `main` quando o lote fecha, e `main` é o que vai ao ar.
4. Duas regras pesam mais que as outras: não descreva como pronto o que é proposta, e não traga dependência de runtime nova para o cliente sem uma decisão registrada em `docs/adr/`.

Achou uma falha de segurança? Não abra issue pública: siga o [SECURITY](./SECURITY.md).

## Por onde começar a ler

- **[Produto](./docs/produto/README.md):** o que é a Vox, para quem serve, e um retrato franco do que está pronto e do que falta.
- **[Uso](./docs/uso/README.md):** criar a conta, guardar a saída (senha, frase de recuperação, arquivo `.voxid`) e conversar na Praça.
- **[Segurança e legal](./docs/seguranca/README.md):** como a conta e as conversas são protegidas e o que a lei brasileira (Marco Civil e LGPD) exige.
- **[O subVersus](./docs/subversus/README.md):** Escudo do Mestre, primeira mesa e combate, fichas de Tormenta20, GURPS e 5e, e a mesa entre celulares, que funciona melhor no mesmo Wi-Fi.
- **[Arquitetura](./docs/arquitetura/README.md):** o cliente no aparelho, as camadas do código e as peças opcionais de rede.
- **[Contribuição](./docs/contribuicao/README.md):** rodar, testar e validar, o que cada auditoria confere, o fluxo de PR, a governança e os releases.

O mapa completo está em [docs/README.md](./docs/README.md). Arquivos da comunidade: [SECURITY](./SECURITY.md) · [CONTRIBUTING](./CONTRIBUTING.md) · [GOVERNANCE](./GOVERNANCE.md) · [CHANGELOG](./CHANGELOG.md) · [LICENSE](./LICENSE).

## 📜 Licença

**GNU AGPL-3.0-or-later** ([`LICENSE`](./LICENSE); [ADR-015](./docs/adr/015-licenciamento-agplv3-e-governanca-de-bem-comum.md)).

Copyright (C) 2026 Yuri Kayel e Colaboradores da Vox — veja [`AUTHORS.md`](./AUTHORS.md).

- **Conteúdo de sistemas de RPG (CC-BY-4.0):** o pacote `5e` da ficha usa só nomes e matemática do SRD 5.2. Este trabalho inclui material do System Reference Document 5.2 ("SRD 5.2") da Wizards of the Coast LLC, disponível em https://www.dndbeyond.com/srd. O SRD 5.2 é licenciado sob a Creative Commons Attribution 4.0 International License (https://creativecommons.org/licenses/by/4.0/legalcode). Os pacotes `t20` e `gurps4e` (quando existirem) trarão apenas estrutura e matemática; textos e catálogos ficam com o jogador ([spec](./docs/specs/ficha-personagem-brainstorm-v0.md), §9).

## Releases e validação

SHA, contagem de testes e versão do Service Worker não ficam neste arquivo. A fonte única é [docs/release-metadata.json](./docs/release-metadata.json), gerada por `npm run release-line`; o histórico está no [CHANGELOG](./CHANGELOG.md).
