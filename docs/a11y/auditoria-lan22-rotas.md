# LAN-22 — auditoria automatizada de acessibilidade nas rotas principais (WCAG 2.2 AA básica)

> **Status:** auditoria (retrato de 2026-11-29; não é norma) · **Owner:** mantenedor / revisor · **Revisado:** 2026-11-29
> **Complementa:** [ROADMAP.md](../ROADMAP.md) (`LAN-22`) e [TESTES.md](../TESTES.md) · **Não substitui** a conferência com leitor de tela (seção 5)

Medida em 29/11/2026 sobre `develop`, num Chromium real (Playwright para Python 1.62, Chromium 151), com uma conta local criada no onboarding, um post publicado e toda a rede de fora bloqueada. Sem dependência nova. A parte com leitor de tela (TalkBack, VoiceOver) é do mantenedor e **não foi feita** (seção 5).

Reexecução: `python e2e/auditoria_a11y_rotas.py --out saida.json` (não roda no CI; ver [TESTES.md](../TESTES.md)).

## 1. As rotas

Os docs falam de "as 10 rotas principais" ([backlog](../strategy/backlog-lancamento-publico-2026-11.md), [critérios do beta](../strategy/criterios-go-beta-lan28.md)), mas nenhum as lista. Medi as 10 da barra de abas, da gaveta e do uso diário: Ágora `#/`, Pessoas `#/people`, Comunidade `#/c/vox`, Tópico `#/t/<post>` (o primeiro do feed, o manifesto de boas-vindas), Novo tópico `#/compose/topic`, Mensagens diretas `#/dm`, Perfil `#/perfil`, Configurar participação na rede `#/settings/network`, Saúde do nó `#/status` e Voxpedia `#/voxpedia`. A navegação principal (`client/js/render/shell-nav.js`) também tem **Vote** `#/vote` e **Comunidades** `#/communities`, que entraram, e o **Backup da Senha Soberana** `#/backup`, do fluxo de backup do `LAN-25`: são 13 rotas. **Se a lista oficial for outra, é só trocar `ROTAS` no script.**

### Os 5 fluxos do LAN-25 (onboarding com 5 leigos)

O `LAN-25` é uma sessão com pessoas leigas, não uma rota; as telas dos 5 fluxos estão assim cobertas aqui:

| Fluxo | Cobertura nesta auditoria |
|---|---|
| Identidade (onboarding: leitura, nome, pacto) | **NOT RUN.** O script cria a conta clicando nessas telas, mas não as mede: aparecem uma vez, antes de existir conta, e medir cada passo pede instrumentar o fluxo. |
| Backup | Medido: `#/backup` e o bloco "Backup no seu e-mail" da Rede (F85). |
| Post | Medido: `#/compose/topic` e o compositor da Ágora. |
| Comunidade | Medido: `#/c/vox` e `#/communities` (F87). |
| Recuperação (entrar com frase ou arquivo numa conta existente) | **NOT RUN.** Exige uma conta e um arquivo de recuperação já existentes e o fluxo de login. |

## 2. O que foi medido e como

| Critério (WCAG) | Como | Viewports |
|---|---|---|
| Nome e papel dos controles (4.1.2) | Árvore de acessibilidade do Chromium (CDP `Accessibility.getFullAXTree`): todo botão, link, campo, aba etc. não ignorado precisa de nome | 390 e 1280 |
| Campo com rótulo visível (3.3.2, 1.3.1) | Todo `input`, `select` e `textarea` visível precisa de `<label>` (para ele ou em volta) ou `aria-label`/`aria-labelledby`; `placeholder` sozinho não conta | 390 e 1280 |
| Ordem de Tab sem trava (2.1.2) | Tab até 60 vezes (ou até o nº de tabuláveis + 5); falha se o foco ficar parado 3 vezes seguidas | 390 e 1280 |
| Foco visível e seu contraste (2.4.7, 1.4.11) | No estilo calculado do elemento focado: contorno, sombra, borda (os 4 lados) ou fundo, comparados com o estado sem foco e com o entorno; passa com ≥ 3:1 | 390 e 1280 |
| Contraste do texto (1.4.3) | Todo texto visível: cor × fundo efetivo (alfa composto pelos ancestrais); 4,5:1, ou 3:1 para texto grande. Fundo com gradiente ou imagem não é calculável: contado como indeterminado | 390 e 1280 |
| Alvo de toque 24 px (2.5.8) | Controle visível com lado < 24 px falha, salvo link ou botão dentro de frase (exceção inline: o pai não é flex/grid e tem mais texto) ou exceção de espaçamento (círculo de 24 px que não toca outro alvo). Elemento **coberto** por outro no ponto central (`elementFromPoint`) não é medido e vai para a lista `cobertos` do JSON | 390 e 1280 |
| Reflow (1.4.10) | Página sem rolagem lateral a 320 px; a 640 px de largura (1280 px a 200% de zoom) também | 320 e 640 |

