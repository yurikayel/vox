# LAN-22 — auditoria automatizada de acessibilidade nas 10 rotas (WCAG 2.2 AA básica)

> **Status:** auditoria (retrato de 2026-11-29; não é norma) · **Owner:** mantenedor / revisor · **Revisado:** 2026-11-29
> **Complementa:** [ROADMAP.md](../ROADMAP.md) (`LAN-22`) e [TESTES.md](../TESTES.md) · **Não substitui** a conferência com leitor de tela (seção 5)

Medida em 29/11/2026 sobre `develop`, num Chromium real (Playwright para Python 1.62, Chromium 151), com uma conta local criada no onboarding, um post publicado e toda a rede de fora bloqueada. Sem dependência nova. A parte com leitor de tela (TalkBack, VoiceOver) é do mantenedor e **não foi feita** (seção 5).

Reexecução: `python e2e/auditoria_a11y_rotas.py --out saida.json` (não roda no CI; ver [TESTES.md](../TESTES.md)).

## 1. As 10 rotas

Os docs falam de "as 10 rotas principais" ([backlog](../strategy/backlog-lancamento-publico-2026-11.md), [critérios do beta](../strategy/criterios-go-beta-lan28.md)), mas nenhum os lista. Usei as telas da barra de abas e da gaveta, mais a leitura de um post e a escrita de outro: Ágora `#/`, Pessoas `#/people`, Comunidade `#/c/vox`, Tópico `#/t/<post>` (o primeiro do feed, o manifesto de boas-vindas), Novo tópico `#/compose/topic`, Mensagens diretas `#/dm`, Perfil `#/perfil`, Configurar participação na rede `#/settings/network`, Saúde do nó `#/status` e Voxpedia `#/voxpedia`. **Se a lista oficial for outra, é só trocar `ROTAS` no script.**

## 2. O que foi medido e como

| Critério (WCAG) | Como | Viewports |
|---|---|---|
| Nome e papel dos controles (4.1.2) | Árvore de acessibilidade do Chromium (CDP `Accessibility.getFullAXTree`): todo botão, link, campo, aba etc. não ignorado precisa de nome | 390 e 1280 |
| Ordem de Tab sem trava (2.1.2) | Tab até 60 vezes (ou até o nº de tabuláveis + 5); falha se o foco ficar parado 3 vezes seguidas | 390 e 1280 |
| Foco visível e seu contraste (2.4.7, 1.4.11) | No estilo calculado do elemento focado: contorno, sombra, borda ou fundo, comparados com o estado sem foco e com o entorno; passa com ≥ 3:1 | 390 e 1280 |
| Contraste do texto (1.4.3) | Todo texto visível: cor × fundo efetivo (alfa composto pelos ancestrais); 4,5:1, ou 3:1 para texto grande. Fundo com gradiente ou imagem não é calculável: contado como indeterminado | 390 e 1280 |
| Alvo de toque 24 px (2.5.8) | Controle visível com lado < 24 px falha, salvo link dentro de frase ou exceção de espaçamento (círculo de 24 px que não toca outro alvo) | 390 e 1280 |
| Reflow (1.4.10) | Página sem rolagem lateral a 320 px; a 640 px de largura (1280 px a 200% de zoom) também | 320 e 640 |

Totais medidos: 672 controles na árvore, 2044 textos (62 indeterminados por fundo com gradiente), 882 alvos de toque e 735 paradas de foco. Nenhum erro de página no console. O `meta viewport` não bloqueia o zoom (`width=device-width, initial-scale=1, viewport-fit=cover`).

## 3. Resultado: rota × critério

Passa, falha com o elemento, ou **NOT RUN** (seção 4). "390/1280" diz em qual largura apareceu.

| Rota | Nome (árvore) | Tab sem trava | Foco visível e contraste | Contraste do texto | Alvo 24 px | Reflow 320 px | Zoom 200% |
|---|---|---|---|---|---|---|---|
| Ágora (feed) `#/` | passa | passa | falha: `button.post-local-sync-hint` "Alterações valem já" (sombra 1,33:1) 390/1280 · 1 a conferir a olho | passa | falha: `button.btn-post-edit` (44×19), `button.btn-post-delete` (51×19) 390/1280; `button.app-footer-feedback` (96×18) 390; `button.vox-toast-undo` (69×21) 390; `button.post-local-sync-hint` (20×20) 1280 | passa | passa |
| Pessoas `#/people` | passa | passa | passa · 2 a conferir a olho | passa | falha: `button.app-footer-feedback` (96×18) 390/1280 | passa | passa |
| Comunidade `#/c/vox` | passa | passa | passa · 2 a conferir a olho | passa | falha: `button.app-footer-feedback` (96×18) 390 | passa | passa |
| Tópico `#/t/vox-official-manifesto-welcome` | passa | passa | passa · 1 a conferir a olho | passa | falha: `button.app-footer-feedback` (96×18) 390/1280 | **falha:** rola de lado (343 px em 320 px): `div.toolbar-secondary`, `details.toolbar-overflow`, `summary.btn-toolbar-more` | passa |
| Novo tópico `#/compose/topic` | passa | passa | passa · 1 a conferir a olho | passa | falha: `button.app-footer-feedback` 390/1280 | passa | passa |
| Mensagens diretas `#/dm` | passa | passa | passa · 1 a conferir a olho | passa | falha: `button.app-footer-feedback` 390/1280 | passa | passa |
| Perfil `#/perfil` | passa | passa | passa · 1 a conferir a olho | **falha:** `span.profile-civic-highlights-meta` "0/7 conquistados" 2,76:1 (mín. 4,5:1) 390/1280 | falha: `button.app-footer-feedback` 390 | passa | passa |
| Rede `#/settings/network` | passa | passa | passa · 5 a conferir a olho | passa | falha: `a.participation-link` (145×17 e 157×17), `input#net-webrtc` (16×16) 390/1280; `button.app-footer-feedback` 390 | passa | passa |
| Saúde do nó `#/status` | passa | passa | passa · 1 a conferir a olho | passa | falha: `button.app-footer-feedback` 390 | passa | passa |
| Voxpedia `#/voxpedia` | passa | passa | passa · 1 a conferir a olho | passa | falha: `button.app-footer-feedback` 390/1280 | passa | passa |