Totais medidos: 814 controles na árvore, 2255 textos (88 indeterminados por fundo com gradiente), 1024 alvos de toque e 877 paradas de foco. Nenhum erro de página no console. O `meta viewport` não bloqueia o zoom (`width=device-width, initial-scale=1, viewport-fit=cover`).

## 3. Resultado: rota × critério

Passa, falha com o elemento, ou **NOT RUN** (seção 4). "390/1280" diz em qual largura apareceu.

| Rota | Nome (árvore) | Campo com rótulo | Tab sem trava | Foco visível e contraste | Contraste do texto | Alvo 24 px | Reflow 320 px | Zoom 200% |
|---|---|---|---|---|---|---|---|---|
| Ágora (feed) `#/` | passa | passa | passa | falha: `button` "Alterações valem já " (sombra 1.33:1) 1280/390 · 1 a conferir a olho (contorno branco sobre fundo em gradiente) | passa | falha: `button.btn-post-edit.btn-text-quiet (44×19)` 390; `button.btn-post-delete.btn-text-quiet (51×19)` 390 | passa | passa |
| Pessoas `#/people` | passa | passa | passa | passa · 2 a conferir a olho (contorno branco sobre fundo em gradiente) | passa | passa | passa | passa |
| Comunidade `#/c/vox` | passa | passa | passa | passa · 2 a conferir a olho (contorno branco sobre fundo em gradiente) | passa | passa | passa | passa |
| Tópico (post aberto) `#/t/vox-official-manifesto-welcome` | passa | passa | passa | passa · 1 a conferir a olho (contorno branco sobre fundo em gradiente) | passa | passa | falha: rola de lado (343 px em 320 px): `div.toolbar-secondary (343px)`; `details.toolbar-overflow (343px)`; `summary.action-btn.btn-toolbar-more (343px)` | passa |
| Novo tópico `#/compose/topic` | passa | passa | passa | passa · 1 a conferir a olho (contorno branco sobre fundo em gradiente) | passa | passa | passa | passa |
| Mensagens diretas `#/dm` | passa | falha: `input#dm-peer-input` 1280/390 | passa | passa · 1 a conferir a olho (contorno branco sobre fundo em gradiente) | passa | passa | passa | passa |
| Perfil `#/perfil` | passa | passa | passa | passa · 1 a conferir a olho (contorno branco sobre fundo em gradiente) | falha: `span.profile-civic-highlights-meta` "0/7 conquistados" 2.76:1 (mín. 4.5:1) 1280/390 | passa | passa | passa |
| Configurar participação na rede `#/settings/network` | passa | falha: `input#inbox-backup-pass` 1280/390 | passa | passa · 5 a conferir a olho (contorno branco sobre fundo em gradiente) | passa | falha: `a.participation-link (145×17)` 1280/390; `a.participation-link (157×17)` 1280/390; `input#net-webrtc (16×16)` 1280/390 | passa | passa |
| Saúde do nó `#/status` | passa | passa | passa | passa · 1 a conferir a olho (contorno branco sobre fundo em gradiente) | passa | passa | passa | passa |
| Voxpedia `#/voxpedia` | passa | passa | passa | passa · 1 a conferir a olho (contorno branco sobre fundo em gradiente) | passa | passa | passa | passa |
| Vote `#/vote` | passa | passa | passa | passa · 1 a conferir a olho (contorno branco sobre fundo em gradiente) | passa | passa | passa | passa |
| Comunidades `#/communities` | passa | passa | passa | falha: `a.community-vox-card-avatar-wrap` "Vox" (fundo 1:1) 1280/390 · 1 a conferir a olho (contorno branco sobre fundo em gradiente) | passa | passa | passa | passa |
| Backup da Senha Soberana `#/backup` | passa | passa | passa | passa · 1 a conferir a olho (contorno branco sobre fundo em gradiente) | passa | passa | passa | passa |

Leitura rápida: **nenhum controle sem nome** e **nenhuma armadilha de Tab** nas 13 rotas; zoom de 200% passa em todas; o reflow a 320 px falha em uma; 2 campos sem rótulo visível.

"A conferir a olho": botões `btn-primary`, `btn-sm` e o botão "Postar" da barra têm contorno de foco **branco de 3 px** sobre fundo em gradiente. O contraste contra a página (branca) dá 1,06:1 a 1,35:1; contra o próprio botão não é calculável aqui. Numa captura o foco aparece (anel branco sobre o verde do botão), por isso não contei como falha; a decisão de aceitar é de quem olha (candidato a F88 se rejeitado).

Também **a conferir** (não são falha):
- O botão do rodapé "Algo errado aqui?" (`button.app-footer-feedback`, 96×18) aparecia como falha de alvo na primeira medição, mas era artefato do script: a 1280 px ele fica sob a faixa "conta local" e a 390 px vale a exceção inline (o script só isentava `<a>`). O script agora isenta botão em frase e não mede elemento coberto.
- O botão "Desfazer" do toast (69×21) é transitório e não apareceu na medição final; vale conferir o tamanho dele.
- Na Ágora a 1280 px, `button.btn-post-edit` e `a.post-author` ficam cobertos pela faixa de conta local no ponto central; a falha de 44×19 e 51×19 é a de 390 px.

## 4. NOT RUN (o que esta auditoria não mede)

- **Tema escuro** e outras preferências (movimento reduzido, alto contraste): só o tema padrão foi medido.
- **Contraste de texto sobre gradiente ou imagem** (62 trechos indeterminados) e de ícones/bordas de componentes (1.4.11, além do foco).
- **Foco não obscurecido (2.4.11):** não medi se cabeçalho ou barra fixa cobre o controle focado.
- **Ordem lógica do foco** (2.4.3) e do **rótulo vs. nome visível** (2.5.3): a medida vê a sequência e o nome, não se fazem sentido.
- **Estados raros:** modais abertos, erros de formulário, toasts além do que apareceu, conversas de DM com mensagens (a conta era nova).
- **Reflow a 400%** com conteúdo longo e **espaçamento de texto** (1.4.12).
- Zoom de 200% foi medido pela largura equivalente (640 px), não pelo zoom do navegador.

## 5. O que só uma pessoa com leitor de tela confere

TalkBack (Android) e VoiceOver (iOS/macOS), nas mesmas rotas: ordem e clareza do que é lido; se rótulos como "Compartilhar" e "Novo post" bastam fora do contexto; anúncio de mudanças dinâmicas (toasts, "Alterações valem já", contadores); navegação por rotor/cabeçalhos e pontos de referência; gestos de deslizar no Android (alvos que o toque exploratório não alcança); campos de formulário (rótulo, erro, ajuda); modais e folhas (anúncio ao abrir, foco ao fechar); o conteúdo de `aria-live`; o comportamento do botão "Voltar".

## 6. Falhas reais e os F propostos

Um F por falha, sem correção neste PR. Numeração conforme a fila: F76 a F79 já existem.

- **F80 — alvos de toque abaixo de 24 px nos botões de texto discretos da Ágora:** `btn-post-edit` 44×19 e `btn-post-delete` 51×19 a 390 px.
- **F81 — alvos pequenos na Rede:** `a.participation-link` com 17 px de altura (2 links) e o checkbox `input#net-webrtc` 16×16 (se for o controle nativo sem estilo, vale a exceção do WCAG; conferir).
- **F82 — foco da dica "Alterações valem já" (`post-local-sync-hint`):** a regra de foco tem `outline: none` e `box-shadow: 0 0 0 1px var(--border)`, uma sombra opaca de 1 px com 1,33:1 contra a superfície; sem contorno.
- **F83 — contraste do texto "0/7 conquistados" no Perfil** (`profile-civic-highlights-meta`): 2,76:1, mínimo 4,5:1.
- **F84 — reflow a 320 px no Tópico:** a barra `toolbar-secondary` (com `details.toolbar-overflow`) mede 343 px e faz a página rolar de lado; a 390 px e a 640 px passa.
- **F85 — campo de senha sem rótulo na Rede:** `input#inbox-backup-pass` (`client/js/app/inbox-backup-ui.js:28`) é `type="password"` só com `placeholder` ("Senha Soberana (12 ou mais caracteres)"), sem `<label>` nem `aria-label` (3.3.2, 1.3.1). O nome acessível vem do placeholder, que some ao digitar.
- **F86 — campo sem rótulo em Mensagens diretas:** `input#dm-peer-input` só tem `placeholder` ("Cole o convite ou busque um contato"), sem `<label>` nem `aria-label`.
- **F87 — foco do avatar na lista de Comunidades:** `a.community-vox-card-avatar-wrap` (card "Vox") recebe o foco sem nenhum indicador (contorno de 0 px, sem sombra, borda ou fundo que mude).
- **A conferir (sem F ainda):** o contorno branco de foco nos botões com fundo em gradiente, o botão "Desfazer" do toast e o botão do rodapé (seção 3).

Reprodução de cada um: rodar o script e abrir o JSON (`rotas.<rota>.viewports.<largura>`); o elemento aparece com seletor, tamanho e razão medida.