Leitura rápida: **nenhum controle sem nome** e **nenhuma armadilha de Tab** nas 10 rotas; zoom de 200% passa em todas; o reflow a 320 px falha em uma.

"A conferir a olho": botões `btn-primary`, `btn-sm` e o botão "Postar" da barra têm contorno de foco **branco de 3 px** sobre fundo em gradiente. O contraste contra a página (branca) dá 1,06:1 a 1,35:1; contra o próprio botão não é calculável aqui. Numa captura o foco aparece (anel branco sobre o verde do botão), por isso não contei como falha; a decisão de aceitar é de quem olha (candidato a F81 se rejeitado).

## 4. NOT RUN (o que esta auditoria não mede)

- **Tema escuro** e outras preferências (movimento reduzido, alto contraste): só o tema padrão foi medido.
- **Contraste de texto sobre gradiente ou imagem** (62 trechos indeterminados) e de ícones/bordas de componentes (1.4.11, além do foco).
- **Foco não obscurecido (2.4.11):** não medi se cabeçalho ou barra fixa cobre o controle focado.
- **Ordem lógica do foco** (2.4.3) e do **rótulo vs. nome visível** (2.5.3): a medida vê a sequência e o nome, não se fazem sentido.
- **Estados raros:** modais abertos, erros de formulário, toasts além do que apareceu, conversas de DM com mensagens (a conta era nova).
- **Reflow a 400%** com conteúdo longo e **espaçamento de texto** (1.4.12).
- Zoom de 200% foi medido pela largura equivalente (640 px), não pelo zoom do navegador.

## 5. O que só uma pessoa com leitor de tela confere

TalkBack (Android) e VoiceOver (iOS/macOS), nas mesmas 10 rotas: ordem e clareza do que é lido; se rótulos como "Compartilhar" e "Novo post" bastam fora do contexto; anúncio de mudanças dinâmicas (toasts, "Alterações valem já", contadores); navegação por rotor/cabeçalhos e pontos de referência; gestos de deslizar no Android (alvos que o toque exploratório não alcança); campos de formulário (rótulo, erro, ajuda); modais e folhas (anúncio ao abrir, foco ao fechar); o conteúdo de `aria-live`; o comportamento do botão "Voltar".

## 6. Falhas reais e os F propostos

Um F por falha, sem correção neste PR. Numeração provisória (a partir de F76, depois do F75); renumere se colidir.

- **F76 — alvos de toque abaixo de 24 px nos botões de texto discretos:** `btn-post-edit` 44×19 e `btn-post-delete` 51×19 (Ágora), `app-footer-feedback` 96×18 (rodapé, todas as rotas), `vox-toast-undo` 69×21 (toast "Desfazer"). Rotas: Ágora e todas pelo rodapé.
- **F77 — alvos pequenos na Rede:** `a.participation-link` com 17 px de altura (2 links) e o checkbox `input#net-webrtc` 16×16 (se for o controle nativo sem estilo, vale a exceção do WCAG; conferir).
- **F78 — foco da dica "Alterações valem já" (`post-local-sync-hint`, 20×20):** o único indicador de foco é uma sombra de 3 px a 20% de opacidade, 1,33:1; sem contorno. Também é alvo de 20×20 (entra no F76 se o botão crescer).
- **F79 — contraste do texto "0/7 conquistados" no Perfil** (`profile-civic-highlights-meta`): 2,76:1, mínimo 4,5:1.
- **F80 — reflow a 320 px no Tópico:** a barra `toolbar-secondary` (com `details.toolbar-overflow`) mede 343 px e faz a página rolar de lado; a 390 px e a 640 px passa.
- **A conferir (sem F ainda):** o contorno branco de foco nos botões com fundo em gradiente (seção 3).

Reprodução de cada um: rodar o script e abrir o JSON (`rotas.<rota>.viewports.<largura>`); o elemento aparece com seletor, tamanho e razão medida.
