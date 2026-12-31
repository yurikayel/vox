# Changelog — Vox

Formato inspirado em [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/). O projeto ainda não publica versões semânticas: cada entrada é identificada pela **linha do Service Worker** (`CACHE_NAME` em `client/sw.js`) e pelos PRs/commits. Números de testes e SHA da release atual: [docs/release-metadata.json](./docs/release-metadata.json).

Como manter: cada PR com mudança visível cria `changelog.d/<slug>.md` (ver `changelog.d/README.md`); o corte (`release_line.py --changelog`) junta os fragmentos numa entrada datada.

## [Não lançado]

## [2026-12-31] — SW `v7.185-mvp-alpha` (corte `develop → main`)

*Reduz o grafo estático de boot da Vox de 313 para 250 módulos (profundidade 6 → 5, PM-01), corrige os 2 E2Es Linux do nightly e elimina flakes de virada de ano e routeId.*

- Desempenho: `app/init.js` e `app/init-social-actions.js` da Vox passam a carregar `app/init-frame-actions.js`, `app/init-post-mutation.js` e `app/zap-modal.js` sob demanda via `import()`, mantendo os 3 módulos no precache offline (253 → 250 módulos, profundidade 5 mantida, −3,7 KiB gzip líquidos, boot a frio 10.871 → 10.830 ms).
- Desempenho: `render.js` da Vox deixa de reexportar `render/vote.js` (importado direto em `app/screens-vote.js`) e `app/route.js` passa a carregar `app/community-topic-screen.js` sob demanda via `lazyModule`, mantendo os 2 módulos no precache offline (255 → 253 módulos, profundidade 5 mantida, −8,6 KiB gzip líquidos, boot a frio 10.965 → 10.871 ms).
- Desempenho: `app/compose-inline-replies.js` e `app/init-social-actions.js` da Vox deixam de importar `app/compose-shared.js` e `app/repost-ui.js` estaticamente (carregados sob demanda via `import()`), tirando também `app/compose-stepper.js` e `repost.js` do grafo estático de boot e mantendo os 4 módulos no precache offline (259 → 255 módulos, profundidade 5 mantida, −7,3 KiB gzip líquidos, boot a frio 11.045 → 10.965 ms).
- Desempenho: `app/init.js` da Vox deixa de importar `app/dm-badge-live.js` e `app/sidebar-circles-live.js` estaticamente (carregados sob demanda via `import()`), tirando também `shared/persisted-signal.js` e `shared/keyed-list.js` do grafo estático de boot e mantendo os 4 módulos no precache offline (263 → 259 módulos, profundidade 5 mantida, −5,5 KiB gzip líquidos, boot a frio 11.105 → 11.045 ms).
- Desempenho: `app.js` e `app/screens-people.js` da Vox deixam de importar `app/vox-link-flow.js` estaticamente (carregado sob demanda via `import()`, com aviso caso a carga do cartão de convite falhe antes do precache), tirando também `render/vox-link.js` do grafo estático de boot e mantendo os 2 módulos no precache offline (265 → 263 módulos, profundidade 5 mantida, −3,5 KiB gzip líquidos, boot a frio 11.143 → 11.105 ms).
- Desempenho: `app.js` da Vox deixa de importar `app/photo-tag-ui.js` estaticamente (carregado sob demanda via `import()` no primeiro clique em `.btn-photo-tag-vis`/`.btn-photo-tag` ou toque longo em `.post-media-hero`, com `beginTagMode` e `openPhotoTagPicker` ligando os próprios ouvintes ao abrir fora do boot), tirando também `app/photo-tag-persist.js` e `app/photo-tag-picker.js` do grafo estático de boot e mantendo os 3 módulos no precache offline (268 → 265 módulos, profundidade 5 mantida, −4,1 KiB gzip líquidos, boot a frio 11.188 → 11.143 ms).
- Testes: calcula o ano esperado a partir de `eventAt` em `tests/cov-t6-aviso-page.test.js`, evitando falha na virada de ano sem enfraquecer a asserção de data, prefixo e local.
- Desempenho: `app.js`, `app/route.js` e `app/screens-home.js` da Vox deixam de importar `app/post-more-menu.js` estaticamente (carregado sob demanda via `import()` no primeiro clique em `.btn-post-more-menu`, e fechado no roteador só quando `#post-more-sheet` está aberto), tirando também `app/post-more-actions.js` e `shared/post-speech.js` do grafo estático de boot e mantendo os 3 módulos no precache offline (271 → 268 módulos, profundidade 5 mantida, −10,6 KiB gzip líquidos, boot a frio 11.304 → 11.188 ms).
- Desempenho: `app.js` e `app/onboarding.js` da Vox carregam `app/storage-durability-flow.js` sob demanda via `import()`, tirando também `storage-persistence.js` e `shared/mesa-tab-lock.js` do grafo estático de boot e mantendo os 3 módulos no precache offline (274 → 271 módulos, profundidade 5 mantida, −4,3 KiB gzip líquidos, boot a frio 11.350 → 11.304 ms).
- Desempenho: `render/diff-html.js` da Vox deixa de importar `parseUnifiedDiff` de `governance.js` (classifica cada linha localmente com o mesmo contrato), tirando a última ponta de profundidade 6 do grafo estático de boot e mantendo `governance.js` no precache offline (275 → 274 módulos, profundidade 6 → 5, −4,4 KiB gzip, −400 ms RTT, boot a frio 11.799 → 11.350 ms).
- Desempenho: `render/feed-composer.js` da Vox deixa de importar `composerPreviewImageAltAttr` de `composer-media.js` (usa o literal `alt=""` na prévia decorativa), tirando `composer-media.js` e `media-lofi.js` do grafo estático de boot e mantendo ambos no precache offline (277 → 275 módulos, −6,9 KiB gzip, boot a frio 11.874 → 11.799 ms).
- Desempenho: o agregador `render.js` da Vox deixa de reexportar `render/community.js` (`app/screens-home.js` importa `renderHome` direto de `render/community-home.js`, e as telas sob demanda importam o seu desenho direto), mantendo os 10 módulos no precache offline (287 → 277 módulos no grafo estático, −25,9 KiB gzip).
- Desempenho: o compositor inline da Praça da Vox (`app/inline-composer.js` e os 3 módulos de mídia, voz e marcação que só ele puxa) sai do boot inicial e carrega sob demanda via `app/lazy-module.js` em `app/screens-home.js`, mantendo o precache offline (291 → 287 módulos no grafo estático, −10,5 KiB gzip).
- Desempenho: a página da comunidade da Vox (`app/screens-community.js` e os 5 módulos que só ela puxa) sai do boot inicial e carrega sob demanda via `app/lazy-module.js` em `app/route.js`, mantendo o precache offline (297 → 291 módulos no grafo estático, −23,5 KiB gzip).
- Testes: evita falha intermitente em `tests/sair-da-busca.test.js` quando o `routeId` aleatório da conta local ou da pessoa contém a substring `bia`, preservando a checagem de nome, handle e chave.
- Desempenho: o fluxo de e-mail e cofre da entrada da Vox (`app/onboarding-email.js`) sai do boot inicial e carrega sob demanda via `app/lazy-module.js` em `app/onboarding-side-effects.js`, mantendo o precache offline (298 → 297 módulos no grafo estático, −5,9 KiB gzip líquidos).
- Desempenho: o transporte de sinalização Nostr (`nostr-transport.js` e `nostr-event.js`) sai do boot inicial e carrega sob demanda via `import()` em `webrtc-signaling-ws.js`, mantendo o precache offline (300 → 298 módulos no grafo estático, abaixo de 300).
- Desempenho: a publicação do compositor inline (`app/inline-composer-publish.js`, `shared/schedule-commit.js` e `topic-permaweb.js`) sai do boot inicial e carrega sob demanda via `app/lazy-module.js` em `app/inline-composer.js`, mantendo o precache offline (303 → 300 módulos no grafo estático).
- Desempenho: o fio de conversa de DM (`app/screens-dm-thread.js`, `app/screens-dm-draft.js` e `app/dm-thread-view.js`) sai do boot inicial e carrega sob demanda via `app/lazy-module.js` em `app/screens-dm.js`, mantendo o precache offline (306 → 303 módulos no grafo estático).
- Desempenho: o fluxo de denúncia e revisão (`app/report-flow.js`, `app/report-dm.js` e `app/report-review-flow.js`) sai do boot inicial e carrega sob demanda no primeiro clique em "Denunciar" ou nos botões da faixa de revisão, mantendo o precache offline (309 → 306 módulos no grafo estático).
- Desempenho: a folha de QR (`qr-url.js` e seus 3 módulos de codificação) sai do boot inicial e carrega sob demanda no primeiro uso, mantendo o precache offline (313 → 309 módulos no grafo estático).
- Mesa mobile: com Ferramentas aberta em 320×568, a reserva acima da Carta X sobe para `8.5rem` (136 px) para impedir sobreposição com a linha da vez mesmo quando a faixa do alto quebra linha em DejaVu Sans no Linux ou a faixa de conta fica mais alta.
- Testes E2E da Mesa: `_drag_cell` em `test_mesa_sync_e2e.py` protege a rolagem e o reset do `#dungeon-vtt-canvas` contra redesenho que troca o nó no meio da ação (`test_peca_de_quem_joga_e2e`).

## [2026-12-28] — SW `v7.184-mvp-alpha` (corte `develop → main`)

*Corrige 3 E2Es Linux do nightly, comprova iniciativa ponta a ponta (#955) e eleva timeout do E2E full nightly para 35 min (#1031)*

- Navegação mobile: na barra inferior de 375 px, o rótulo reduz `font-weight` para `500`, aplica `letter-spacing: -0.02em` e remove `padding-inline` para que "Comunidades" caiba em uma linha também com DejaVu Sans no Linux CI.
- Mesa mobile: com Ferramentas aberta em 320×568, a altura máxima de `sv-dock-body` desconta faixa do alto, linha da vez e altura da Carta X, impedindo que a Carta X cubra a linha da vez mesmo quando a faixa de conta quebra linha no Linux.
- Testes E2E da Mesa: usa `timeout=WAIT_MS` consistente em `_tray` (`test_peca_de_quem_joga_e2e`) e valida ponta a ponta a iniciativa projetada do Mestre (contagem, ordem, rolagens e turno sem vazar combatente oculto, #955).
- CI: eleva timeout de E2E full nightly de 20 para 35 min para evitar corte antes dos tracebacks (#1031).

## [2026-12-27] — SW `v7.183-mvp-alpha` (corte `develop → main`)

*Vitrine EN + licença AGPL-3.0 verbatim, remoção editorial, correção LEG-02 e 8/8 E2E nightly (#1031)*

- Navegação: a barra inferior no celular (375 px) reduz o espaçamento lateral e ajusta o tamanho do rótulo (piso de 10 px) para que "Comunidades" caiba com folga em uma linha em todas as plataformas.
- Testes E2E: centraliza o tabuleiro após o reset de câmera em `_drag_cell` e `_reveal_around_lyra` e atualiza a asserção do título do guia de cópia de segurança (#1031).
- Editorial: removidas a página, as rotas e as referências de `revolucao` e neutralizada a descrição em `AUTHORS.md`.
- Auditoria legal (LEG-02): inclui na allowlist as capturas próprias do app (`docs/img/readme/`, `docs/design/antes-depois/`) e os diagramas SVG autorais (`docs/arquitetura/img/`, `docs/produto/img/`, `docs/subversus/img/`, `docs/uso/img/`), mantendo bloqueadas imagens fora dessas pastas e extensões brutas.
- Documentação: `README.md` ganha abertura em inglês, badges (CI, CodeQL, AGPL-3.0-or-later e demo), vitrine visual com 4 capturas do app e diagrama de arquitetura, e contagem atualizada para 8.000+ testes (referenciando `docs/release-metadata.json`).
- Licença: `LICENSE` restaurado para o texto verbatim oficial da FSF GNU AGPL-3.0 (preservando a autoria de Yuri Kayel em `AUTHORS.md` e `README.md`).
- Assembleia e guia celular: a exportação em Markdown da ata e do relatório local de campo agora escapa barras invertidas, pipes e quebras de linha em células de tabela, protege trechos com backticks e normaliza quebras de linha em itens de pauta.

## [2026-12-27] — SW `v7.182-mvp-alpha` (corte `develop → main`)

*Segurança (CodeQL zerado na develop), proteção na Mesa e entrada, e boot a frio −476 ms (328 → 313 módulos)*

- Abertura do app: os desenhos das DMs (`render/dm.js`) e do Status (`render/status.js` e `shared/table-scroll.js`) saíram do agregador `render.js` (3 módulos, −11,0 KiB gzip líquidos no boot); continuam no precache offline e as DMs carregam `render/dm.js` sob demanda ao abrir a lista ou a conversa.
- Assembleia: a exportação em Markdown da lista de presença agora escapa barras invertidas, pipes e quebras de linha em nomes e observações, evitando quebra de tabela (CodeQL #311).
- Abertura do app: a Frase do dia da Praça (`render/frase-do-dia.js` e o acervo `data/frases-dominio-publico.js`, −10,6 KiB gzip) deixou de carregar no grafo estático de boot; continua no precache offline e carrega sob demanda ao abrir a aba Social (`for-you`).
- Identidade: ao reencontrar uma conta já salva neste aparelho durante o login social, a troca usa apenas o `routeId` público validado e preserva data de criação, chave de DM e preferência de descoberta na rede sem trafegar a chave privada fora de `identity/`.
- Entrada: reforça o bloqueio de "Pular" em convite de mesa, mantém o link oculto enquanto o cartão do kit de e-mail estiver aberto, filtra a foto anunciada na rede pela regra de mídia da faixa etária, publica o cartão pós-recarga quando só o nome do perfil enriquecido existe e evita erro solto ao falhar a leitura da conta em "Ajustar rede depois".
- Abertura do app: o desenho das Redes Vinculadas (`render/linked-accounts-ui.js`) e os módulos de contas vinculadas e OAuth Bluesky que só ele puxava (10 módulos, −22,5 KiB gzip) deixaram de carregar junto com a primeira tela; continuam no precache offline e carregam sob demanda ao abrir `#/settings/linked-accounts`.
- Moderação: quando outro aparelho ou outra pessoa da moderação oculta ou devolve um post, a denúncia aberta sobre ele se fecha também neste aparelho, e uma denúncia nova volta a ser avaliada do zero.
- Moderação: denúncia atrasada não reabre a revisão de um post que a moderação já ocultou, e ocultar o post dentro dele tira a faixa de denúncia na hora.
- Mesa: o convite só conecta depois que você conclui a entrada (nome e confirmação de idade). Antes disso, a mesa não conecta (nem ao Mestre nem por rede) e a tela não mostra dado da mesa; o app continua falando com o servidor de encontro geral da Praça, como sempre. Ao terminar a entrada, a mesa conecta sozinha, sem reabrir o link. Se você desistir da entrada, a mesa não conecta e um aviso diz que o convite continua valendo.
- Entrada por convite de mesa: o "Pular, escolho o nome depois" não aparece; quem já tem conta e confirmou a idade mas não tem nome vê só o pedido do nome, com o botão "Salvar e entrar na mesa" (sem "Criar conta" nem "Continuar sem conta"), e a mesa conecta em seguida; o pedido também abre quando é um convite guardado na aba que espera o nome, e o "Pular" volta fora do convite. Um convite de contato guardado vira contato sem tirar a pessoa da mesa, também por "Ajustar rede depois". "Ajustar rede depois" avisa que o convite da mesa continua valendo (Voltar do navegador conecta).
- Entrada: antes de confirmar a idade, o nome escolhido não sai do aparelho para o servidor de memória, o servidor de encontro nem para quem conecta (nem dentro da prova assinada do anúncio da chave de DM), em qualquer entrada, aba ou recarga; ao aceitar o pacto o cartão é publicado. Quem volta pelas palavras sem nome tem a conta recuperada anunciada ao aceitar o pacto, e o nome que chega depois é adotado.
- Fórum oficial: o cadastro de outra conta com o mesmo identificador não muda mais o nome, o dono nem quem modera o fórum oficial e as comunidades de demonstração. Ele é recusado ao chegar, e o aparelho que já o recebeu o apaga ao abrir o app. As publicações continuam.
- Denúncia: no fórum oficial, o app volta a dizer que não há moderador conhecido, em vez de oferecer mensagem a uma conta do sistema que ninguém lê.
- Comunidades: na lista do servidor, quando duas carteiras cadastram o mesmo identificador, vale o cadastro mais antigo; e o cadastro de outra carteira não acrescenta moderadores a uma comunidade que o aparelho já conhece.
- Nova comunidade: o app avisa quando o identificador já é de outra comunidade conhecida no aparelho.
- subVersus: importar um `.md` não devolve à mesa um trecho que já era segredo do Mestre, mesmo de um arquivo antigo ou com o bloco de segredo mexido no editor; só a frase ou a linha igual sai, e o aviso a cita.
- subVersus: uma nota fechada no app não reabre por um arquivo antigo, e o aviso da importação diz quando a mesa toda vê a nota ou o texto escrito depois do bloco de segredo.
- subVersus: a pergunta ao importar por cima da ficha de quem joga ganhou "Não importar" e some junto com o aviso ao sair da tela.
- subVersus: o `.md` da ficha leva o sistema, então a cópia de uma ficha do Tormenta20 mantém os números; o ataque de exemplo volta ao certo ao passar por GURPS.
- subVersus: no celular, a Mesa abre com vez, mapa, última fala, campo de fala e Rolar d20 na primeira tela; o Mestre passa a vez dali.
- subVersus: quem entra pelo convite move a peça da própria ficha. Antes, toda peça posta no mapa ficava em nome do Mestre, e a jogadora via "Ação recusada pelo Mestre". Só ela e o Mestre movem a peça.
- subVersus: em mesa que já tinha peças no mapa, o Mestre abre "Tokens" e toca em "Dar a quem joga". A peça é a mesma, com lugar, Vida e condições.
- subVersus: a peça de quem joga não entra em lugar coberto pela névoa. Ela fica onde estava, e a tela diz por quê.
- subVersus: importar uma ficha ou nota `.md` por cima da existente não apaga mais o que o arquivo não traz (mochila, sistema, quadro, alfinete, pasta, anexos e segredo), e o rascunho antigo não cobre o que entrou.
- subVersus: importar um quadro `.canvas` com o nome de uma nota mantém o texto e o segredo dela; a nota fica só para o Mestre.
- subVersus: "Editar" em outra nota pergunta antes de descartar a que está sendo escrita.
- subVersus: a ficha do Tormenta20 mostra e edita os atributos como no livro (0, +2) e mostra PM em vez de espaços de magia. Subir de nível nela não dá mais espaço de magia nem proficiência.
- subVersus: recarregar depois de atualizar da v7.181 abre a ficha que estava na tela, e não a Lyra de exemplo, e "-1 Vida" não cai mais na ficha errada.
- subVersus: a sala que o Mestre deixou, ou a de uma aba duplicada, não decide mais qual campanha abre, e o endereço da Lyra não leva a outra campanha.
- subVersus: o texto que o Mestre move para o bloco de segredo do arquivo sai da vista da mesa ao importar, na nota e na ficha; uma citação solta depois do bloco também fica no segredo.
- subVersus: importar um `.md` diz o que ficou guardado por não estar no arquivo, e uma nota fechada não abre com título, etiqueta ou alfinete que o arquivo não mostrava.
- subVersus: importar uma ficha com o id da ficha de quem joga pergunta antes: criar outra, só do Mestre, ou trocar a dela.
- subVersus: exportar uma ficha GURPS não inventa atributos da 5e, e trocar o sistema de uma ficha do Tormenta20 acerta a proficiência e o ataque de exemplo.
- Guardiões: depois de trocar os guardiões, uma mensagem antiga atrasada não apaga mais o pedaço novo, e a tela só conta quem guarda o pedaço da escolha atual.
- Guardiões: na troca, cada pessoa fica com o pedaço antigo até receber o novo, mesmo com o relógio de alguém errado. A tela diz o nome de quem ainda não confirmou, ou saiu da lista e ainda tem o pedaço antigo, e o que fazer.
- Guardiões: duas contas no mesmo aparelho podem guardar a volta da mesma pessoa sem que uma apague o pedaço da outra.
- Guardiões: se você já trocou de guardiões alguma vez antes desta versão, escolha de novo uma vez. A versão anterior podia mostrar "3 de 3" sem que os guardiões tivessem o pedaço certo.
- Guardiões: "Parar de guardar" funciona mesmo com o aparelho sem espaço, e só diz que a pessoa foi avisada quando o aviso saiu.
- subVersus: o endereço decide a ficha aberta, também depois de recarregar, e "-1 Vida", itens e ações gravam na ficha mostrada. Antes a tela mostrava, e mudava, a última ficha criada. Sem ficha no endereço, continua a que estava em uso.
- subVersus: o Grupo e o Grimório têm um link para cada ficha da campanha. O que ficou pela metade numa ficha não aparece em outra, e salvar uma não apaga o que foi digitado em outra.
- subVersus: na mesa de outra pessoa, a ficha alheia abre como resumo, com o nome e a CA certos e sem botões. Antes aparecia como "Aventureiro", com números de exemplo.
- subVersus: "Nenhuma ficha guardada neste aparelho" não aparece mais quando há fichas, e o alto da ficha só diz "guardada neste aparelho" quando ela está.
- subVersus: recarregar no endereço de uma ficha de outra campanha não derruba a sala que o Mestre tem aberta na aba.
- subVersus: trocar de ficha no meio de um ataque não põe o dano no nome da outra.
- Comunidades: a tela de criar não promete mais aprovação, a lista e a capa não dizem mais "Fechada", e o app avisa que qualquer pessoa na Vox pode entrar e ler os tópicos.
- Denúncia: não é enviada à moderação quando quem modera é, ou pode ser, a pessoa denunciada; motivo grave não vai à moderação da comunidade. A tela final diz por que a denúncia não foi enviada.
- Bloqueio: conta bloqueada não entrega mais mensagem, reação, confirmação de leitura nem aviso de "adicionou você". O que ela mandar durante o bloqueio não volta ao desbloquear, e o app avisa isso ao bloquear.
- Bloqueio: a lista agora é de cada conta. Quem usa mais de uma conta no aparelho fica com a lista atual em todas elas e, daqui em diante, bloquear numa não afeta a outra. Remover uma conta do aparelho apaga também a lista dela, e a pergunta diz isso.
- Moderação: a denúncia feita por alguém que você bloqueou vira caso para revisão, sem mostrar a mensagem nem o nome dessa pessoa.
- Moderação: a denúncia que não arquiva sozinha agora aparece para quem modera numa lista curta na página da comunidade; dentro do post há botões para deixar no ar ou arquivar. Cada pessoa pode ter até 10 denúncias dessas em aberto (3 se não é membro ou está bloqueada) e ocupa no máximo um dos três lugares da lista; o que passa do limite não entra na lista nem gera aviso. Várias denúncias da mesma pessoa sobre o mesmo post geram um aviso só, e a de uma comunidade que ainda não carregou no aparelho espera por ela.
- Regras de moderação: "Importar Regras" volta a aceitar o arquivo de "Exportar Regras", inclusive os já exportados.
- Mensagens: "nova(s) mensagem(ns)" não conta mais o que foi descartado.
- Pessoas: quando a conta não aceita desconhecidos, o aviso "adicionou você" de quem não é contato não aparece mais.
- Cofre: conta bloqueada ou que não guarda o seu cofre não dispara mais o alerta de abertura em outro aparelho, quando o aparelho sabe quem guarda.
- Assembleia: um post que chega não apaga mais a convocação nem o motivo do voto que você está escrevendo; a tela se atualiza quando você termina ou envia.
- Assembleia: assinar um voto, marcar presença ou mudar o andamento não apaga mais o que você estava escrevendo nos outros campos.
- Assembleia: com duas contas no mesmo aparelho, o que uma escreve não aparece na outra nem é assinado por ela, também com carteira guardada.
- Assembleia: em celular estreito, a lista de escolha do voto cabe na tela.
- Post: antes de publicar, a Vox avisa se o texto parece ter e-mail, CPF ou telefone, ou se tem link encurtado. Você revisa ou publica assim mesmo.
- Publicar: sem conexão ou sem nenhum aparelho ligado, o aviso diz que o post ficou guardado neste aparelho e que vai para outros aparelhos quando a conexão voltar ou quando algum se conectar, com a Vox aberta, e conta quando o app também tenta mandar uma cópia ao servidor de memória escolhido; antes dizia "Post publicado na rede de seguidores!". Com a troca entre aparelhos desligada, não promete envio.
- Sobre e avisos: sem internet na primeira vez, Sobre, avisos da comunidade e novo aviso mostram o cartão com "Tentar de novo" em vez de uma tela em branco.
- subVersus: "Nova ficha" sem internet avisa em português que precisa de conexão na primeira vez; antes mostrava um erro técnico em inglês.
- Comunidade: a página abre na hora com o que há no aparelho, mesmo com o servidor mudo; o que ele tiver de novo entra depois, sem fechar as linhas que a pessoa abriu na lista nem apagar o que ela escreve na busca, num comentário ou na assembleia. Se a consulta falhar, fica o que já estava na tela.
- Comunidade: a moderação já recebida do servidor fica guardada no aparelho e vale desde a abertura; se ainda não se sabe quem modera, o post com ação de ocultar espera o servidor decidir; publicação e oferta de conta bloqueada não aparecem mais na página.
- Outras publicações: ao criar comunidade, proposta, oferta, resposta, comentário ou convocação de assembleia sem conexão ou sem nenhum aparelho ligado, o aviso diz que ficou guardado neste aparelho, em vez de "criada na rede", "publicada" ou "enviada".
- Ajustes: o selo da rede mostra "Offline" sem conexão e "Sem aparelhos" quando nenhum está ligado, e acompanha a queda e a volta; antes seguia verde, com "Rede ativa".
- Testes: o roteiro de login voltou a rodar e agora prova, num navegador novo, que a conta volta com o mesmo endereço por link, código, `.txt`, `.voxid` e 12 palavras, e que palavras trocadas não abrem uma conta vazia sem aviso.
- Mesa: a denúncia acolhe antes de pedir detalhes. "Sair da mesa" fica a um toque em todos os passos e fecha a conexão com a mesa; em caso grave, os canais de ajuda aparecem antes do campo de texto, que é opcional.
- Mesa: se o aparelho não conseguir guardar a denúncia, a tela avisa e mantém o que foi escrito, em vez de dizer que guardou.
- Mesa: depois de trocar de conta sem recarregar, os avisos voltam a ser anunciados ao leitor de tela, e um aviso de sucesso não aparece mais como erro.

## [2026-12-25] — SW `v7.181-mvp-alpha` (corte `develop → main`)

*O segredo do Mestre fica com o Mestre, sair da busca funciona, o texto pela metade não se perde, o Perfil e a comunidade têm tela nova e o app avisa quando há versão nova.*

- Atualização: ao instalar a versão nova, o app confere cada arquivo com o servidor. Antes ele podia aproveitar cópias da versão anterior guardadas pelo navegador e continuar mostrando o app antigo.
- Atualização: quem está com a Vox aberta na versão anterior pode ver "Confira a internet" ao publicar, enviar ou criar comunidade logo depois desta atualização. Recarregar a página uma vez resolve; nada do que está guardado se perde.
- Abertura do app: o painel da assembleia da comunidade deixou de ser carregado junto com a primeira tela (3 arquivos a menos na abertura)
- Comunidade: se o painel da assembleia não carregar, o cartão avisa e oferece "Tentar de novo". Antes o botão "Abrir painel da assembleia" não fazia nada
- perfil: três abas (Posts, Amizades e Sobre), iguais no seu perfil e no de outra pessoa. Nota e conquistas saem da tela, e o que você já tinha guardado continua no aparelho. Os posts salvos agora abrem em Sobre
- perfil: sai o número de seguidores, que o app não tem como saber. No perfil de outra pessoa a ação principal é Seguir, e as amizades dela não aparecem
- perfil: em telas de 320 px, "Copiar link de conexão" aparece inteiro e os números não encostam mais um no outro
- Comentários: a conversa aparece em fio, com um recuo só e quatro comentários à vista; "Ver os outros" mostra o resto. Cada comentário traz a hora em palavras curtas, igual à do cartão, e a data completa para leitor de tela.
- Comentários: há um campo de escrita só por post. "Responder" usa esse mesmo campo e mostra a quem você responde, com "cancelar" ao lado. O botão é "Publicar".
- Comentários: o texto que você está escrevendo não some mais quando chega comentário novo ou a tela se atualiza, e continua lá se a publicação falhar ou se você trocar de aba. Ele se perde ao fechar o app.
- Tópico: o campo de resposta abre na própria tela. "Fechar" ou Esc guarda o texto e devolve o foco a quem abriu.
- Comentários: um comentário recebido com dados malformados não derruba mais a lista; só ele deixa de aparecer.
- Comentários: enquanto você escreve, um post apagado por quem publicou sai da tela na hora. Se for o post que você está comentando, aparece um aviso e o seu texto fica no campo para copiar. As outras novidades aparecem quando você termina.
- Comentários: se a publicação falhar depois que você saiu da tela, um aviso diz onde o texto ficou guardado.
- Comentários: ao atualizar para uma versão nova, o app pergunta antes se houver um comentário começado em outra tela.
- Publicar: o campo não fecha mais no meio da digitação quando chega um post de outra pessoa ou a tela se atualiza. As novidades aparecem quando você publica, recolhe o campo ou sai dele sem texto.
- Contas: ao trocar de conta com um texto aberto, ele fica com quem escreveu e não sai publicado pela outra conta.
- Comentários: sair e voltar durante um envio lento mostra "Publicando…" e não publica o comentário duas vezes.
- Post: o texto que você está escrevendo fica guardado neste aparelho e volta se a aba fechar, a página recarregar ou você trocar de tela. Publicar ou tocar em "Descartar" apaga o rascunho; "Desfazer" devolve o texto. Foto, voz e vídeo não são guardados.
- Contas no mesmo aparelho: cada conta tem os seus rascunhos de post, e cada comunidade tem o seu. Ao trocar de conta, o texto sai da tela; ao remover a conta, os rascunhos dela são apagados.
- Post: se não houver espaço no navegador, a Vox avisa que o rascunho não foi guardado, e você continua escrevendo e publicando.
- subVersus, notas da mesa: o jogador lê a nota inteira, com as quebras de linha de quem escreveu; antes ela parava nas primeiras 220 letras. O anexo fica no fim e avisa que abre fora da Vox.
- subVersus, notas do Mestre: a nota tem dois campos, "Para a mesa" e "Segredo do Mestre". O segredo já salvo aparece ao editar e pode ser corrigido ou apagado; ele continua só no aparelho do Mestre.
- subVersus, notas do Mestre: a chave "Mostrar para a mesa" nasce desligada, e uma nota sem nada para a mesa ler não é publicada. Texto acima do limite avisa em vez de ser cortado.
- subVersus, notas em `.md`: exportar e importar de volta não mistura mais o segredo do Mestre com o texto da mesa, mesmo com o sinal `%%` solto. O arquivo leva quem vê a nota; sem essa informação, ela entra só para o Mestre.
- subVersus, quadro `.canvas`: entra só para o Mestre, com o segredo dos cartões separado, e avisa quantos cartões a mesa recebe ao mostrar.
- subVersus, notas do Mestre: quando há uma versão nova da Vox, a nota em escrita entra no aviso do que se perde ao atualizar, mesmo a partir de outra tela.
- subVersus, segredo do Mestre: o corte reconhece o bloco `> [!gm]` com recuo, dentro de citação ou de lista, e um `%%` que abre ou fecha dentro dele. Quando não dá para saber onde o segredo termina, o trecho fica só com o Mestre.
- subVersus, notas importadas: ao importar por cima de uma nota que a mesa via, ela também sai do aparelho do jogador.
- subVersus, notas do Mestre: quando parte do texto vai para o Segredo do Mestre ao salvar ou importar, a Vox avisa e pede para conferir em Editar.
- Sair da busca: ao desligar "Aparecer na busca", seu cartão sai também do servidor da comunidade, e não só dos aparelhos conectados na hora. Sem internet, a saída fica pendente, a Vox tenta de novo sozinha e o Perfil só diz que você saiu depois de confirmar.
- Sair da busca: quem saiu some da busca mesmo que tenha publicações, que continuam no feed. Um aparelho com versão antiga não põe o cartão de volta.
- Aparecer na busca: o texto agora diz que a opção vem ligada e que o cartão fica guardado no servidor da comunidade.
- Sair da busca: quem saiu não manda mais o cartão a cada aparelho que se conecta, e a saída feita em outro aparelho vale também quando há mais de uma conta neste.
- Aparecer na busca: se alguém puser no servidor um cartão falso no lugar do seu, a Vox repõe o verdadeiro ao sincronizar.
- subVersus: a ficha só diz "Ficha salva" depois de gravar. Com o armazenamento cheio ou bloqueado, a tela diz que não salvou e o que fazer, e o que foi digitado continua no formulário. Sem campanha aberta, ou na mesa de outra pessoa, o aviso diz o que falta.
- subVersus: abrir uma campanha que nunca teve convite não avisa mais que falta a chave do Mestre.
- subVersus: mochila, ações, descansos e nível avisam quando a mudança vale só nesta tela ou ainda espera o Mestre. Importar uma ficha por cima não deixa mais o texto antigo no formulário, e há o botão "Descartar o que digitei".
- subVersus: um item não entra mais duas vezes quando o aparelho grava a mudança mas falha ao arrumar o resto.
- Conversa: no celular, o aviso "Esta conta só existe neste navegador" não cobre mais o botão Enviar enquanto você digita.
- Fotos: ao fechar a foto aberta pelo teclado (Esc ou fechar), o foco volta ao botão da foto, não ao início da página.
- Mensagens: o aviso de mensagem nova mostra o nome de quem escreveu, quando a pessoa está nos contatos ou tem perfil conhecido.
- Abertura do app: o desenho do Perfil, da carteira e das telas de publicar deixou de ser carregado junto com a primeira tela (11 arquivos a menos na abertura). Continua guardado no aparelho e abre sem internet; se faltar conexão antes disso, a tela avisa e oferece "Tentar de novo".
- Abertura do app: a tela Vote e a página da proposta deixaram de ser carregadas junto com a primeira tela (5 arquivos a menos na abertura). Continuam guardadas no aparelho, então ver a pauta e votar sem internet segue funcionando; se faltar conexão antes disso, a tela avisa e oferece "Tentar de novo".
- Início: no celular, o aviso "Não deu para carregar o feed agora" volta a caber em uma linha, com "Tentar de novo" ao lado da frase.
- Comunidades: a página abre com uma capa: emblema, nome, quantas pessoas, se é aberta e se você participa, descrição e uma ação principal (Entrar, ou Novo post para quem participa). Enviar e Guardar uma cópia ficam logo abaixo; WhatsApp, foto, canal e "Segurar posts de quem chegou" foram para "Mais"; dono, categoria, idioma e data, para "Sobre".
- Comunidades: Tópicos, Feira, Governança e Membros viraram abas que ficam presas sob a barra do topo ao rolar e obedecem às setas, Home e End. Trocar de aba não rola a página nem perde a busca, a ordem e o painel de assembleia.
- Comunidades: quem pode votar e ainda não votou vê "Falta você" na capa e um losango na aba Governança.
- Comunidades: voltou o botão "Sair da comunidade", em "Mais", com confirmação. Depois de entrar ou sair, a capa mostra a situação nova na hora, em vez de ficar em "Gravando…".
- Comunidades: quem ainda não entrou na Vox vê a comunidade oficial como visitante, com o botão Entrar, e não mais como membro.
- Avisos: o aviso flutuante ganhou ícone e cor por tipo, um botão para fechar e mais tempo na tela; o de erro fica até você fechar. Ele aparece acima da barra de baixo e, quando há mais de um, eles se empilham. Na Mesa os avisos ficam no alto do mapa, longe de Carta X e Denunciar.
- Telas vazias e com erro: feed, hashtags, Assembleia, conversas e lista de comunidades explicam o que houve e mostram um botão com o próximo passo.
- Já tenho conta: depois das palavras, a tela mostra de quem é a conta antes de entrar. Se a Vox não achou nada dela, ou se não deu para conferir (sem internet, por exemplo), diz isso e oferece "Voltar e corrigir". Antes, uma palavra trocada podia abrir uma conta vazia com aviso de sucesso.
- Já tenho conta: a tela só diz que pediu a cópia à sua rede quando o pedido saiu. Se não saiu, tocar em Entrar de novo reenvia. O texto da espera avisa que o e-mail ou a senha podem estar errados.
- Já tenho conta: quem volta só com a senha e não acha a cópia recebe a dica de preencher também o e-mail usado ao guardar.
- Já tenho conta: quem volta sem nome (pelas palavras, pela senha ou pelos guardiões) recebe o próprio cartão público inteiro (nome, bio, foto, pronomes), ou a Vox pergunta como a pessoa quer aparecer. Vale também para o arquivo da conta e para o link ou QR de outro aparelho. Enquanto nenhum servidor responde, nada é publicado por cima do cartão antigo, e o Perfil avisa e oferece "Publicar assim mesmo"; quem nunca teve cartão publica assim que um servidor confirma.
- Perfil: exportar o arquivo da conta agora exige a Senha Soberana. Sem ela, o arquivo saía com as chaves abertas.
- Servidor da comunidade com mais de 8 KB de dados: a Vox volta a ler a resposta inteira. Antes ela era cortada e a sincronização falhava sem aviso.
- Já tenho conta: quem tinha saído da busca volta fora dela, e quem foi bloqueado antes naquele aparelho recupera o próprio cartão.
- Perfil: ao desmarcar "Aparecer na busca de outros aparelhos", a caixa fica desmarcada. Antes ela voltava marcada, embora a escolha tivesse valido.
- Perfil público: a bio e a foto não somem mais do servidor da comunidade quando outro aparelho, ou uma conta que acabou de voltar, sincroniza conhecendo só o nome da pessoa.
- Textos: o botão e o menu dizem "Publicar" em vez de "Postar", também na ajuda e nas contas vinculadas.
- Mesa: os pontos do personagem se chamam "Vida" em vez de "PV" na ficha, no grupo, no mapa, na iniciativa e nos avisos; fichas e campanhas já salvas abrem como antes.
- interface: barra do topo nova. No celular ficam a lupa à esquerda (abre Pessoas), o símbolo da Vox ou o nome da aba no centro, e Mensagens com o número de não lidas e + à direita; no Perfil, a engrenagem ocupa o lugar do +. O + escreve um post, propõe votação ou cria comunidade, conforme a aba. No computador ficam a busca, o símbolo ou o nome da aba e a sua conta.
- interface: a barra de baixo do celular passa a ter cinco abas, com o subVersus no centro, e perde o botão de publicar, que agora está no topo. O símbolo da Vox é em cores no tema escuro e preto no claro.
- interface: sem conta, o rodapé do celular leva à Voxpedia e à Saúde da rede, e as duas abrem sem pedir a entrada. A Ajuda e a Voxpedia dizem onde publicar no celular e no computador.
- Versão nova: quando a Vox se atualiza com o app aberto, aparece "Há uma versão nova da Vox." com o botão "Atualizar". O app nunca recarrega sozinho e avisa antes se houver texto, foto ou ficha que você ainda não enviou ou salvou, mesmo que tenha ficado em outra página. O texto do post que já está guardado no aparelho não conta: ele volta sozinho. Uma tela que não abre por causa da troca diz isso, em vez de culpar a internet.
- Mesa: quem visitou uma mesa como jogador e cria, abre, restaura ou recarrega a própria campanha volta a vê-la como Mestre, com o Escudo e os tokens; a Prévia Jogador escolhida de propósito continua valendo.
- Mesa: cada mesa aberta pelo convite sem campanha tem id próprio, e a campanha do aparelho não aparece mais como ativa enquanto a pessoa está na mesa de outra.
- Mesa: criar a própria campanha enquanto a entrada pelo convite ainda liga não deixa mais "Conectando à mesa pela rede…" na tela.
- Feed: o cartão de post tem um desenho só, com cabeçalho, texto, mídia e ações nessa ordem. O tempo aparece ao lado do nome e abre a publicação; comunidade, fixado e editado ficam na linha de baixo. O contorno colorido no avatar aparece só para quem publicou nas últimas 24 horas. Seguir, Editar e Apagar ficam no menu ⋯.
- Feed: foto e vídeo ocupam a largura toda do cartão, em 4:5. A foto em outro formato é cortada no feed e abre inteira ao toque, também quando tem pessoas marcadas. No computador, a foto cabe na tela com o nome e as ações. Foto que não carrega mostra um aviso curto.
- Feed: texto comprido aparece em cinco linhas, com "mais", e endereço comprido aparece encurtado, com o nome do site à vista (e `http://` quando a página não é segura). Endereço com mais de 2.000 letras fica como texto. Um parágrafo longo não é mais partido no meio, com o começo em negrito.
- Feed: tocar no texto de um post não apaga mais um texto que você estava escrevendo: o app avisa e fica na tela.
- Perfil: em Estrelados, seus próprios posts aparecem como seus no menu ⋯.
- Feed: em post borrado, só o conteúdo fica borrado; o cabeçalho e as ações continuam legíveis.
- Feed: um post recebido com texto malformado não derruba mais a lista inteira; só ele deixa de aparecer. Vale também em hashtag e em Estrelados.
- Contas no mesmo aparelho: contatos, avisos de quem adicionou você, curtidas, posts salvos, estrelas, quem você acompanha, posts fixados, apresentação, GitHub e contagem de compartilhamentos agora são de cada conta. Uma conta nova começa vazia e, ao voltar para a sua, está tudo lá.
- Contas no mesmo aparelho: o que já estava guardado fica com a conta aberta na primeira vez que você entrar nesta versão, e nada é apagado. Remover uma conta avisa o que sai junto e apaga só os dados dela.
- Entrada: quem só usava a Vox sem nome neste aparelho leva os contatos, os salvos e as curtidas ao voltar à sua conta. Se a conta sem nome pode ser de outra pessoa, nada se mistura: os dados ficam nela, e a Vox avisa.
- Contatos: sem espaço no navegador, a Vox diz que o contato não foi salvo, em vez de confirmar.
- Imagem para Stories: leva só o título, o trecho, o nome e as hashtags que a pessoa escreveu, mais o endereço e a marca. Saem os slogans, os chamados e os emojis do app. Texto longo, nome comprido e emoji não estouram nem ficam por cima de outro texto.
- Compartilhar no Bluesky: com endereço longo e hashtags, a mensagem cabe no limite e o endereço vai sempre inteiro. O limite conta emoji composto como um caractere só.
- Compartilhar: post sem título não sai mais com "Post na Vox" no lugar do título, e as hashtags do fim de um texto longo vão junto, inteiras.
- Avisos para o chat do grupo e outros destinos conectados: saem os slogans do rodapé e o chamado que o app punha antes do título.
- Publicação direta no Bluesky: o endereço do post e as hashtags não são mais cortados em texto longo.
- Compartilhar: quando o título é o começo do próprio texto, o trecho aparece uma vez só, na imagem e nas mensagens. Links da pessoa não saem partidos, o endereço não vai repetido no Telegram e no Threads, e um "<" no texto não apaga o que vem depois.
- Imagem para Stories: mostra o nome da pessoa, nunca o código da conta. O aviso diz o que ficou de fato copiado, a imagem ou a legenda.
- Abertura do app: a tela de Perfil, com a busca por arroba, a carteira e a busca por Pix, deixou de ser carregada junto com a primeira tela (10 arquivos a menos na abertura). Ela continua guardada no aparelho para abrir sem internet; se faltar conexão antes disso, a tela avisa e oferece "Tentar de novo".
- Troca de tela: se a pessoa sai de uma tela que ainda está carregando, o título da página, o foco e a rolagem continuam sendo os da tela nova.
- Telas que não carregaram por falta de conexão: o aviso com "Tentar de novo" aparece também em link direto e ao sair da Mesa, a página não congela enquanto a tela é baixada, e a tela abandonada no meio da carga não cobre a nova.
- Acessibilidade: a denúncia da mesa, a confirmação de voto, o aviso de permanência e a folha do QR prendem o foco do teclado dentro do diálogo, levam o foco para dentro ao abrir e o devolvem a quem abriu ao fechar.
- Acessibilidade: a confirmação de voto quebra palavra ou link longo do título e do texto da pauta, que não passam mais da borda a 320 px; as janelas de voto, denúncia e QR fecham ao trocar de tela, sem votar e sem tirar o foco da tela nova.

## [2026-12-24] — SW `v7.180-mvp-alpha` (corte `develop → main`)

*A mesa do subVersus aguenta queda de rede e recarga, o jogador tem a própria ficha, a apuração conta só quem participa e o app abre com menos arquivos.*

- Abertura do app: as telas de publicar, criar comunidade, oferta e proposta deixaram de ser carregadas junto com a primeira tela (7 arquivos a menos na abertura). Elas continuam guardadas no aparelho para abrir sem internet; se faltar conexão antes disso, a tela avisa e oferece "Tentar de novo".
- Assembleia: só conta voto, bloqueio e presença de quem participa da comunidade, no painel e na ata; quem troca "vou" por "não vou" sai do mínimo de presença. Na comunidade oficial, participa toda conta que não saiu.
- Assembleia: a cédula não vem mais com "Sim" marcado, e a convocação recusa mínimo 0 e data que já passou.
- Comunidade: assinar o termo atualizado não muda mais a data de entrada, que decide quem vota nas propostas abertas.
- Avisos: a contagem das respostas coladas entende "vou não" como "não vou" e ignora a mensagem do próprio aviso.
- Compartilhar: a mensagem para outras redes leva só o que a pessoa escreveu: título, trecho do texto, as hashtags dela e o link. Saem o chamado pronto, os emojis e as hashtags que o app acrescentava, e a folha "Espalhe esta pauta" diz o que vai na mensagem.
- Redes externas: a lista de perfis começa vazia e a linha de sugestões saiu. Sem nenhum perfil, a tela explica como adicionar o primeiro, com ou sem internet. Quem já tem lista salva continua com ela.
- Feed: a barra de ações do post é uma só, abaixo do texto, com Curtir, Comentar, Republicar e Enviar em colunas fixas e Salvar no fim. Os botões têm nome para leitor de tela, área de toque de 44 px e mostram o estado ligado pelo desenho cheio; Curtir ligado fica vermelho. Enviar e Salvar saem do menu ⋯, e Citar e debater fica só nele. Em post em quarentena, Enviar e Republicar ficam desativados, com um aviso sob a barra.
- Feed: ajuste "Posts coloridos" (desligado por padrão), ao lado do botão de tema na barra lateral. Ligado, cada cartão ganha uma mancha de cor suave (20%) gerada pela identidade do autor: a mesma pessoa tem sempre a mesma cor e renomear a conta não a muda. A escolha fica só neste aparelho.
- Cartão de post: limpeza interna do estilo e do código do antigo menu de ações sobre a foto, que já não aparecia em nenhuma tela; nada muda no uso.
- Votação: prazo, quórum, abertura e pauta de propostas e assembleias ficam como foram publicados, e só entram como número inteiro (ou dígitos) e pauta em texto; adesão, saída, voto cívico e cartão de perfil só valem com a rota de quem publica.
- Conversas: o aparelho só guarda chave de conversa pública P-256 válida; a chave de uma conta da Vox vem só da rede com a prova assinada dela, que passa na frente da chave guardada.
- Conversas: a chave de conversa assinada pela própria pessoa fica guardada e vale mesmo com ela fora da rede; o código da conversa copiado vai assinado e só é aceito com a assinatura da pessoa; pedaço de guardião e cópia do cofre só vão para chave assinada.
- Assembleia: o voto conta para quem o assinou e só na assembleia que ele nomeia, no painel e na ata.
- Mesa: ação de jogador com numeração fora do normal é recusada e não embaralha mais a ordem das ações do Mestre (névoa e camada do Mestre).
- Testes: a rodada Nostr da malha de dois navegadores do CI fica estável. O cliente só aceita relay `wss://`, então o relay local `ws://` do teste era descartado e as páginas usavam os relays públicos, numa sala fixa que os CIs rodando ao mesmo tempo dividiam. Agora todo WebSocket externo do teste passa por uma guarda: o relay `wss://` do teste vira ponte para o relay local, os públicos são recusados, a sala é única por rodada e a rodada só passa se o relay local repassou os eventos.
- Mesa: o jogador recebe só a cena aberta pelo Mestre; as cenas preparadas (mapa, nome, tokens e PV) só chegam quando o Mestre as abre.
- Mesa: rolagem de jogador aparece sempre com o próprio jogador como autor; só o Mestre rola com o nome de um personagem dele.
- Malha: manifesto de cache datado no futuro é recusado e o aparelho guarda manifestos de no máximo 24 comunidades, para que manifestos inventados não lotem o armazenamento onde fica a conta.
- Perfis: um post ou cartão de outra pessoa com a mesma foto não apaga mais o cartão de quem já estava no diretório.
- Mesa: o PV máximo de uma ficha recebida de outro aparelho aparece sempre como número; texto com marcação não entra na tela da ficha.
- Navegação: o subVersus ganhou entrada própria na Vox. "subVersus: jogar RPG" aparece na barra de baixo do celular (Ágora, Vote, Postar, Comunidades, subVersus, Perfil) e no menu lateral do computador, e leva à Mesa. No celular os rótulos da barra deixaram a caixa alta para caber numa linha só em 360 px.
- Mesa: saiu a faixa de laboratório. No lugar fica o aviso do que a Mesa faz hoje: roteiro fixo, tudo só nesta aba ou, com jogadores em outros celulares, funciona melhor no mesmo Wi-Fi.
- Testes: o teste de ponta a ponta da Mesa abre uma campanha antes de procurar o botão do teste de queda, rola o dado já no altar e espera o aviso de "Mesa não encontrada" para uma mesa que não está neste aparelho.
- interface: botões, selos, filtros, contadores e rótulos de seção deixam a caixa alta e passam a usar a caixa do texto. O rótulo da barra inferior do celular sobe de 9 px para 11 px (10 px em telas de 320 px).
- interface: títulos em texto simples. A entrada mostra só "Vox", sem o slogan; a tela de votações se chama "Vote", como a aba; o guia de backup vira "Cópia de segurança", e os avisos de salvar dizem o que aconteceu sem falar em cofre ou cifra.
- Mesa: o jogador que fecha a aba e abre o link do convite de novo volta à mesma mesa como o mesmo jogador: não pede para entrar outra vez e continua dono do próprio token. Duas abas abertas ao mesmo tempo seguem sendo dois jogadores, também quando uma delas foi recarregada fora da Mesa (na Praça ou no feed), e "Sair rápido" ou outra conta não herdam o lugar.
- Mesa: recarregar a página no Grimório, no Mapa ou no Acampamento devolve o jogador à mesa do convite, na mesma tela e com o mesmo painel aberto (Crônica, Ficha), sem abrir o link de novo.
- Mesa: quando o celular troca de Wi-Fi para 4G e a mesa cai, ela tenta voltar sozinha, com espera que cresce a cada tentativa, e diz isso na tela; a mesa continua visível enquanto volta e o aviso não diz mais que o Mestre saiu.
- Mesa: com o Mestre fora da mesa, o aviso agora diz que o jogador entra sozinho assim que ele abrir; não precisa tocar em nada.
- Mesa: quem entra pelo convite cria a própria ficha no celular, ou traz uma cópia de uma ficha que já tem no aparelho pela nova entrada "Do aparelho" do assistente. A ficha chega ao Mestre com o jogador como dono; só o dono e o Mestre podem mudá-la.
- Mesa: na vez de um combatente oculto do Mestre, a faixa mostra "Vez do Mestre" e o rastreador não marca ninguém, em vez de dar a vez ao primeiro combatente visível; em rede, o "Sua vez!" só aparece quando o token da vez é de quem olha, mesmo para quem ainda não tem ficha própria.
- Testes: o teste de ponta a ponta da Mesa que confere que o jogador não move o token do Mestre volta a passar. Ele lê a casa onde o token nasce pela regra nova, a casa livre mais perto do centro do mapa na tela, em vez de esperar o canto do mapa.
- interface: Praça, Comunidades, Vote, DM e Mesa sem jargão de rede nos textos de tela. Avisos de publicação, aviso de gravar para sempre, selo de mídia leve, dica de editar e apagar, painel de vizinhos da comunidade, campo do código da conversa, selo "Rede ligada", tela "Saúde da rede", aviso de dado pessoal, exportação da ata e convite da Mesa agora falam em aparelhos, rede e mesa, sem "P2P", "malha", "nó", "hash", "relay" nem "chave pública".
- interface: ficam para uma parte 3 a Voxpedia (glossário técnico, que explica esses termos de propósito), o guia de quem sobe um servidor da comunidade e um aviso do sorteio justo da Mesa; a varredura de jargão guarda um teto para cada um, que só pode cair.
- Mesa: no celular, quem entra pelo convite vê fora do mapa uma faixa com de quem é a vez, com destaque "Sua vez!" quando é a vez dele, e a vez muda quando o Mestre passa o turno. A linha da ficha no celular mostra nome, PV, CA e condições, e o mapa fica mais baixo na visão de jogador para os dados e a crônica aparecerem logo abaixo.
- subVersus: no convite do Mestre, com "Jogadores em outros celulares" marcado, aparece um QR do link para o jogador apontar a câmera, com a dica "Todos no mesmo Wi-Fi funciona melhor. Na primeira vez do dia pode levar até 1 minuto.". O QR é feito no próprio celular, só aparece para o Mestre e não fica gravado. O "Copiar link" continua.
- Mesa: quem entrou numa mesa por convite e depois cria, abre, restaura ou conduz a própria campanha não é mais puxado de volta à mesa alheia ao tocar em Grimório ou Acampamento, e a mesa que conduz segue aberta.
- Mesa: o Acampamento de quem entrou por convite mostra as campanhas guardadas no aparelho, em vez de "Nenhuma campanha salva".
- Mesa: o convite guardado na aba vale só para a conta que entrou; trocar de conta não leva a outra conta à mesma mesa.
- Mesa: o estado da mesa que chegou pela conexão antiga e só termina de ser conferido depois da saída não volta por cima da campanha aberta nem marca a nova conexão como ao vivo antes da hora.
- Feed: ligar ou desligar "Posts coloridos" pinta os cartões na hora sem recarregar a tela, e o texto que a pessoa está escrevendo não se perde.
- Mesa: quem está com o app aberto quando a versão nova chega consegue abrir a Mesa sem recarregar a página.

## [2026-12-15] — SW `v7.179-mvp-alpha` (corte `develop → main`)

*Corte da develop para a main: mesa do subVersus jogável de ponta a ponta, com convite que liga celulares pela internet, aviso de Mestre ausente com as ações guardadas até ele voltar, campanhas separadas, dano, cura e condições no token, notas do Mestre na tela, registro de ação sem narração pronta, iniciativa com o bônus de cada ficha, assistente de ficha 5e e Tormenta20, privacidade do Mestre, mesa offline de volta e sem blocos de demonstração.*

- Mesa: quando o Mestre sai da mesa (vai à Praça, fecha a aba ou cai a conexão), o jogador vê "O Mestre saiu da mesa. Suas ações ficam guardadas e chegam quando ele voltar." e continua rolando, movendo o próprio token e escrevendo na crônica; a tela mostra quantas ações esperam.
- Mesa: as ações feitas sem o Mestre ficam guardadas na aba do jogador, sobrevivem ao recarregar a página e chegam ao Mestre na ordem e uma vez só quando ele volta, mesmo se o envio falhar ou o Mestre sair de novo no meio da entrega.
- Mesa: o Mestre que sai do subVersus fecha a sincronia avisando os jogadores e a religa ao voltar; a aba de jogador no mesmo aparelho não é tirada da sala pela rota da Mesa.
- Mesa: a ação que o jogador fez enquanto a aba do Mestre morria sem avisar chega quando o Mestre volta, na ordem; e o Mestre que volta pelo botão Voltar do navegador avisa os jogadores, que saem de "O Mestre saiu da mesa".
- Mesa: com a aba do Mestre morta sem avisar, nenhuma ação do jogador se perde, por mais que ele jogue, e a tela conta as que o Mestre ainda não confirmou; o envio que falha com o Mestre presente é tentado de novo sozinho, sem esperar outra ação.
- Mesa: a rolagem cega do jogador, com o Mestre presente, já não fica na tela como "ação esperando o Mestre"; a contagem volta a zero.
- subVersus: sair da Mesa para a Praça desmonta a tela. Os quadros de animação pendentes são cancelados, o contexto WebGL2 da lente 3D volta ao navegador e os bitmaps do mapa e dos retratos são fechados, e o carregamento de retratos em curso para na saída. Voltar à mesa redesenha a tela. A sincronia da mesa não muda.
- Mesa: trocar, criar, restaurar ou excluir campanha fecha a sala da anterior (par de sincronização e trava de Mestre) antes de abrir a nova, então o que se faz numa campanha não cai mais no disco da outra e o convite da nova ganha sala própria.
- Mesa: trocar de campanha enquanto a anterior ainda retoma a sessão do Mestre, pede a trava de anfitrião ou grava uma op não traz mais a chave, a sala, a trava nem a tela da anterior de volta para a campanha aberta.
- Mesa: trocar de campanha enquanto o convite é gerado, enquanto a campanha aberta é excluída ou enquanto uma rolagem pela mesa espera fechar não regrava mais a chave e a sessão do Mestre da outra campanha, não puxa a tela para uma terceira campanha e não leva a rolagem nem as pendências dela para a campanha aberta agora.
- Mesa: o Mestre que troca para outra campanha sai da mesa deixada como quem vai à Praça: o jogador dela vê o aviso de Mestre ausente, e as ações dele ficam guardadas e chegam quando o Mestre volta para essa campanha.
- subVersus: o token novo, do formulário ou da bandeja, aparece na casa livre mais perto do meio do mapa que está na tela, e não mais sempre no canto.
- subVersus: na iniciativa, cada token ligado a uma ficha soma o bônus da própria ficha; antes só a ficha aberta somava e as outras rolavam o dado puro.
- subVersus: a ficha que o jogador fez no celular chega inteira a ele mesmo antes de ganhar token; antes chegava só com nome e CA, e a tela dele podia abrir outra ficha no lugar.
- subVersus: a ficha de um token sob a névoa ou de outra cena não chega mais ao celular do jogador, nem pelo nome no painel do grupo.
- subVersus: a Mesa volta a abrir sem internet depois da primeira visita. A ligação da Mesa com a conta ativa estava num arquivo novo que não fica guardado no aparelho, e sem rede a tela da Mesa não carregava. O link direto `#/ficha/ver` continua gravando a ficha usada como modelo na campanha da conta.
- interface: textos de tela sem jargão técnico no selo de origem do post e da comunidade ("Entre aparelhos"), na tela de status, no aviso para o chat do grupo em Configurações de rede e na proposta, nas conquistas, na cópia da comunidade e no selo de proposta que muda o texto.
- Testes: o teste do nome tardio na recuperação pela frase espera a sincronização terminar por condição observável, com teto generoso, e não mais por um número fixo de voltas; deixa de falhar de vez em quando sob carga.
- Mesa: no convite, o Mestre marca "Jogadores em outros celulares" e o link passa a ligar a mesa pela internet; quem abre esse link no próprio celular entra sem configurar nada. O endereço do servidor de encontro vem da configuração publicada, e a primeira conexão do dia espera até 1 minuto, com o aviso "Conectando à mesa pela rede…" na tela. Sem a marcação, o convite continua valendo para abas do mesmo aparelho. Quando a mesa não liga (sem internet, servidor fora do ar ou celulares que não se acham), a tela diz isso em português simples e oferece "Tentar de novo", que refaz a ligação; ninguém fica em "Conectando…" para sempre. O mesmo vale quando a ligação cai antes de abrir (4G), quando o Mestre não está na mesa depois de 90 s e quando a conexão anterior ainda está presa no servidor. Se o Mestre toca "Tentar de novo" ou recarrega a página, os jogadores que já estavam voltam sozinhos. A ligação com o servidor de encontro fica viva enquanto a mesa está aberta, mesmo com todos jogando por muito tempo, e quem chega depois ainda entra. Se só o servidor de encontro cai com a mesa funcionando, a tela diz que a mesa segue ligada, sem alarme nem botão. O modo de teste ligado pelo console continua como antes.
- Mesa: o Mestre digita quantos PV e aperta "Aplicar dano" ou "Curar" no token; a vida para em 0 e no máximo, e no token de um personagem muda a vida da ficha, que é a que o mapa mostra.
- Mesa: a condição marcada no token aparece na ficha e a marcada na ficha aparece no token, numa lista só; e ela fica até alguém tirar, sem sumir sozinha depois de duas rodadas.
- Mesa: a condição que o Mestre marca no token de um personagem aparece no mapa de todos da mesa, não só do Mestre e do dono.
- Mesa: o dano e a cura do Mestre deixam a ficha com os PV que o aviso mostra, mesmo depois de um Dado de Vida com a vida cheia ou de um -1 PV em 0.
- Mesa: o dano, a cura e a condição que o Mestre grava na ficha não somem quando o celular do jogador grava a ficha a partir de uma cópia de antes (teste contra a morte, Dado de Vida, descanso, Exaustão, nome).
- Mesa: mudar a cor de um token ligado a uma ficha, ou pôr no mapa o token de uma ficha que já tem condição, não apaga a condição nem volta os PV na tela dos outros jogadores.
- subVersus: o Mestre escreve notas direto na tela, sem importar arquivo. No painel de notas dá para criar, editar e apagar (com confirmação), e escolher quem vê: "Só o Mestre" ou "A mesa toda". Nota nova nasce só do Mestre, e a nota do Mestre não aparece para jogador. O formulário também está no Escudo do Mestre antes da primeira nota, funciona sem internet, e o que o Mestre está escrevendo não se perde quando chega uma jogada. Quando uma nota da mesa toda passa a ser só do Mestre, ela sai da tela dos jogadores. O trecho entre %%...%% vira segredo do Mestre também quando escrito pela tela, e não chega ao jogador nem numa nota da mesa toda. Trocar de campanha limpa o formulário de nota, para o texto de uma campanha não aparecer nem ser gravado em outra.
- subVersus: o assistente de nova ficha pergunta o sistema e cria fichas de 5e e de Tormenta20, cada uma com os seus campos (Raça, Defesa, PV e PM no Tormenta20). GURPS não é oferecido para ficha nova até a ficha rolar 3d6; fichas GURPS que já existem continuam abrindo.
- subVersus: o Guiado do assistente de ficha volta a criar a ficha; os atributos digitados eram recusados no resumo.
- subVersus: no Tormenta20, o assistente de ficha pede o atributo como está no livro (Força 2, com 0 como média) e não cria mais, sem aviso, um personagem com Força -8.
- subVersus: na Mesa, os dados e as últimas linhas da crônica ficam numa gaveta logo abaixo do mapa e dos atalhos dele, e a Mesa ganha o botão "Só para o Mestre" para a rolagem secreta; a rolagem secreta não aparece para o jogador nem no dado grande da bandeja, nem no dado 3D.
- Mesa: o grupo, as salvaguardas, a bandeja de tokens e a barra de status mostram todas as fichas da campanha aberta, e não só a ficha ativa.
- Mesa: "Adicionar ao mapa" de qualquer ficha da campanha agora põe o token dela no mapa e guarda no aparelho.
- subVersus: o Acampamento, a Ficha e o Escudo do Mestre deixam de mostrar os blocos de demonstração que não serviam para jogar (mesas de exemplo, postos da fogueira, divisão entre comunidades, boatos, teste de gasto, co-mestre, cofre e inspetor). Na tela fica só o que funciona de verdade. Sem campanha aberta, o Acampamento não oferece mais a mesa de exemplo: o botão principal é "Criar Campanha", e "Entrar na Mesa" só aparece com uma campanha aberta, levando à mesa dela.
- Docs: o estado e as limitações do subVersus batem com o app de hoje. As campanhas já ficam separadas por conta, a mesa abre sem internet depois da primeira visita (menos o assistente de criação de ficha) e o jogador que recarrega a página continua com a mesma identidade na mesa. O roteiro de piloto passou a ser o da mesa num aparelho só: o Mestre opera um aparelho, os jogadores ficam em volta, 5e ou Tormenta20, com fichas, uma cena com combate, cópia e reabertura. Todos os itens seguem sem execução até a primeira sessão real.
- Docs: o roteiro manda trocar para a visão de Jogador na tela da Mesa, e não pelo Escudo do Mestre, que ainda mostra as notas do Mestre; um item novo confere o Escudo nessa visão. Em Tormenta20 a ficha é criada e depois trocada de sistema na edição, porque o assistente só cria ficha 5e. A rolagem só para o Mestre liga o botão na Ficha e rola a fórmula na Mesa. Os três limites estão na página de estado e limitações.
- Mesa: o campo "O que você faz neste turno?" agora só anota a frase na crônica, com o nome da ficha ativa ou como Mestre (o Mestre escolhe em "Quem fala", e a escolha fica até ele trocar). Não responde mais com uma narração pronta e não mexe em PV nem em moedas por palavra. Ficha chamada "Mestre" não vira fala do Mestre, e quem entra pela rede sem ficha própria assina "Jogador". Ficha chamada "Guardião Sombrio" ou "Narrador da Mesa" também sai como jogador, e um jogador não consegue gravar na crônica o Mestre como autor. A fala do Mestre gravada antes de ele convidar os celulares continua como fala do Mestre depois do convite, no aparelho dele e no de quem entra. Com a ficha de um jogador ativa, "Quem fala" abre em "Mestre" e mostra a ficha como "(ficha de jogador)", para o Mestre não narrar pelo personagem de outra pessoa sem perceber; a escolha fica guardada no aparelho e volta depois do F5.
- subVersus: a mesa fica sempre no tema escuro, mesmo com o tema claro ligado na Praça (o texto da mesa caía para 1,6 a 2,4:1). O modal de denúncia da mesa também fica escuro.
- Acessibilidade: o link "Pular para o conteúdo principal" leva o foco ao conteúdo da área aberta, na Praça e no subVersus, sem sair da tela.
- Mesa: token novo que o Mestre põe na área escondida pela névoa não chega mais ao jogador antes de ser revelado.
- Mesa: o jogador só aceita pedaço de imagem e recusa de jogada vindos do Mestre; outro jogador não planta imagem nem corta a entrada de ninguém.
- Mesa: exportar a campanha sem segredos não leva mais segredo do Mestre (Camada do Mestre, nota só do Mestre, rolagem oculta, imagem que só ela usa e a ficha do personagem que só existe escondido, na Camada do Mestre ou na névoa) em nenhum arquivo do pacote.
- Mesa: a Carta X chega aos outros jogadores sem dizer quem a acionou.
- Mesa: abrir o #/dungeon não baixa mais a ponte Markdown/Canvas nem o pacote de backup .voxrpg; os dois chegam só ao exportar ou importar (a rota cai de 135 para 133 módulos próprios e de 366,4 para 356,4 KiB gzip) e seguem no precache para funcionar sem rede.
- subVersus: "Usar como modelo" no link direto `#/ficha/ver` (aberto como primeira rota) grava a ficha na campanha salva da conta ativa; se a conta ainda não tem campanha, cria "Minhas fichas" para guardá-la. Antes, a ficha ficava só na memória e sumia ao entrar na Mesa ou ao recarregar.
- ficha: subir de nível soma o ganho de PV uma vez só, também em personagem ferido, e reaplicar a mesma subida não soma de novo.
- ficha: moedas de prata e cobre entram no saldo em PO com centavos, sem zerar por arredondamento.
- ficha: personagem que subiu de nível antes desta correção volta a mostrar o PV certo ao abrir a ficha ou carregar a campanha, sem o ganho de PV dobrado.

## [2026-12-12] — SW `v7.178-mvp-alpha` (corte `develop → main`)

*Corte da develop para a main: apuração de votos por núcleo único com prazo e quórum, Ágora e primeiro minuto em português mais claro, toque de 44 px e campos de 16 px no celular, vitrine de entrada, frase do dia, menores só com texto, backup e apagar conta sem falso aviso, rede sem sondas em loopback.*

- Celular: a faixa de conta local deixa de cobrir o campo e o botão Enviar da conversa de DM, e o voto da proposta, os botões, as abas, as pílulas de comunidade, o Conectar e os links de comunidade e Voxpedia passam a ter 44 px de altura.
- Sincronia: o teto de 200 por autor vale só para item com a forma e o tamanho do tipo (voto, proposta, adesão, comunidade); presença, status e resposta da assembleia entram nele; e as edições recebidas (GOSSIP_UPDATE) passam a respeitar o limite por autor.
- Entrada: depois de recuperar a conta, o nome que chega tarde pela rede não redesenha a tela se houver um campo com foco ou com texto escrito, para não apagar o que a pessoa digita. Mais testes cobrem o 18+ de quem já tinha o pacto, o nome tardio, e o pedido de redesenho ao sair sem conta ou ao entrar por convite.
- compartilhar: quem sai da tela de um link de votação ou comunidade enquanto o app confere se o item chegou não vê mais a tela nova trocada pela votação; e quem volta ao link depois de um tempo espera de novo em vez de cair direto em "não achamos".
- Interface: fundar comunidade, regras, proposta, voto e escrever post trocam o jargão por português simples ("Nome na internet", "Mudança nas regras", "pessoas do círculo", "Baixar cópia"). O aviso de backup só fala de Google para quem entrou com Google.
- Comunidade: o aviso de cópia de segurança não mostra mais o código técnico da falha e fala em português simples.
- voto: o pacote da votação e o recibo do voto baixados na tela da proposta agora levam os posts exatamente como foram assinados, então a conferência fora do app (`--signatures`) confere de verdade.
- voto: a adesão do fundador de comunidade antiga, que não foi publicada, aparece no aviso e no arquivo como item de fora, com o motivo.
- voto: dois downloads da mesma votação encerrada dão o mesmo resultado, e o aviso de falta de internet só aparece sem internet.
- Acessibilidade: o botão "Nome e foto da Meta" ganha um azul mais escuro no fundo (4,7:1 com o texto branco, antes 4,23:1) nos dois temas, também ao passar o mouse e ao pressionar.
- Desempenho: o boot a frio estimado em Slow 3G cai de 14,7 s para 13,9 s: a convocação da assembleia sai do boot e leva junto o código do aviso, que só carrega quando alguém publica uma convocação.
- Acessibilidade: no alto contraste do sistema, a aba atual da barra de feeds volta a ser legível e os botões da carteira e os campos do compositor ganham borda; o foco sobre fotos claras ganha um halo escuro atrás do anel.
- Acessibilidade: com o alto contraste do sistema ligado, botões, campos e cartões mantêm a borda, e a aba marcada aparece em destaque.
- compartilhar: botão "Mandar no WhatsApp" na comunidade e na votação criada; usa o menu do aparelho quando existe e, senão, o wa.me, só com o link público.
- Acessibilidade: no tema claro, o nome, o @usuário, a hora e a UF do cabeçalho dos posts com foto passam de 1,12 a 1,50:1 para mais de 5,5:1 de contraste.
- Acessibilidade: no tema escuro, o texto dos botões ativos do compositor e do quadro, da pílula de quadro e do botão e selo do perfil passa de 1,70:1 para 10:1 de contraste.
- Entrada: a primeira tela pede só o nome e tem um botão principal. E-mail e senha ficam recolhidos em "Proteger com e-mail e senha (opcional)" (abrem sozinhos se der erro), o atalho repetido "Entrar só com o nome" saiu, e o texto da senha não é mais cortado no celular. Só o nome continua criando a conta; a caixa de 18 anos segue no passo seguinte.
- Sincronia: votos, propostas e adesões assinados de um mesmo autor deixam de ser cortados no limite de 20 posts a cada 10 minutos; esses tipos têm teto próprio de 200 e o flood continua barrado.
- Celular: o botão Postar cabe dentro da barra de baixo (antes invadia a barra e a faixa de cima), e a gaveta mostra Pessoas e Voxpedia no alto, sem precisar rolar.
- Assembleia: o painel ao vivo dá sempre o mesmo resultado da ata assinada. Escolha com maiúscula ("Yes") não conta mais no painel, e sem prazo de fechamento a votação fecha 2 h após o início, como na ata.
- Entrada: ao recuperar a conta pela frase, o aviso não chama mais a pessoa de "Cidadão" quando o nome ainda não é conhecido. Ao fim do 18+ (ou na hora, se ele já foi dado), a tela é redesenhada e a barra e o perfil mostram a conta recuperada, sem recarregar. Se o nome chegar depois pela rede, a tela atualiza.
- Assembleia: o painel ao vivo e a lista de presença desempatam voto e check-in de mesmo `signedAt` pela maior `sig`, a mesma regra da ata, em vez da ordem de chegada; a ata e o `minutesHash` não mudam.
- Sincronização: quem conecta depois recebe a comunidade e as adesões antes dos demais posts, mesmo com muitos posts novos; antes o limite de posts novos por autor cortava o registro da comunidade e a adesão do fundador.
- Entrar: ao restaurar a conta por e-mail e senha em `#/sync`, o aviso não chama mais a pessoa de Cidadão quando o nome ainda não chegou, e o passo do 18+ abre sem depender do evento de troca de rota. Se algo falhar depois de a conta voltar, o app não mostra erro de entrada.
- Entrar: quem restaura a conta pela malha (de outro aparelho) tem o mesmo tratamento do e-mail e da frase. A barra e a gaveta de identidade não chamam mais a conta sem nome de Cidadão: mostram "Sua conta". O 18+ abre quando falta e a tela é redesenhada depois, o que agora tem teste.
- Acessibilidade: o foco de teclado aparece no avatar, no Seguir e no menu ⋯ do cabeçalho das fotos e vídeos, nos dois temas, e o contorno dos botões da folha de ações passa de 3:1 no tema claro.
- compartilhar: quem abre um link de votação ou de comunidade que ainda não está no aparelho agora vê o que fazer. Sem conta, aparece o caminho para criar a conta ou entrar. Com conta, aparece "Estamos buscando" e a tela tenta de novo sozinha até o item chegar. Se ele não chegar, a tela diz que não achou e leva de volta. Antes só aparecia "Proposta não encontrada" ou uma comunidade vazia. Os botões desse aviso ficaram com 44 px e fonte de 16 px.
- Vote: no celular, os filtros de pauta passam a ter 44 px de altura (antes 37 px) e o compositor recolhido garante 44 px de altura mínima.
- voto: na proposta, "Baixar pacote" entrega os votos e as adesões de quem votou, assinados, e "Baixar recibo do meu voto" entrega o comprovante do seu voto; o arquivo é gerado no aparelho, sem rede, e a tela avisa o que ficou de fora.
- voto: o verificador de deliberação ganha `--signatures`, que confere de verdade a assinatura de cada voto, adesão e da proposta (ECDSA P-256, tipo e comunidade); voto adulterado, post de outro tipo ou proposta forjada deixam de contar.
- Votação: exportar a deliberação passa a funcionar também depois de recarregar sem rede (o módulo de exportação entra no precache).
- Praça: o painel "Agora" da primeira tela passa a abrir também depois de recarregar sem rede (o módulo dele e o desenho entram no precache).
- praça: quem já entrou vê no topo da Ágora a faixa "Agora", com as votações abertas em que ainda não votou, as mensagens novas e as novidades das comunidades; quem não está em nenhuma comunidade recebe o convite para ver as que existem. Sem nada pendente, a faixa não aparece, e ela lê só o que já está no aparelho, sem gastar franquia.
- Segurança: a frase de recuperação não pode mais ser enviada por e-mail. A caixa "Incluir a frase de 12 palavras neste e-mail" saiu da criação de conta; o e-mail leva só o link e o código do cofre, que só abrem com a sua senha. Anote a frase em papel.
- Comunidades: quem funda um círculo já entra como membro, então o voto do fundador conta, o contador de membros mostra pelo menos 1 e o quórum funciona num círculo novo. Círculos antigos sem a adesão do fundador passam a contá-lo como membro desde a data de criação.
- Propor uma votação: quem propõe escolhe por quanto tempo ela fica aberta (1, 3 ou 7 dias) e quantas pessoas precisam votar. O quórum sugerido é um terço do círculo, no mínimo 2, e uma frase mostra o que vale ("A votação vale se pelo menos 4 pessoas votarem, até 20/12"). A regra de apuração não mudou.
- Design: base da nova pele com gradiente, vidro fosco e sombras em camadas como variáveis, nos temas claro e escuro. O vidro do topo só liga onde o aparelho suporta e fica sólido com a opção "reduzir transparência".
- Boot: o teto do boot a frio do gate ganha folga de 1% sobre o medido, para não quebrar a esteira por 1 ms de variação.
- Rede: o arquivo de sinalização publicado deixa de listar o endereço local de desenvolvimento; ele só entra na lista em localhost, então fora do desenvolvimento nenhum endereço de loopback é tentado.
- Entrada: a vitrine de boas-vindas da Praça passa a abrir também depois de recarregar sem rede (o módulo dela e o cartão entram no precache); a foto do autor da frase do dia continua fora do precache e, sem rede, mostra o monograma.
- Primeira vez: ao conferir a frase de recuperação, a tela "Pronto" agora diz o próximo passo: chamar alguém do círculo (botão "Copiar link de convite", que usa o convite que já existe) ou ver as comunidades.
- Celular: o título do compositor volta a 20 px (os demais campos seguem em 16 px) e o nome do autor sobre a foto passa a ter 44 px de área de toque, sem sair do topo do cartão.
- Textos: a faixa de leitura não afirma que a entrada dispensa e-mail, "Propor votação" é o único nome para criar pauta e o backup diz o próximo passo em vez de culpar.
- Ferramentas: adicionado `npm run test:changed` (`scripts/test-changed.mjs`) para rodar apenas os testes JS e Python afetados pelos arquivos alterados no desenvolvimento local.
- Boot: o gate do shell passa a medir a profundidade da cascata de módulos e o boot a frio em Slow 3G (com o grafo de `app.js`), com teto que só impede piorar.
- Votação: prazo inválido, resultado provisório e votos fora do prazo ganham frases claras em português, com símbolo e borda de forma própria, sem depender só de cor.
- Celular: o nome do autor no feed tem área de toque de 44 px sem perder as reticências, e todos os campos de texto, seleção e área de texto usam 16 px (o navegador não dá mais zoom ao focar).
- Apuração: a governança ignora adesão com `ts` inválido ou negativo (e aceita `joinedAt`), trata `closesAt` booleano como inválido, não coage voto sem `ts` para `0` e devolve `isPassed: false` sem proposta; o núcleo deduplica o mesmo voto escrito com sinônimos ("yes" e "Sim").
- Texto: a página de proposta diz "Pertença a comunidades." no resumo de compartilhamento e no slogan, sem prometer comunidades reais, já que as contas não são verificadas.
- Celular: ícones do topo, logo, tema, botões do perfil e nota têm área de toque de 44 px, avatar, nome e links de texto ganham área extra invisível sem mudar o desenho, os campos de texto passam a 16 px (o navegador não dá mais zoom ao focar) e, em Pessoas e Voxpedia, a aba aberta aparece na barra de baixo com a Ágora ao lado para voltar.
- Textos: a tela principal passa a se chamar Ágora nas ajudas, na Voxpedia, na carteira do perfil, na Polis da tag e no laboratório M-de-N; o aviso de e-mail inválido na entrada diz "preparar" o kit, porque a Vox só abre um rascunho.
- Assembleia: a ata gerada pela linha de comando apura como a do aplicativo. Voto depois do fechamento não conta, empate de horário se resolve pela assinatura (não pela ordem do arquivo), a ordem é a mesma em qualquer aparelho, e sem `closedAt` vale o início mais 2 horas. `closedAt` inválido ou zero falha com mensagem clara.
- Rede: quando não há servidor de sinalização WebSocket disponível fora de origem local, o cliente interrompe a discagem sem tentar `new WebSocket("")` nem entrar em loop de reconexão de 300 ms.
- Apuração: governança, enquete cívica e ata de assembleia passam a contar pelo mesmo núcleo. Na governança, só valem votos da própria proposta e com assinatura conferida, dentro de [abertura, prazo]; votos tardios ficam à parte e o resultado depois do prazo é provisório. A abstenção conta no quórum e não na maioria; prazo sem valor utilizável deixa a proposta inválida e o estado gravado na proposta não vale mais. Em empate de data, o desempate é por identificador, igual em qualquer aparelho. Na ata, o fechamento passa a valer sempre (padrão: início mais 2 h).
- Governança: adicionado verificador CLI independente da apuração (`scripts/verify-deliberation.mjs`) que reproduz `docs/specs/deliberacao-v0.md` sem importar `client/`, exporta recibo com SHA-256 canônico e reprova adulteração de 1 byte (`--verify`).
- Apuração: a contagem de votos da governança passa a usar um núcleo único e puro (desempate por data e identificador, escolha desconhecida ignorada); o prazo do voto e o quórum com abstenção entram numa etapa seguinte. O teto do grafo de boot sobe de 370 para 371 módulos por esse módulo novo.
- Rede: fora do desenvolvimento local, o app não tenta mais falar com o próprio aparelho (127.0.0.1, portas 3920 e 3921) a cada 15 segundos; menos dados gastos e console limpo. Em localhost nada muda, e um servidor configurado continua valendo.
- Textos: o post de boas-vindas deixa de trazer slogan de causa; Pessoas e Votação param de prometer verificação e contagem (Votação passa a dizer que é enquete do círculo, com resultado provisório, voto tardio visível e abstenção no quórum); o aviso do e-mail na entrada não se contradiz mais; o botão "Entrar na roda" explica por que está desabilitado.
- Frase de recuperação: o botão da tela das palavras agora diz "Já guardei", a conta só ganha a saída da frase depois de digitar certo as palavras sorteadas, e o cartão com as palavras para imprimir só existe na página a partir do clique em "Imprimir cartão" (sai ao terminar a impressão).
- Comunidades: com a criação pausada pela equipe, o envio do formulário já aberto também é recusado, em vez de criar a comunidade mesmo assim.
- Governança: o selo de estado da proposta diz "Aprovada" (sem "(Merged)") e cada estado ganha símbolo e borda de forma própria, para não depender só de cor.
- Praça: a frase do dia virou um cartão-homenagem, sem rótulo, com o retrato do autor em preto e branco (só fotos de domínio público) e a citação em destaque; sem foto livre ou sem internet, o cartão mostra o monograma do autor.
- Contas de 13 a 17 anos (faixa ainda desligada) só publicam texto: sem foto, vídeo nem áudio, e sem foto de perfil real, só avatar gerado. A regra vale no compositor, na DM, na mesa, na comunidade, na importação e na assinatura do conteúdo, e a tela explica o motivo.
- Ferramentas: `npm run ui:local` serve o cliente em localhost sem Service Worker e recarrega ao salvar, e `npm run ui:check` roda a régua de UI (overflow, alvo de 44 px, axe, alto contraste) por tela em cerca de meio minuto, para validar uma mudança de UI antes de subir para a `main`.
- Acessibilidade: os avisos rápidos (toast) ficam na tela por pelo menos 5 segundos (7 s nos erros e mais tempo nos textos longos), tempo de ler antes de sumir.
- Acessibilidade: campos de perfil (nome, handle, README, carteira), de redes vinculadas, de Pix e de bloqueio na assembleia ganham nome acessível para leitor de tela, e os botões de voto dizem de qual pauta se trata.
- Textos de entrada em português mais claro: "Boas-vindas" no lugar de "Bem-vindo(a)", "a Vox" no feminino, estado vazio da Praça ("Ainda é cedo por aqui…"), votos como Sim/Não/Abstenção, aviso de apagar a conta local sem sigla técnica, tópicos e conversa manual sem jargão, e erros crus do navegador (como "SyntaxError") viram uma frase simples.
- Celular: a altura da barra de baixo vira um token só e a ordem fica barra, faixa fixa e aviso. O aviso de status pousa acima da barra e da faixa, sem cobrir o cabeçalho do Perfil nem a navegação, e em alto contraste do sistema o aviso, a faixa e a barra têm contorno.
- Backup: o app só diz que o backup foi feito quando há evidência real. O cofre que nenhum servidor de memória guardou avisa que ficou só neste navegador; o arquivo cifrado exige Senha Soberana de 12 caracteres ou mais; o backup do e-mail só baixado conta como arquivo, não como envio.
- Backup: a chave de DM agora vai no pacote do cofre e volta na restauração, também em contas sem semente (antes era trocada por uma nova e as conversas antigas deixavam de abrir).
- Cache local: se o aparelho não conseguir guardar um post ou uma mensagem (espaço cheio), a Vox agora avisa em vez de seguir como se tivesse gravado; e uma falha ao abrir o banco local não trava mais as tentativas seguintes.
- Perfil: "Apagar conta local" não cria mais uma conta nova na hora. Depois de apagar, a aba saía redesenhando o perfil, que pedia a identidade e gerava chaves novas sem a pessoa escolher nada. Agora, com tudo apagado, a aba vai para a página de "dados apagados" e só uma nova entrada cria ou restaura a conta.
- Acessibilidade: o contorno do foco por teclado deixa de sumir nos campos de texto e passa de 3:1 nos dois temas, os botões pequenos (Desfazer do toast, fechar, remover, menu e chave de conta, caixa de 18 anos) ganham área de toque de 44 px no celular sem mudar o desenho, e o modo de alto contraste do sistema passa a mostrar bordas e o foco.
- Perfil: "Editar perfil" vira a ação principal (botão cheio, linha inteira no celular), as outras quatro ações ficam em 2×2 sem botão sobrando, e "Link connect" passa a se chamar "Copiar link de conexão".
- Entrada: no celular, a faixa "Para curtir ou responder, entre" deixa de cobrir a barra de navegação (Vote, Comunidades, Mensagens e Perfil voltam a ser tocáveis), cabe em uma linha e o botão tem 44 px de altura.
- Praça: quem ainda não tem conta vê uma vitrine de boas-vindas com três portas, "Criar conta", "Já tenho conta" e "Continuar sem conta". O cartão se dispensa e não volta, não impede a leitura nem os links diretos e funciona sem internet.
- Entrada: as mesmas três portas ficam no topo da tela de entrada. "Continuar sem conta" (ou a tecla Esc) fecha a entrada sem criar nada e devolve você à leitura; antes a tela só fechava concluindo o cadastro.
- Mensagens: com a faixa 13-17 ligada (ela segue desligada neste build), a conta 13-17 e a do responsável com vínculo só aceitam mensagem com remetente provado. Mensagem de app em versão antiga, em que o remetente é só declarado, é descartada na entrada e, se já estava guardada, deixa de aparecer na conversa, na lista e no contador; assim ninguém se passa por um contato dentro da conversa verdadeira. Para a conta adulta comum nada muda. Teste: `tests/dm-remetente-provado-menor.test.js`.
- Conta e idade (faixa 13+, ainda desligada): conta que já declarou 13 a 17 anos não vira 18+ ao aceitar o pacto de novo; o vínculo com o responsável e as restrições ficam como estavam.
- Conta e idade (faixa 13+, ainda desligada): a lista de adolescentes vinculados e a de vínculos emitidos passam a ser de cada conta de responsável; outra conta do mesmo aparelho não as vê nem encerra vínculo alheio, e tirar a conta do aparelho apaga as listas dela.
- Conta e idade (faixa 13+, ainda desligada): o prazo do vínculo com o responsável deixa de depender só do relógio do aparelho; voltar a data não estica o vínculo, e a conta fica só em leitura até o relógio ser acertado.
- Conta e idade (faixa 13+, ainda desligada): o pedido de vínculo vale 5 minutos em todos os caminhos; sai a constante de 7 dias que não tinha efeito, e a política passa a dizer 5 minutos, presencial e de uso único.
- Conta local: a faixa diz "Salvar cópia de segurança" no botão e no rótulo de acessibilidade, e o texto explica, sem alarme, que a conta só existe neste navegador e que a cópia evita perdê-la.
- Mesa: os avisos de laboratório ficaram menores e mais curtos (selo, linha de ajuda e contagem de guardiões de exemplo); a informação de que a mesa em rede é um laboratório continua à vista.
- Ágora: o feed não aparece mais como "Não deu para carregar o feed agora" quando os servidores respondem. A leitura da resposta cortava o texto em 4 KB, e qualquer lista com mais que isso (cerca de 10 posts) quebrava e caía no aviso de falha. Agora a resposta é lida inteira.
- Praça: a Frase do dia traz uma citação de domínio público (autor, obra e ano), que muda a cada dia, funciona sem internet e fica acima da lista de posts.
- Textos: revisão de português na interface: a Vox no feminino na tela de boas-vindas ("A Vox é nossa!"), no portão de idade, na faixa de leitura, no aviso de abas e nos pacotes de sistema; "efêmeras" no laboratório de chaves; "Mensagens diretas honestas" na Voxpedia.

## [2026-12-07] — SW `v7.177-mvp-alpha` (corte `develop → main`)

*MVP/Alpha da mesa subVersus: mesa com admissão manual, kit de segurança e chave do Mestre endurecida, DM com remetente provado, chave privada nunca em claro sem a chave do aparelho, proteções para a faixa 13+ atrás de chave desligada, boot offline da Mesa e correções de acessibilidade.*

- Acessibilidade (títulos): a Ágora e os assistentes guiados (como o guia de backup) ganham um título de página só para leitor de tela, e o foco vai para ele ao entrar na tela, como nas demais.
- Mesa (acessibilidade): o botão "Visão: Jogador/Mestre" (e "Papel atual" no painel do Mestre) deixa de anunciar "não pressionado" e passa a dizer a troca que faz ao ser ativado.
- Mesa: a mesa subVersus reabre sem rede depois de recarregar a página (os módulos e as folhas de estilo dela passam a ficar guardados no aparelho). Diorama 3D, assistente de ficha e importação de .voxchar ainda pedem rede na 1ª vez.
- Sinalização: teto de conexões WebSocket simultâneas por IP (`VOX_SIGNAL_MAX_PER_IP`, padrão 8); um IP não ocupa mais todas as vagas.
- Início: as abas Social e Cívico viram abas sublinhadas na mesma linha do Filtro, e o compositor e as publicações do feed ficam planos, com divisórias finas em vez de molduras e sombras. A faixa de conta local e os estados vazios seguem no próximo PR. Capturas do README (início) refeitas no tema escuro.
- Acessibilidade (baixa visão): em janela baixa (até 480 px de altura, como a 200% e 400% de zoom ou no celular deitado) a faixa "Esta conta só existe neste navegador" deixa de ficar presa à janela e passa para o fim da página, acima da barra de baixo; a 320x256 e a 640x360 o que fica fixo soma no máximo 25% da altura. Em janela alta a faixa segue fixa como antes. Testes: `tests/account-exit-banner.test.js` e `e2e/test_conta_local_banner_e2e.py` (casos 45 e 46).
- Mesa (segurança): expulsar agora fecha a porta. Depois da primeira expulsão, e desde a abertura nas mesas com a faixa 13+ ligada, quem abre o convite fica esperando sem receber nada da mesa até o Mestre tocar em "Deixar entrar"; recarregar a aba não dá identidade nova ao expulso, e o Mestre vê cada pedido com o nome e um trecho do identificador.
- Mesa: a chave do Mestre fica guardada junto das chaves da conta e só volta para a conta que a criou. Outra conta do mesmo aparelho não assume a mesa, nem ao reivindicar uma campanha antiga. A chave não pode ser copiada pela página, e uma chave guardada que não confere com a mesa é recusada com aviso. Se o aparelho não consegue guardar a chave com segurança, ela não é guardada: a mesa segue na aba aberta, a tela avisa, e depois de recarregar o Mestre gera um novo convite.
- Mesa: link de uma mesa que não existe neste aparelho mostra "Mesa não encontrada" em vez de abrir outra campanha; o Acampamento diz "Carregando campanhas…" até ler o aparelho, em vez de "0 campanhas"; quem entra por convite vê "Conectando à mesa do Mestre…" e não mais a cena de demonstração enquanto o Mestre não responde.
- Mesa: o Mestre que recarrega a página continua Mestre de fato. A chave da mesa e a sala ficam guardadas no aparelho, o convite já enviado segue valendo, pausar e expulsar funcionam, e quem já estava na mesa volta a receber sem recarregar. A mesma campanha aberta como Mestre em duas abas avisa qual delas é a anfitriã. A aba do jogador não cai mais ao trocar de tela.
- Mesa (Fairplay, atrás de `vox.lab.fairplay`): o condutor passa pelo gate de faixa antes de cada operação; aparelho de 13 a 17 sem vínculo válido não envia mais a chave da sessão nem as demais operações do Fairplay. Teste: `tests/subversus-fairplay-wire.test.js`.
- Mensagens: na troca de versão, parte de guardião, cópia do cofre da malha e aviso de contato enviados por um app ainda na versão anterior passam a ser aplicados (a assinatura do próprio conteúdo prova quem mandou), em vez de sumirem da caixa do relay sem efeito. O que o aparelho não consegue aplicar fica retido na caixa por até 72 h (no máximo 32), com um aviso para pedir o reenvio, e a cópia do relay só é apagada depois que o envelope foi tratado. Teste: `tests/dm-v1-nao-apaga-do-relay.test.js`.
- Mesa: ação que o documento da campanha recusa (por exemplo pausar, expulsar ou rolar iniciativa depois de o Mestre recarregar a página) mostra um aviso de erro em vez de um aviso de sucesso sem efeito.
- Mesa: botões fixos "Carta X" e "Denunciar" sempre à mão (acima da faixa de conta e do dock, 44 px de toque, visíveis sem rolar a 375×667 e 390×844); a denúncia abre com "Outro motivo" já marcado e fecha em 2 toques.
- Mesa (aparelho compartilhado): ao trocar de conta sem recarregar a página, a lista de campanhas e a campanha aberta da conta anterior somem da tela, e a conexão P2P aberta é fechada; a Vox começa uma sessão nova para a conta ativa.
- Textos: a marca Vox passa a aparecer no feminino ("a Vox", "da Vox", "na Vox") nos textos já migrados e no README; um verificador novo no `npm run validate` barra o gênero errado nesses arquivos. Algumas telas ainda dizem "o Vox" (boas-vindas, confirmação de idade, "Entrar no Vox") e seguem como dívida registrada do verificador.
- Mesa (aparelho compartilhado): carregar, gravar, apagar e registrar jogadas numa campanha agora checam a conta dona, não só a lista; sem conta ativa a Mesa não mostra nem altera campanha; com a faixa 13+ ligada, campanha antiga sem dono só passa a uma conta por ação explícita dela. O isolamento é lógico (mesmo banco e mesma origem), não criptográfico.
- Mesa (tema claro): o chip selecionado e a ferramenta ativa passam a usar texto claro sobre o verde-petróleo, de 2,04:1 para mais de 4,5:1.
- Mesa (texto): a marca passa a ser feminina nos textos da Mesa e dos pacotes de sistema ("Voltar à Vox", "a Vox não tem vínculo com os titulares da marca", "Atualize a Vox").
- Privacidade do adolescente: no aparelho compartilhado a faixa etária e o vínculo passam a ser de cada conta; trocar de conta não leva a faixa do menor ao responsável nem o contrário, e apagar a conta ou o aparelho apaga o registro. Nada disso sai do aparelho, e a faixa 13-17 segue desligada.
- Mesa: o mapa e os retratos dos tokens deixam de ser decodificados de novo a cada mudança, o mapa grande é reduzido a 4096 px na memória e o desenho do canvas acontece no máximo uma vez por quadro ao arrastar token, desenhar névoa ou mover a câmera.
- Mesa (segurança): carta X para qualquer jogador (a tela mostra só "Alguém pediu uma pausa", sem número; a rede ainda leva quem enviou), linhas e véus da sessão zero editados pelo Mestre e visíveis na mesa, pausa da sessão, silenciar e expulsar jogador, e denúncia dentro da mesa, guardada só no aparelho, com o motivo "criança" indo só aos canais oficiais.
- Mesa (13 a 17 anos, desligado por padrão): com a faixa ligada, o adolescente só entra em mesa por convite direto e com responsável vinculado, não vê a fala de desconhecido (só na exibição) e lê na mesa um aviso de como denunciar, desvincular e falar com os canais oficiais. A chave `MINORS_ENABLED` continua `false`.
- Mesa: teste de regressão garante que a iniciativa rolada pelo Mestre chega ao jogador sem o NPC da camada do Mestre.
- Documentação: o README da raiz vira um roteador mínimo para seis categorias em `docs/` (produto, uso, segurança, subVersus, arquitetura, contribuição), com a Vox como protagonista e o subVersus como funcionalidade integrada; cinco diagramas em SVG moram nas categorias; o `audit:docs` passa a exigir que todo .md de `docs/` e da raiz seja alcançável a partir do README.
- Mesa: se o Mestre recarregar a página e o jogador não conseguir falar com ele, o jogador vê o aviso "peça um novo convite" com o botão Tentar de novo, mesmo sem recursos de laboratório.
- Idade: menor de 18 anos fica fora da descoberta, não vê contagem de curtidas, e quem declara ter menos de 13 anos não entra nem tem nada gravado.
- Mesa: o Mestre que abre a mesa e gera o convite continua em Visão Mestre depois de recarregar a página (F5), em vez de voltar a Jogador.
- Mesa (celular): a barra de painéis do HUD (Ficha, Itens, Habilidades, Mapa, Crônica) quebra de linha em vez de cortar botões; chips, campos e a alça do dock passam a ter 44 px de toque em tela estreita; o campo de nome do token simples da bandeja ocupa a linha; a folha de ferramentas fica acima da faixa de conta.
- Idade e responsável (desligado por padrão): o adolescente 13-17 cola o código de resposta do responsável na tela de espera e o vínculo vale; o responsável 18+ ganha, no perfil, o painel para aprovar o pedido (com o texto de consentimento em destaque, assinado junto com o vínculo), ver os vinculados e encerrar; o adolescente vê que o responsável não lê as mensagens e pode desvincular. O vínculo agora vale 90 dias (era 365).
- Segurança: arquivo de backup e carteira cifrados por senha passam a usar 600000 iterações de PBKDF2 (antes 210000 e 100000); arquivos antigos continuam abrindo.
- Corrigido (Mesa): a névoa de guerra não volta sobre áreas reveladas que se sobrepõem (os retângulos viram uma união antes de desenhar); `pointercancel` no canvas aborta o gesto sem mover token nem confirmar névoa, desenho ou gabarito, e limpa os previews (também o da névoa em toque sem movimento e o de arraste quando um segundo dedo entra na pinça); com o combate em curso, a iniciativa mantém o combatente da vez pelo id ao entrar ou sair alguém (na montagem, antes do primeiro "próximo", a vez fica no topo), e a contagem de condições vai ao combatente certo; os mapas de campanha lidos de arquivo descartam `__proto__`, `constructor`, `prototype` e ids inválidos. O relógio do calendário já somava as rodadas (100 rodadas = +10 min); só ganhou teste. Testes: `canvas-tactics-layers`, `canvas-input-cancelamento`, `vtt-tactics-reducer`, `vtt-schema-chaves-reservadas`, `vtt-calendar`.
- Segurança (relay): (1) data de criação absurda (inteiro de centenas de dígitos, `1e400`) não derruba mais a memória central: valia `OverflowError`, que dava 500 no `ingest`/`sync` e quebrava a carga do estado do disco; passa a valer "sem data" (teto 2^53 ms). (2) post com autor só é sobrescrito, e só é apagado por lápide, do mesmo autor; item ou lápide sem autor deixa de passar. (3) a caixa de DM tem teto de 500 envelopes vivos por endereço (`507` ao passar; reenviar o mesmo id e expirados não contam). (4) `GET /tx/<id>` que vai ao gateway ganha cache negativo de 60 s, teto de 8 buscas externas simultâneas (`503` com `Retry-After`) e limite por IP (`429`), sem cobrar acerto de cache em disco. (5) sinalização: a conexão sem nenhum quadro por 10 min (`VOX_SIGNAL_IDLE_TIMEOUT`) é encerrada.
- Mesa (dados e crônica): a bandeja de dados fica compacta (dado e resultado lado a lado, uns 120 px a menos de altura no computador), o modo de rolagem vira um controle segmentado com o interruptor de dados 3D na mesma linha, a crônica ganha avatar no autor e rolagem própria na lista, e os atalhos de ação viram uma faixa que rola na horizontal no celular. Mesmos controles e rótulos de antes. Testes: `tests/mesa-dados-cronica.test.js`, `e2e/test_mesa_dados_e2e.py`.
- Conta (13+, atrás de `MINORS_ENABLED`, que segue `false`): telas do vínculo com responsável (`#/vinculo`: pedido do adolescente, aprovação presencial por QR em quadros, aceite, revogação pelo responsável, validade de 90 dias com aviso a 14 e 3 dias), saída do vínculo pelo adolescente sem aviso ao responsável e página "Preciso de ajuda" com "Sair rápido" (`#/ajuda-urgente`); a mesa passa a recusar escrita, convite e entrada sem vínculo válido, com falha fechada. Testes: `tests/age-link-rules.test.js`, `tests/table-age-gate.test.js`, `tests/guardian-link-ui.test.js`, `e2e/test_vinculo_parental_e2e.py`.
- Docs: roteiro de piloto da mesa Subversus ([docs/pilot/roteiro-piloto-mesa-subversus.md](./docs/pilot/roteiro-piloto-mesa-subversus.md)): sessão real de cerca de 90 min com resultado objetivo por etapa (campanha, fichas T20/5e/GURPS, mapa e névoa, iniciativa e dados, Escudo do Mestre, recarga e reabertura offline, backup ida e volta com comparação medida, encerramento), critérios de aborto, tabela de evidência e retrospectiva. É para pessoas executarem; todas as etapas seguem `NOT RUN` até o primeiro playtest humano.
- Conta (entrada): "Entrar" com campos vazios não derruba o foco para o corpo da página; o erro de nome vazio marca o campo para o leitor de tela; "Mostrar senha" mantém o nome do botão (o estado vai em aria-pressed) e o campo de nome ganha autocomplete.
- Mesa (tokens e iniciativa): os tokens do mapa viram uma faixa de chips com avatar de iniciais (tom diferente para a camada do Mestre) e coordenadas discretas; na iniciativa cada linha ganha número, avatar, nome, selo "TURNO" em pílula e PV à direita, e o estado vazio vira uma caixa tracejada. Alvos de 44 px em toque. Captura 12 do README refeita. Testes: `tests/mesa-token-iniciativa.test.js`, `e2e/test_mesa_mapa_e2e.py` (test_03).
- Mesa (mapa primeiro): o mapa ganha altura (até 64% da janela no computador) e o cabeçalho passa a ter uma linha só, com a instrução de arrastar e dar zoom numa dica abaixo do mapa; as ferramentas ficam em grupos (Navegar, Medir, Marcar, Áreas, Névoa), cada uma com ícone e nome; no celular o ícone fica sobre o nome, com alvo de 44 px, e os grupos rolam na horizontal dentro da folha de baixo. Movimento só para quem não pediu redução. Capturas 08 e 14 do README refeitas no tema escuro. Testes: `tests/mesa-mapa-primeiro.test.js`, `e2e/test_mesa_mapa_e2e.py`.
- Interface geral (3º lote): quando o feed não carrega, o aviso "Não deu para carregar o feed agora" (ou "sem conexão") vira uma linha com ícone, frase e "Tentar de novo" de 44 px, em vez de um cartão alto que empurrava o post fixado e o resto do feed no celular; o menu Filtro vai para o fim da linha das abas Social e Cívico.
- Interface geral (2º lote): no celular (até 47,99 em), botões, campos de texto, resumos "Opções avançadas", botões do Perfil, links do rodapé e o × do aviso passam a ter 44 px de alvo; nas telas Início, Mensagens, Rede, Backup e Perfil o que restava abaixo disso cai de 4–45 para 2–17 por tela (restam links no meio de frases e caixas de marcar, tratados no lote seguinte). Desktop não muda, então as capturas do README seguem valendo.
- Interface geral (1º lote): escala de espaçamento, texto, elevação e movimento compartilhada (`--ui-*`, em `style.css`; sem mudança visual por si só); a faixa "Esta conta só existe neste navegador" ganha botões de 44 px, ações lado a lado e menos altura no celular. Capturas do README (início, mensagens, rede e backup) refeitas no tema escuro.
- Corrigido: vantagem e desvantagem agora só trocam um `d20` isolado; `2d20`, `11d20`, `1d20kh1` e `1d20!` dão erro claro em vez de ignorar o modo em silêncio ou gerar `2d20kh1kh1`, e `dh`/`dl` que descartam todos os dados são rejeitados.
- Corrigido: ao decidir um pedido de abertura do cofre, o aviso só sai da lista se a decisão foi enviada; se o envio falha, o aviso volta e a dona pode decidir de novo.
- Corrigido: restaurar um backup `.voxrpg` pede confirmação também quando a campanha local tem alterações ainda não consolidadas ou conteúdo diferente com o mesmo lamport (antes só pedia quando a local era mais nova), em vez de apagar o log em silêncio.
- Corrigido: o id de item do inventário mantém as letras acentuadas (`Pó` vira `po`, não `p`), então "Pó", "Pé" e "Pão" não colidem; ids já gravados, e a chave de itens antigos sem id, continuam como estavam.
- Idade e responsável (desligado por padrão): `age-gate.js` ganha a faixa 13-17 (`vox-age-tier-v2`, lê o registro antigo de 18+), o pedido, o vínculo e a revogação assinados pela chave de uma conta 18+, e os estados de acesso. Menor sem responsável válido fica só em leitura; menor vinculado não usa Pix, Feira nem recebe DM de quem não é contato. O pacto mostra a escolha 18+/13-17 só quando `MINORS_ENABLED` for ligado, o que depende de parecer jurídico. Nada da faixa vai à rede. Falta a tela do responsável, a faixa por conta e o vínculo no backup. Spec: [política 13+](./docs/product/politica-13-parental.md).
- Corrigido: o valor de um Pix com milhar em pt-BR ("1.000", "1.000.000") deixa de virar R$ 1,00; "1.000,50" e "10,5" seguem corretos e texto com lixo é recusado. Testes: `tests/brcode.test.js`.
- Corrigido: um endereço com percent-encoding malformado (`#/c/%E0%A4%A`) deixa de quebrar a leitura da rota e vira "página não encontrada". Testes: `tests/route-parse.test.js`.
- Corrigido: entrar numa comunidade, sair dela e registrar uma ação de mini-app mostravam "undefined" no aviso; as três mensagens passam a existir em pt-BR, e um teste de guarda reprova chave `i18n.*` usada sem existir. Testes: `tests/i18n-pt-br.test.js`.
- Segurança: o histórico de recursos da ficha escapa o `delta` do ledger antes de montar o HTML. Testes: `tests/dungeon-ficha-ledger-escape.test.js`.
- Mesa (2º lote de interface): as ferramentas do mapa ficam num cartão recolhível (no celular, uma folha na parte de baixo que começa recolhida e não cobre o mapa); Revelar/Ocultar e Remover de cada token ficam num menu "Ações"; o Rastreador de Iniciativa pode ser recolhido e mostra o PV na linha (o jogador só vê o número com "Número exato", uma barra com "Barra" e nada com "Só status"); em Mensagens e no Pacto, só a ação principal fica preenchida e as demais viram botões discretos. O estado aberto/fechado de dock, iniciativa e menus sobrevive aos redesenhos da Mesa. Capturas do README refeitas no tema escuro.
- Mesa (visual): o mapa ganha altura (até 700 px) e o nome dos tokens fica legível (12 px com contorno escuro); a lista de tokens e a iniciativa viram linhas, com o turno atual destacado (`is-turn`); condições em chips compactos; botões de ação em duas colunas no celular; "Excluir" campanha em tom de perigo; o ✓ do roteiro "Primeira mesa" deixa de aparecer como texto quebrado. Falha do feed vira uma linha discreta; o aviso de erro usa o fundo do tema com filete de perigo e, na Mesa, sobe do canto inferior para não cobrir as abas; combatente oculto fica esmaecido na iniciativa. README com capturas no tema escuro, legendas das telas 01 e 02 corrigidas e o parágrafo de contagem de testes desatualizado removido.
- Docs: README reescrito (o que é, funcionalidades, passo a passo da Mesa, como rodar, segurança em linguagem simples, arquitetura, limitações) com 14 capturas reais em `docs/img/readme/`.
- Segurança (parcial, P0-7): nos relays de sinalização (Python, Rust e Deno), registrar um `peerId` que está vivo em outra conexão exige o `resumeToken` entregue ao dono (`peer_id_in_use` sem ele), e o `peer-joined` só repassa o endereço e a chave que o relay aceitou. O cliente guarda o token e o reenvia ao reconectar. Não fecha o P0-7: quem registrar o `peerId` livre antes do dono ainda o ocupa (ver THREAT-MODEL T35 e RFC 0003).
- Correção (boot offline): `js/identity/dm-signer.js` e `js/dm-envelope-v2.js`, da DM v2 assinada, entram no precache (`SHELL_ASSETS`); sem eles o app não abria sem rede. Teste: `tests/precache-dm-v2.test.js`.
- Segurança (painel do Vox Memoria, nós C# e Rust): o painel deixa de montar HTML com URL de imagem e datas do estado sem escape; imagens só `data:image` raster em base64 ou `https:`, e os links de túnel e convite só `https:`; os dois nós enviam `Content-Security-Policy` (script só pelo hash do bloco inline, conexões só ao próprio nó, `*.trycloudflare.com` e loopback; API com `default-src 'none'`). O nó C# deixa de servir uma cópia de `dashboard.html` da pasta de dados (usa só a que vem com o programa). Limite: um painel apontado para um nó `http://` fora de loopback, ou `https://` fora de `*.trycloudflare.com` e do próprio nó, fica bloqueado pela CSP. Testes: `tests/memoria-dashboard-xss.test.js` (inclui o golden compartilhado da CSP), `AdminGuardCheck.cs`, `memoria_integration.rs`.
- Segurança (Vox Memoria, nós C# e Rust): pausar, retomar, checkpoint e os GET de logs, vaults e telemetria passam a exigir o token do nó (`X-Vox-Node-Token`, `X-Vox-Control-Token` ou `Authorization: Bearer`, comparação em tempo constante; 401 sem token, 403 com token errado nos dois nós); o CORS deixa de ser `*` e só ecoa origem permitida, com `Allow-Private-Network` só nesse caso; o Rust anuncia `X-Vox-Node-Token` no preflight e grava `control.token` com 0600 em Unix. O painel aberto sem o token mostra telemetria, vaults e logs vazios até o token ser informado (guardado só na sessão da aba). Testes: `tests/memoria-admin-guard.test.js`, `AdminGuardCheck.cs`, `memoria_integration.rs`.
- Segurança: chave privada nunca em claro sem a chave do aparelho. Antes, sem a chave do aparelho (IndexedDB bloqueado, modo privado) a chave privada da conta, a da DM e a semente eram gravadas em claro no `localStorage`. Agora `sealAtRest` (`identity/keystore.js`) cifra ou lança `KeystoreUnavailableError`, e nada é gravado: o par de DM, a semente, conta adicional, importação e troca de conta falham de forma visível. A conta nova nasce só em memória, com `getAccountStorageIssue()` marcado e aviso em pt-BR no cadastro (`ACCOUNT_KEYSTORE_WARN`). A conta só em memória não entra no cofre local e é reaproveitada na sessão (uma identidade só). A troca de conta cifra antes de gravar. Conta antiga sem par de DM e sem chave do aparelho segue carregando. Os helpers de Pix foram para `pix-key.js` (a API continua exportada por `local-account.js`). Valores já em claro de versões anteriores continuam legíveis (`openSealed` aceita claro) e são cifrados na próxima abertura em que a chave do aparelho existir (`sealKeysAtRest`). Fora deste PR: `wallet.js` (`saveJwk`) ainda grava a carteira em claro sem a chave do aparelho. Testes: `tests/*-sem-chave.test.js` (local-account, crypto-dm, identity-seed, keystore); `tests/key-lock.test.js` passa a afirmar o novo contrato.
- Segurança: DM com remetente provado (envelope v2 assinado). Antes, quem tivesse a chave de DM de alguém forjava mensagem, reação, recibo de leitura e aviso de contato em nome de um contato (o `from` não era provado). Agora todo envio é um envelope v2 assinado pela conta (mesma chave dos posts), com a assinatura e o remetente dentro do texto cifrado; o `from` só vale depois de verificar, e falha descarta sem gravar. DMs v1 antigas continuam legíveis, marcadas "não verificada", sem efeito colateral, por 30 dias (`DM_V1_WINDOW_MS`) contados de `DM_V2_RELEASE_MS`, que o PR de corte do release atualiza (se o release atrasar sem isso, a janela encolhe). O v1 é guardado sob (remetente declarado, id) e não ocupa o id de uma v2. O relay passa a aceitar envelopes `v: 2` (implantar o relay antes do app). Um app antigo que receba um envelope v2 lança "Envelope DM inválido" e perde a mensagem. Envio por endereço de carteira falha em vez de sair sem prova. Testes: `tests/dm-v2-assinada.test.js` (forja, troca de `to`/`id`/`ts`, replay, v1 sem efeito, ponta a ponta e guarda de classe).
- Mesa (chave do jogador): abrir o app agora apaga o par de chaves de jogador sem uso há mais de 30 dias, mesmo sem entrar em mesa; antes só uma entrada em mesa fazia a faxina por prazo. O aparelho guarda só a hora do último uso. A decisão está no modelo de ameaças. Testes: `tests/mesa-chave-jogador-aba.test.js`.
- Duas abas do mesmo navegador: a rota da Mesa (`#/dungeon…`) deixou de ser espelhada entre abas, então o Mestre navegar não leva a aba do jogador junto, e ninguém é puxado para a Mesa por outra aba. Testes: `tests/tab-sync.test.js`.
- Carteira: guardar a carteira sem a chave do aparelho (aba privada, IndexedDB bloqueado) deixou de gravar a chave em claro no `localStorage`; a gravação falha com o aviso de chaves indisponíveis e a carteira anterior segue intacta. Testes: `tests/keys-at-rest.test.js`.
- Relay (memória central): data de item além de 24 h à frente do relógio do servidor deixa de valer como data, então um post com data no futuro distante não fica mais imune à lápide do próprio autor, e lápide com data futura vale como a hora do servidor. Testes: `relay/test_central_memory_autoria.py`.
- Mesa: o teto das listas de admitidos, expulsos e recusados subiu de 64 para 256 e, passado o teto, saem as entradas mais antigas em vez de a nova ser descartada em silêncio (a 65ª expulsão não era gravada e a 65ª admissão não entrava). Testes: `tests/mesa-admissao-manual-redutor.test.js`.
- Faixa de idade: a contagem de curtidas some também na barra do feed, na tela do post e depois do toque no coração, não só na barra de ações do carrossel. Testes: `tests/age-protecoes-padrao.test.js`.
- Mesa (campanhas por conta): campanha antiga, salva antes de a Mesa separar as campanhas por conta, não passa mais sozinha para a primeira conta que abre a Mesa. Ela aparece à parte no Acampamento, em "Campanhas antigas sem conta", e só entra numa conta com o botão "Trazer para esta conta" e a confirmação. Testes: `tests/mesa-campanha-legada-reivindicacao.test.js`.
- Mesa (palco do mapa): no computador a dock de ferramentas vira uma pílula na base do mapa e o rastreador de iniciativa um trilho recolhível no canto, e o mapa fica mais alto. No celular a dock segue como folha inferior acima da faixa de conta, com os alvos de 44 px, e a iniciativa começa recolhida sobre o canto do mapa. Testes: `tests/mesa-cartas-palco.test.js`.
- Relay: reenviar uma DM com id já existente só é aceito se o envelope for idêntico (senão `409`, sem mudar a mensagem guardada), e apagar uma DM cujo registro não pode ser lido deixa de apagar sem token.

## [2026-12-01] — SW `v7.176-boot-offline` (corte `develop → main`)

*Boot offline de verdade (o precache fecha o que o app abre na primeira vez sem rede), privacidade por conta (mensagens diretas, contas vinculadas, carteira, apagar chaves, Mesa), fichas, notas e PV de tokens da Mesa só para quem pode ver, o Mestre pedindo teste pela tela, e correções de acessibilidade e de telas que redesenhavam depois de a pessoa sair.*

### Segurança: Mesa — autorização de `NOTE_UPSERT` e classificação explícita das ops
- `vtt-campaign-reducer.js`: `isPlayerAuthorizedForNoteUpsert` — jogador só grava nota `player_private` própria (`ownerRouteId` = autor), sem `gmSecretMarkdown`, e não toca nota `gm_only`, compartilhada ou de outro dono; o Mestre segue livre.
- `vtt-reducer.js`: o `return true` implícito virou `PLAYER_FREE_OPS` (as ops de crônica, rolagem e fair play antes liberadas, sem mudança de comportamento; as de ficha seguem na autorização de ficha); op sem classe é recusada. `vtt-schema.js`: `createNoteDoc` passa a guardar `ownerRouteId`.
- `tests/vtt-note-upsert-autorizacao.test.js` (inclui guarda de classe sobre `listVttOpTypes`) e caso de integração em `tests/vtt-sync.test.js`.

- Corrigido: o teste de colar e contar do aviso falhava por acaso porque o nome curto "Ana" podia aparecer num id ou numa assinatura aleatória do JSON; passa a usar um nome longo e único. Não há guarda de classe no `validate` (a busca por `includes` curto sobre `JSON.stringify` não distingue o que é aleatório); os demais casos do tipo usam textos com 5 letras ou mais.

- Corrigido: os pedidos de teste do Mestre não somem mais ao salvar, recarregar, importar um `.voxrpg` ou restaurar um snapshot da campanha (o botão Rolar do jogador e a revelação da CD voltam a funcionar); um teste de guarda reprova campo novo do redutor sem normalizador.
- Segurança: o código do pedido de abertura do cofre vindo de outro aparelho não pode mais fechar o atributo da faixa "Foi você?" nem abrir marcação; o formato é conferido ao guardar o aviso e o texto sai escapado. Novo teste de guarda falha se aparecer valor sem escape em atributo de `client/js/app` (a dívida atual está listada e só encolhe).
- Ficha, aba Itens: no computador o seletor de armadura do novo item ganha piso de 9 rem e deixa de encolher para ~109 px quando a fonte é mais larga; a linha quebra antes de espremê-lo (corrige a falha do teste de largura do nightly).
- Vox Memoria (bandeja do Windows): os limites de cache e memória passam a vir de `VOX_MEMORIA_CACHE_MB` e `VOX_MEMORIA_MEMORY_MB`, com os nomes antigos como reserva; o início automático ganha o valor `VoxPopuliVoxMemoriaBandeja` e o antigo é trocado por ele só se já existia (quem desligou continua desligado). A pasta de dados e a trava de instância não mudam.
- Vox Memoria (nó central do Windows): o painel, a bandeja e o autoteste passam a se chamar Vox Memoria; o executável vira `VoxMemoriaCentral.exe` (antes `ZeroCentralMemory.exe`) e a cópia de desenvolvimento `VoxPopuli-VoxMemoria.exe`. O início automático ganha o valor `VoxPopuliVoxMemoriaCentral`; o antigo é trocado por ele só se já existia (quem desligou continua desligado). Pasta de dados, trava de instância, id de beacon e os campos `mode`/`service` não mudam.
- Corrigido: restaurar um backup da caixa de e-mail não traz mais a marca de conversa readotada pela carteira, e só devolve lápides assinadas por esta conta com assinatura válida (arquivo adulterado não apaga post).

- Segurança: o id de uma comunidade vindo de outro aparelho não vira HTML no compositor (sugestões de comunidade só aceitam letras, números, `.`, `_` e `-`), e o dono em um conflito de handle é codificado no link.
- **Dono da carteira**: a carteira é do aparelho e a conta é da pessoa. Gerar ou importar a carteira a liga à conta ativa. Com uma só conta e nenhuma conversa escondida no aparelho, a carteira já aberta passa a ser dela sozinha; com duas ou mais contas, ou com conversas escondidas, a tela da carteira pergunta de qual conta ela é ("Não sei" não pergunta de novo na sessão e volta na próxima abertura). As conversas antigas escondidas que citam o endereço da carteira só passam à dona depois de a pessoa confirmar, com o número na tela, numa gravação única; cada uma ganha uma marca e "Trocar dono" desfaz só as marcadas. Nada é apagado nem migrado. O registro (`vox-wallet-owner-v1`) vale só para o endereço da carteira atual, some ao remover ou trocar a carteira, ao remover a conta dona pelo Perfil e ao apagar o aparelho.
- Segurança: uma lápide assinada por outra pessoa não apaga mais o cartão de perfil de ninguém e não bloqueia mais o post de quem o escreveu; só a autora apaga o que é dela, e a lápide recusada não é repassada à malha.
- Corrigido: criar ou restaurar uma conta no aparelho não herda mais o login social da anterior, e a lista de contas deixou de apagar contas ao ser lida (duas contas com o mesmo login aparecem as duas; nada é apagado).
- Segurança: o `TOKEN_UPSERT` não leva mais o PV exato (`hpCurrent` e `hpMax`) de um token com `hpVisible: "status"` a quem não é o dono; o filtro da op aplica a mesma projeção do snapshot, e o dono e os tokens sem esse modo seguem como antes. Um teste de guarda confere que nenhuma op filtrada deixa passar o valor sentinela (#896).
- Segurança: a nota privada de um jogador não chega mais a outro jogador, nem pelo snapshot nem pela op `NOTE_UPSERT`; só o dono e o Mestre a veem, e notas antigas sem dono gravado passam a ficar só com o Mestre (#902).
- Mesa: o Mestre pede teste aos jogadores pela tela (escolhe jogadores, perícia e CD; a CD vem oculta até a revelação, e o jogador vê "CD oculta" e o botão Rolar) (#900).
- Testes: E2E da mesa presencial (Atos 1 a 3 do roteiro de playtest, sem nenhuma flag `vox.lab.*`), que roda na nightly completa (#898).
- Mesa: o painel "Pedir teste aos jogadores" passa a montar também em campanha recém-criada, sem pedidos anteriores (#905).
- Testes: o E2E da mesa presencial deixa de perder a porta e a rolagem quando a tela é redesenhada no meio do passo (#906).
- Docs: nota de lançamento do MVP presencial em `docs/product` (#903).

- Shell offline (`PM-01`, F95): o `SHELL_ASSETS` do service worker passa a ser gerado do fechamento estático do boot (`scripts/sync-shell-assets.mjs`) e a página `dados-apagados.html` entra à mão. Medido no corte: precache de 2,59 para 3,15 MiB bruto (1,07 MiB gzip, 428 arquivos), boot crítico de 1535 ms no Slow 3G (teto 3000 ms) e 366 módulos no grafo estático de `app.js` (teto 366).
- Testes: o teste da importação da carteira falhava de vez em quando no CI porque, depois do primeiro caso, voltava a usar a rede de verdade (o saldo ia a arweave.net) e a tela demorava mais que a espera. Agora todos os casos rodam sem rede e as esperas pelo recarregamento têm folga.
- Desempenho: a folha "Espalhe esta pauta" (6 módulos, 57 KiB) deixou de carregar na abertura do app: carrega no primeiro clique em Compartilhar ou ao publicar com ecoar, e depois abre normalmente, inclusive sem rede (os arquivos seguem no pacote offline). Sem rede e antes da primeira instalação completa, avisa que precisa de conexão na primeira vez.
- Offline: as telas de backup, guardiões, voltar, frase de recuperação e status passam a abrir sem rede já na primeira vez (o precache guarda o que elas carregam; seguem sob demanda, fora do boot). Voxpédia e ajuda/teste continuam fora do precache e mostram o aviso com "Tentar de novo". A frase passa a abrir pelo mesmo carregador das outras telas raras, e uma falha de carga não fica guardada.
- CI: o orçamento do shell passa a medir o grafo estático de módulos de `app.js` (372 módulos hoje), com teto de módulos "não piora" (o medido não pode passar do teto; os bytes do grafo aparecem no relatório, sem teto); cortar uma tela para carregar sob demanda agora aparece num número.
- Ficha, aba Itens: no computador o campo do nome do novo item deixa de ficar com 29 px ao lado de quantidade, peso e CA; a linha quebra em duas e o nome ganha largura (mais de 14 rem), e o aviso de erro, quando houver, preenche a largura do campo. No celular nada muda.
- Ficha: o aviso de uma operação ("Item "Tocha" adicionado à mochila.", "Mochila atualizada.", "Ficha salva", erros) agora aparece em qualquer ponto da tela, sem depender de onde a pessoa rolou. No computador flutua embaixo, acima da barra de navegação e da faixa "Esta conta só existe neste navegador"; no celular (até 1023 px) flutua no topo da janela, para não cobrir o campo em que ela está digitando. Depois de 8 s o aviso informativo deixa de flutuar e fica como texto no fim da Ficha, até a próxima operação; se ele entra no fluxo acima da área visível, a tela compensa a altura inserida e o conteúdo à vista não pula. Um erro de operação (inclusive falha ao copiar o link da ficha ou ao gerar o backup) flutua sem prazo, com o botão Fechar, que devolve o foco ao controle em que a pessoa agiu (ou ao vizinho dele) sem rolar a página. Antes ficava no topo da Ficha, e quem apertava Enter no fim da lista (ou no campo de novo item) não via aviso nenhum, porque ele estava mais de mil pixels acima. O leitor de tela continua ouvindo cada aviso uma vez, pela região fixa; o texto não é repetido. Só na Ficha: acampamento, Mesa e Mestre seguem como antes.
- Dependências de desenvolvimento: o `cross-spawn` sobe de 7.0.6 para 7.1.2, que corrige uma injeção de comando no Windows ao abrir arquivos em lote (GHSA-ghv9-86vm-4v8m). Ele entra só pelo ESLint e pelo Stryker, que rodam em desenvolvimento e no CI; nada muda no que vai para o navegador.
- DM: o envio de uma mensagem em rede lenta não trava mais as outras conversas: enquanto a mensagem para uma pessoa sai, dá para abrir outra conversa e enviar para ela (o segundo envio na mesma conversa segue barrado, com o botão desabilitado). Quando o envio termina, a tela não volta para a conversa antiga por cima da que você abriu, e o texto e o rascunho que você deixou na outra conversa ficam onde estavam; a mensagem leva o rascunho que a conversa tinha ao enviar.
- DM: abrir uma conversa em rede lenta não deixa mais a tela em branco até o relay responder (até ~4 s por relay): a conversa aparece na hora com o que o aparelho já tem e a caixa de entrada é puxada depois. Se chegou mensagem, a conversa é montada de novo sem perder o texto digitado, o foco nem a rolagem, e só se a pessoa ainda está nela. Testes: `tests/dm-abre-sem-esperar-a-rede.test.js`.
- Apagar chaves deste navegador com outra aba do Vox aberta: a outra aba recriava a conta apagada em cerca de 1,5 s (e reabria o cache e o cofre de chaves), e o apagamento não valia. Agora o apagamento avisa as outras abas antes de apagar, e cada uma sai do app para uma página de "dados apagados", sem regravar nada e sem segurar os bancos (o apagamento deixa de ficar preso por outra aba). Sem o canal entre abas, o sumiço da chave da conta faz o mesmo aviso. Novo: `client/dados-apagados.html`.
- Cofre e login social: ao restaurar o cofre ou entrar por um login social, a conta que estava aberta antes só é apagada do aparelho (com a chave e a frase) se estiver vazia. Antes bastava ela ter o nome padrão `vx_` e nenhum Pix, mesmo com post ou conversa nela, e a chave sumia sem pergunta. Agora, com post ou conversa neste aparelho (a conversa é contada pela conta dona, inclusive as antigas sem dono identificável), ela fica na lista de contas, e a remoção segue pelo Perfil, que confirma. Se o aparelho não conseguir ler as conversas, a conta também fica: "não consegui ler" não vale como "está vazia".
- Carteira: importar uma chave (JWK) com uma carteira já neste aparelho passa a perguntar antes, com a mesma confirmação de gerar uma nova (o foco abre em Cancelar e o texto diz que a chave atual some daqui). Antes o campo sobrescrevia a carteira sem avisar. Vale também no assistente guiado e para a carteira guardada cifrada e travada, que não mostra o endereço mas está lá. A chave só é aceita se tem a forma de uma carteira (RSA com n, e e d) e se deriva um endereço: `[]`, `{}` ou módulo ilegível são recusados antes de qualquer pergunta e a chave boa não é trocada. A chave é gravada antes de valer na sessão: se a gravação falhar, a anterior continua. Também corrige o aviso: se a chave foi guardada e só a sincronização da identidade falhou, ele diz que a carteira foi importada, em vez de "JSON JWK inválido".
- Privacidade: as redes vinculadas, a réplica automática e os webhooks (geral, das redes e de POSSE) passam a ser de cada conta do aparelho. Antes, com duas contas no mesmo navegador, o post da conta nova era replicado nas redes e nos webhooks da outra, porque essas configurações eram do aparelho. Quem tem uma só conta mantém tudo (o que estava guardado passa para ela); num aparelho com várias contas, as configurações antigas, de dono desconhecido, ficam guardadas e ocultas para todas, sem apagar, e cada conta liga a sua de novo.
- Carteira: sair da tela enquanto ela espera o saldo (que vai à rede) não faz mais a carteira ser desenhada por cima da tela nova. E gerar, importar ou remover a carteira e sair da tela antes de a ação terminar (gerar a chave leva alguns segundos) não recarrega mais a carteira por cima de onde você está; a ação em si continua. Se você sai e volta à carteira enquanto a chave é gerada, a tela da volta mostra a chave nova. E gerar uma carteira com outra já no aparelho agora pergunta antes: o diálogo diz que a carteira atual e o saldo só voltam com o backup da chave, e o foco abre em "Cancelar". Sem o "sim", a chave não muda.
- Mesa (privacidade): as operações de ficha (PV, ações, inventário, moedas, subir de nível) passam a ir só ao dono da ficha; os outros jogadores veem da ficha alheia só o nome, a CA e o PV pelo token, como no resumo da campanha. Antes, a ação e o item secretos de uma ficha de NPC do Mestre chegavam a todos os jogadores. A condição de um token da camada do Mestre ("Envenenado") também deixa de ir aos jogadores.
- Privacidade: com mais de uma conta no mesmo aparelho, as mensagens diretas passam a ser de cada conta. Antes, ao trocar de conta, a conta nova via e podia responder as conversas da outra, e o backup por e-mail levava as mensagens de todas as contas do aparelho. Agora a lista, a conversa e o backup mostram só as da conta ativa; o "lido até" e a mensagem de boas-vindas também são de cada conta. Conversas antigas, guardadas antes de terem dono: com uma só conta no aparelho, são dela; num aparelho com várias contas, as que citam uma conta só vão para ela, e as conversas antigas sem dono identificável (por exemplo, as enviadas ou recebidas pelo endereço da carteira) ficam guardadas e ocultas para todas as contas, sem apagar.
- Mesa (privacidade): a nota só do Mestre deixa de ir inteira aos jogadores quando é editada ao vivo (título, texto público, desenho e etiquetas chegavam, e ficavam guardados no aparelho deles); a nota privada de outro jogador vai sem o desenho; e o que a Mesa manda ao jogador passa a ser uma lista de tipos permitidos: um tipo de operação sem filtro nem permissão (hoje ou no futuro) faz o jogador pedir um novo resumo da campanha, que já é filtrado, em vez de receber o conteúdo cru.
- Privacidade: "Apagar chaves deste navegador" passa a apagar também o banco da Mesa (campanhas, notas e rolagens secretas do Mestre, fichas e mapas), que ficava no aparelho depois da limpeza; o aviso da confirmação diz isso. A Mesa solta a conexão com o banco quando o navegador pede para apagá-lo, para a limpeza não ficar presa na própria Mesa. Um teste varre o código e reprova qualquer banco novo que não entre na limpeza.
- Telas raras: Status, Voxpédia e ajuda/teste passam a abrir pelo mesmo carregador de guardiões e dos assistentes. Sem conexão na primeira vez a tela mostra o aviso com "Tentar de novo" (em vez de ficar sem conteúdo), e a falha não fica guardada: a próxima abertura tenta de novo. Teste novo cobre as três telas e os mutantes que voltam ao carregamento solto morrem.
- Layout: os pontos de quebra de largura de `style.css` (17) e de `agora.css` (26) passam de px para `em` (px/16), as duas folhas na mesma unidade; com a fonte padrão de 16 px nada muda, e com a fonte do navegador maior a quebra para o layout estreito vem antes, em vez de a página rolar de lado. O par estreito/largo usa `(max-width: 47.99em)` e `(min-width: 48em)` (e `68.74em`/`68.75em`), sem faixa de largura inteira em que nenhum dos dois valha, e sem a sintaxe de intervalo, que o Safari anterior ao 16.4 descarta. A regra do menu do filtro em `sv-agora.css` (`480px`, que entrou depois) também passa para `30em`, e o menu fica igual a 320 e 390 px. Ficam em px só a família 1023.98/1024 do Subversus (par com `dungeon-layout.css`) e as folhas `dungeon-layout.css`, `sv-ficha.css` e `sv-token-tray.css`, listadas num teste que reprova qualquer px novo.
- DM: a conversa aberta passa a acompanhar a fronteira da divisão em lista e conversa (`68.75em`) com a tela aberta: se a janela muda de largura, ou a fonte padrão do navegador muda, a divisão liga ou desliga na hora, sem esperar a próxima navegação, e o texto que estava sendo digitado fica, o foco volta ao campo com o cursor no mesmo lugar e a rolagem do histórico não salta (quem lia o topo continua no topo; quem estava no fim continua no fim). Com um envio em andamento, virar a janela e enviar de novo não duplica a mensagem: o botão Enviar da conversa nova nasce desabilitado e o segundo envio é barrado até o primeiro terminar (com sucesso ou erro). A assinatura não se acumula a cada montagem e sai ao trocar de rota.
- Acessibilidade: na Rede, os links de participação e o rótulo do checkbox "Conectar diretamente a outros aparelhos" passam a ter 24 px de área de toque, sem mudar o desenho; o checkbox fica dentro do rótulo.
- Mesa: os avisos ("Ficha salva", "Link copiado" e afins) passam a ser anunciados por uma região viva fixa, que não é recriada a cada redesenho: o leitor de tela ouve cada aviso uma vez, em vez de repetir a cada clique ou não dizer nada. O aviso pendente é zerado depois de anunciado, e o mesmo texto repetido de propósito é anunciado de novo. O texto continua visível na tela como antes (o `<p>` só deixa de ser região viva).
- Ficha: apertar Enter no campo de novo item da mochila com o nome vazio agora avisa "Digite o nome do item." logo abaixo do campo (o campo fica marcado como inválido e ligado ao aviso para o leitor de tela, e o foco continua nele) e apaga o aviso anterior, em vez de não fazer nada e deixar na tela o "Item … adicionado" da vez passada. O aviso some quando a pessoa digita ou envia com nome. Nenhum item é incluído.
- Ficha (defesa da função, sem mudança visível: o formulário de item já barrava o campo vazio): `mutateSheetInventory` chamada direto para incluir um item sem nome deixa de inventar o nome "item" no aviso e cai em "Mochila atualizada.", como na remoção sem nome; com nome, o aviso cita o nome sem os espaços das pontas. Testes: `tests/aviso-add-sem-rotulo.test.js`.
- Acessibilidade (Subversus): na Ficha, ao remover uma ação (×) ou um item da mochila (Remover) o foco passa ao botão do vizinho seguinte (ou ao anterior, se era o último; ou ao título da seção, se a lista esvaziou), em vez de se perder no corpo da página, e o aviso diz o que saiu ("Ação "Arco" removida.", "Item "Corda" removido."), no aviso da Ficha. Os títulos "Ataques e Habilidades" e "Mochila" aceitam foco por programa.
- Perfil e consulta Pix: sair da tela enquanto ela espera a rede não faz mais o perfil (ou o resultado do Pix) ser desenhado por cima da tela nova. E clicar em duas abas do perfil em sequência não deixa mais a aba antiga, se terminar por último, aparecer no lugar da nova: só o último pedido desenha.
- Compositor: "Postar & Ecoar" com a publicação demorando e a pessoa já em outra tela não abre mais a folha de ecoar por cima dela (a folha prende o foco). O post sai, e um aviso diz "Publicado. Para ecoar depois, toque em Compartilhar no post." (e o Desfazer continua nele); com a tela do compositor ainda aberta, a folha abre como antes.
- Acessibilidade: o Esc fecha as folhas de marcar pessoa na foto e de nota do perfil e devolve o foco a quem as abriu; no aviso de permanência, o Esc vale "só na malha desta vez" e nunca lembra a escolha.
- Denunciar: o Esc também fecha a etapa "Denúncia registrada" quando ela reaparece depois de um Esc durante o envio, e a pergunta "Descartar a denúncia?" passa a ser descrita pelo próprio texto (`aria-describedby`), para o leitor de tela ler a mensagem inteira.
- Acessibilidade: o Esc fecha os diálogos de Pix e de Denunciar, e o foco volta ao botão que os abriu: o ⋯ do menu, no caso do Denunciar. O Pix passa a ter `role="dialog"`, `aria-modal` e o título que o nomeia. No Denunciar, com texto nos detalhes, o Esc pergunta "Descartar a denúncia?" antes de fechar, a mesma regra do assistente de ficha; com a pergunta aberta, o Esc não faz nada. O Pix fecha direto: não há texto digitado a proteger. `engageModalHost` ganha a opção `onEscape`; sem ela, o Esc não faz nada no modal.
- Acessibilidade: a senha do backup no e-mail (Rede) e o campo de convite ou contato (Mensagens) ganham rótulo visível, em vez de só o texto de exemplo que some ao escrever.
- Tópico e busca de handle: sair da tela enquanto ela espera a rede não faz mais o desenho atrasado cobrir a tela nova. Antes, um tópico lento limpava e pintava por cima de onde você estava, e a busca de `@handle`, ao terminar, mandava você de volta para o perfil do dono mesmo depois de você ter ido para outra rota. Agora as duas conferem se a rota continua a mesma depois de cada espera.
- Acessibilidade (alvos de toque, WCAG 2.5.8): "Editar" e "Apagar" do post, "Algo errado aqui?" do rodapé e "Desfazer" do aviso de publicação passam a ter pelo menos 24 px de altura e de largura (antes 18 a 21 px). Só a área de toque cresce; o tamanho e a cor das letras não mudam.
- Compositor: publicar e sair da tela antes de a publicação terminar não redesenha mais a tela em que a pessoa está. Antes, o fim da publicação redesenhava a Ágora por cima de outra tela (com o endereço já em outro lugar), apagava o texto do compositor da tela nova, navegava à força na criação de tópico e puxava o foco para o gatilho do compositor. Agora, se a tela do compositor já saiu, o post continua publicado e o aviso aparece, e a tela de agora fica como está.
- Layout: o JS passa a consultar as fronteiras de largura em `em`, as mesmas do CSS (`client/js/breakpoints.js`): o botão da barra lateral (`48em`) e o painel da DM ao lado da lista (`68.75em`). Com a fonte padrão do navegador em 20 px, o CSS já mudava de layout aos 960 px e aos 1375 px, mas o JS mudava aos 768 px e aos 1100 px; entre os dois, a DM montava o painel dividido onde o CSS ainda mostrava o layout de tablet, e no shell a lógica do botão da barra lateral (recolher, em vez de abrir a gaveta) divergia do CSS, embora o botão fique oculto abaixo de `48em` e a diferença não aparecesse na tela. Com 16 px nada muda. Um teste reprova consultas de largura em px em qualquer texto do JS e prende cada constante ao seu par nas folhas.
- Layout: os pontos de quebra de largura de `style.css` (17) e de `agora.css` (26) passam de px para `em` (px/16), as duas folhas na mesma unidade; com a fonte padrão de 16 px nada muda, e com a fonte do navegador maior a quebra para o layout estreito vem antes, em vez de a página rolar de lado. O par estreito/largo usa `(max-width: 47.99em)` e `(min-width: 48em)` (e `68.74em`/`68.75em`), sem faixa de largura inteira em que nenhum dos dois valha, e sem a sintaxe de intervalo, que o Safari anterior ao 16.4 descarta. Ficam em px só a família 1023.98/1024 do Subversus (par com `dungeon-layout.css`) e as folhas `dungeon-layout.css`, `sv-ficha.css` e `sv-token-tray.css`, listadas num teste que reprova qualquer px novo.
- Mensagens: quem reage numa conversa e vai ao feed (ou a outra conversa) enquanto a cifra ou a rede ainda correm não tem mais a conversa velha repintada por cima da tela nova; a conversa só é desenhada se a rota ainda for a dela, depois de cada espera. Testes em 	ests/dm-conversa-rota-antes-de-pintar.test.js.
- Ficha: o erro de "Adicionar ação" ("Informe nome e fórmula da ação", fórmula de rolagem ou de dano inválida) agora aparece logo abaixo do formulário, com os campos inválidos marcados para o leitor de tela, e some quando você digita ou envia a ação certa. Antes ia para o banner de rolagem, no topo da Ficha, mais de mil pixels acima da aba Habilidades a 390 px, e você não via nada. Os erros de rolagem seguem no banner, perto dos botões de rolar; o do Dado de Vida (o botão fica desabilitado sem dado) e o do assistente de nível (abre no topo, perto do banner) não mudam. Se o botão "Adicionar ação" está no fim da tela, a tela rola o mínimo para o erro aparecer inteiro, acima da barra de baixo do celular e da faixa de conta local, sem rolar a mais quando o erro já está à vista com a faixa.
- Ficha: o erro de "Adicionar ação" ("Informe nome e fórmula da ação", fórmula de rolagem ou de dano inválida) agora aparece logo abaixo do formulário, com os campos inválidos marcados para o leitor de tela, e some quando você digita ou envia a ação certa. Antes ia para o banner de rolagem, no topo da Ficha, mais de mil pixels acima da aba Habilidades a 390 px, e você não via nada. Os erros de rolagem seguem no banner, perto dos botões de rolar; o do Dado de Vida (o botão fica desabilitado sem dado) e o do assistente de nível (abre no topo, perto do banner) não mudam. Se o botão "Adicionar ação" está no fim da tela, a tela rola o mínimo para o erro aparecer inteiro, acima da barra de baixo do celular e da faixa de conta local.
- Mapa da mesa: foto de celular tirada de pé (JPEG com a marca de rotação EXIF 5 a 8) deixa de sair deitada ou esticada no mapa importado: o tamanho guardado passa a ser o da imagem já girada, também quando há outros metadados (como XMP de foto editada) depois do EXIF.
- Acessibilidade: ao abrir a denúncia e o apontamento, o foco entra no modal (no primeiro campo ou botão) em vez de ficar no botão de trás; ao fechar, volta a quem abriu. A entrada, a gaveta de identidade e a folha ⋯ não mudam.
- Acessibilidade: no tema claro, o texto "0/7 conquistados" do Perfil (e qualquer texto terciário) passa de 2,8:1 para mais de 4,5:1 de contraste, e a dica "Alterações valem já" ganha contorno visível ao receber o foco pelo teclado.
- Telas raras sem conexão: se "Tentar de novo" falhar outra vez, o aviso passa a oferecer também "Recarregar a página", porque o navegador guarda a falha de rede e a mesma tela não é pedida de novo até a página recarregar. A primeira falha continua só com "Tentar de novo".
- Modais Pix e Denunciar: fechar o Pix pelo ✕ devolve o foco ao botão que o abriu, e o Denunciar aberto pelo menu ⋯ leva o foco para dentro do diálogo e, ao fechar, de volta ao ⋯, em vez de deixá-lo no início da página. Usa o preso de foco e o hospedeiro de modal que já existiam.
- Tópico e posts a 320 px: a barra de ações (curtir, comentar, repostar, compartilhar, salvar e o ⋯) quebra em duas linhas quando não cabe no cartão, em vez de alargar a página e fazer a tela rolar de lado. Nenhuma ação some; a 390 px nada muda.
- Ágora: a home não desenha mais depois de você já ter ido para outra tela. Com rede lenta ela esperava os gateways e, ao voltar, pintava o feed e o cartão "Não deu para carregar o feed agora." por cima do que estivesse na tela, por exemplo o aviso "Esta tela precisa de conexão na primeira vez" de uma tela que falhou ao carregar (como Guardiões). Agora a home confere se a rota ainda é a dela antes de montar o casco, o feed e o desenho de emergência.
- Perfil: uma aba que o perfil não mostra (`?tab=lixo`, Salvos no perfil de outra pessoa, Sobre quando a barra não tem Sobre) agora cai em Publicações, que fica marcada (`active` e `aria-current="page"`, só ela) com o conteúdo de Publicações. Antes a barra ficava sem aba marcada e `?tab=lixo` mostrava o conteúdo de Sobre; o mesmo valia na troca de aba sem remontar a tela. Os avisos de Sobre ("Nenhum post favoritado…" em `?tab=starred`, "Nenhuma comunidade…" em `?tab=communities`) ficam como estavam, também na troca de aba: o carregamento dos dados recebe a aba pedida, e a aba que vale só decide a marca e o conteúdo.
- Layout: os pontos de quebra de largura de `style.css` (17) e de `agora.css` (26) passam de px para `em` (px/16), as duas folhas na mesma unidade; com a fonte padrão de 16 px nada muda, e com a fonte do navegador maior a quebra para o layout estreito vem antes, em vez de a página rolar de lado. O par estreito/largo usa `(max-width: 47.99em)` e `(min-width: 48em)` (e `68.74em`/`68.75em`), sem faixa de largura inteira em que nenhum dos dois valha, e sem a sintaxe de intervalo, que o Safari anterior ao 16.4 descarta. A família 1023.98/1024 passa a `(max-width: 63.99em)`/`(min-width: 64em)`, os dois lados juntos: a primeira query de `agora.css` é a da página de verbetes da Voxpedia (coluna lateral de 260 px), e as outras 4 de `agora.css` e as 4 de `dungeon-layout.css` são da Mesa, da ficha e da doca do celular do Subversus; com a fonte padrão de 16 px a fronteira segue em 1024 px, e com 20 px ela vai para 1280 px, como no resto do app. A regra do menu do filtro em `sv-agora.css` (`480px`, que entrou depois) também passa para `30em`, e o menu fica igual a 320 e 390 px. A ficha estreita (`sv-ficha.css`, 22,5em = 360 px com a fonte padrão) e a bandeja de tokens (`sv-token-tray.css`, 48em = 768 px) também passam a `em`: nenhuma folha tem mais ponto de quebra em px, e um teste reprova qualquer px novo.
- Mesa (privacidade): com o chip "Só para o Mestre" ligado, o ataque e o dano de uma ação, a rolagem rápida e a fórmula livre saíam públicos e ainda gastavam o chip (só os testes de atributo e perícia o liam), então a pessoa armava o secreto e a mesa via a rolagem. Agora toda rolagem que consome o chip sai só para o autor e o Mestre, o ataque e o dano juntos; `/roll` explícito também vira secreto e `/blind` continua cego. Uma fórmula inválida não gasta o chip, e a rolagem secreta não passa pela mesa de fair-play (que é pública). Nos painéis do HUD, onde o chip não aparece, ele continua ignorado. A dica do chip diz que vale para a próxima rolagem.
- Layout: os pontos de quebra de largura de `style.css` (17) e de `agora.css` (26) passam de px para `em` (px/16), as duas folhas na mesma unidade; com a fonte padrão de 16 px nada muda, e com a fonte do navegador maior a quebra para o layout estreito vem antes, em vez de a página rolar de lado. O par estreito/largo usa `(max-width: 47.99em)` e `(min-width: 48em)` (e `68.74em`/`68.75em`), sem faixa de largura inteira em que nenhum dos dois valha, e sem a sintaxe de intervalo, que o Safari anterior ao 16.4 descarta. A família 1023.98/1024 passa a `(max-width: 63.99em)`/`(min-width: 64em)`, os dois lados juntos: a primeira query de `agora.css` é a da página de verbetes da Voxpedia (coluna lateral de 260 px), e as outras 4 de `agora.css` e as 4 de `dungeon-layout.css` são da Mesa, da ficha e da doca do celular do Subversus; com a fonte padrão de 16 px a fronteira segue em 1024 px, e com 20 px ela vai para 1280 px, como no resto do app. A regra do menu do filtro em `sv-agora.css` (`480px`, que entrou depois) também passa para `30em`, e o menu fica igual a 320 e 390 px. Ficam em px só `sv-ficha.css` e `sv-token-tray.css`, listadas num teste que reprova qualquer px novo.
- Compositor (privacidade): corrige uma foto e uma marcação de pessoa publicadas sem a pessoa ver. Quem anexava uma foto (ou áudio, ou vídeo) e marcava alguém no compositor da Ágora, da criação de tópico ou do perfil e saía da tela sem publicar encontrava, ao voltar, um compositor sem prévia e sem marcas, mas o anexo e a marcação continuavam guardados: o botão Publicar habilitava com o texto vazio, e um post de só texto, em outra comunidade, saía com a foto e com a pessoa marcada. Agora o anexo é do compositor da tela em que foi feito: o compositor novo começa vazio, a publicação leva só o anexo da tela que publicou, e uma publicação que termina depois de a tela ser trocada não mexe no compositor novo. A trava de "publicando" também passou a ser de cada tela, e iniciar uma gravação de voz limpa só os anexos da própria tela.
- Acessibilidade: a aba ativa do perfil (Publicações, Amizades, Voxels, Salvos, Sobre) passa a anunciar `aria-current="page"`, na primeira montagem e na troca de aba sem remontar a tela; antes só a cor e a classe marcavam a aba, e o leitor de tela não sabia em que seção estava. Seguidores acende Amizades, como antes. Cinco testes cobrem a marcação (três) e a troca de aba (dois, também Seguidores → Amizades e Comunidades → Sobre).
- Contas vinculadas: nas telas estreitas o botão "Conectar" desce para a linha de baixo e "Não conectado" quebra em vez de ser cortado com reticências; o ponto de quebra é em `em` (22,5 em, 360 px na fonte padrão) e acompanha a fonte do usuário.
- Mesa: com o token parado (na borda do mapa, ou a mesma seta de novo), o aviso repetido agora é relido pelo leitor de tela: a região viva alterna um espaço sem quebra no fim, que não é falado. Testes do fluxo PV → seta → redesenho em `tests/hud-live-anuncio-repetido.test.js`.
- Editar ficha: depois de um Salvar recusado por erro de validação, ou de um `.voxchar` recusado, o foco vai para o resumo dos erros, em vez de cair no início da página. O resumo é um grupo nomeado e descrito (não mais `role="alert"`), para o leitor falar uma vez só.
- Editar ficha: depois de um Salvar aceito o foco volta ao botão Salvar, em vez de cair no início da página, e o aviso passa a dizer "Ficha salva" na região de status que a tela já tem.
- Fairplay (laboratório): quem teve a entrada recusada vê o botão "Tentar de novo" ao lado do aviso; o pedido segue recusado enquanto o Mestre não mudar de ideia
- Acessibilidade: o nome acessível de cada célula da mochila passa a começar pelo texto que ela mostra, com a quantidade ("Corda ×3, equipar"), em vez de "Equipar Corda, 3 na mochila", que não trazia o texto visível; quem comanda por voz ("clicar Corda ×3") agora acerta o botão (WCAG 2.5.3). O `title` repete o mesmo texto.
- Acessibilidade (Subversus): na mochila, depois de Equipar, Desequipar ou Favoritar o foco volta ao mesmo botão, e não ao item do "Equipado" ou da grade nem ao primeiro Favoritar da tela; se o botão some no redesenho (a célula da grade ao equipar, o item do "Equipado" ao desequipar), o foco vai ao mesmo item em outra zona, e não ao início da página; o item do "Equipado" passa a se chamar "<item>, desequipar" (o nome visível primeiro).
- Acessibilidade (Subversus): na mochila, Equipar/Desequipar e Favoritar/Tirar dos favoritos dizem o estado uma vez só, pelo nome ("Desequipar Espada" quando está equipada); some o `aria-pressed` que repetia a informação.
- Acessibilidade (Subversus): "Abrir Campanha"/"Recarregar" e "Equipar"/"Desequipar"/"Favoritar"/"Tirar dos favoritos" também dizem a que campanha ou item se referem no nome acessível, com o texto visível no começo.
- Acessibilidade (Subversus): os botões repetidos numa lista dizem a que item se referem no nome acessível ("Excluir Vila Nova", "Remover Espada longa", "Revelar Goblin", "Adicionar ao mapa: Lyra"); o texto visível continua no começo do nome.
- Acessibilidade: na conversa aberta das mensagens, o 📷 recebe foco pelo teclado, os campos de mensagem e de convite ganham nome próprio, a conversa é marcada como registro de mensagens (`role="log"`), a reação diz se está marcada (`aria-pressed`) e, depois de reagir, o foco volta à mesma reação (se a conversa continua aberta) em vez de cair no início da página.
- Mesa (privacidade): uma nota privada de um jogador deixa de chegar aos outros jogadores. Cada jogador recebe só as notas compartilhadas e as próprias privadas, no snapshot e nas operações em tempo real; o Mestre segue vendo tudo o que a regra permite. O dono da nota passa a ser gravado pelo autor da operação, nunca pelo conteúdo dela. Nota privada sem dono gravado fica só com o Mestre.

## [2026-11-29] — SW `v7.175-a11y-foco-guardiao` (corte `develop → main`)

*Acessibilidade (foco, teclado, leitor de tela e reflow), Mesa e Ficha, correção de privacidade no rascunho das conversas (DM), telas de rede sob demanda e as duas primeiras fatias do Guardião na Tomada (ainda sem tela).*

- Dieta do shell, 6º corte lazy (`PM-01`, [#690](https://github.com/yurikayel/vox/pull/690)): as telas de rede (`#/settings/network` e vizinhas) são carregadas sob demanda.
- Guardião na Tomada (`REV-15`, F1 e F2, [#819](https://github.com/yurikayel/vox/pull/819) e [#821](https://github.com/yurikayel/vox/pull/821)): controlador do bloqueio de tela (Wake Lock) e a decisão de quando o aparelho pode repassar (Wi-Fi e tomada confirmados quando o navegador não diz, teto de 500 MB). Os módulos ainda não têm tela e ficam fora do precache; a spec registra as decisões do mantenedor de 29/11.
- DM (privacidade): corrige um vazamento de anexo entre conversas. O rascunho (resposta citada, cartão de contexto e foto) era um só para o app inteiro: a foto, a resposta ou o cartão anexados na conversa com A saíam na mensagem enviada na conversa com B (com o envio de A pendente, ou só anexados e não enviados), e a tela de B não mostrava nada anexado. Agora o rascunho é por conversa: cada mensagem leva só o da conversa em que você está, o cartão que chega pelo endereço fica na conversa aberta, ao voltar para uma conversa as barras de resposta e de foto dela reaparecem, e quando o envio de uma conversa termina a tela só é redesenhada se ela ainda é a que está aberta.
- Faixa "Esta conta só existe neste navegador…": ela deixa de cobrir o fim das telas e o campo focado no celular. O conteúdo passa a reservar a altura dela no fim da página e o campo focado rola para ficar acima da faixa; "Agora não" devolve o espaço. A faixa continua sem se esconder sozinha, porque avisa de perda de dados.
- Teclado: nos diálogos com um bloco "Mais ..." (`details`) fechado, o Tab para no título do bloco e volta ao primeiro controle em vez de sair do diálogo; o conteúdo escondido do bloco fechado deixa de contar como controle.
- Comunidades: os estados vazios (sem posts, avisos, ofertas, propostas, assembleias, busca sem resultado e "fixados" sem pauta) usam o cartão de estado, com `role="status"`; o "Criar o primeiro post" passa a ser o link do cartão.
- Mesa: rolar um pedido de teste não desliga mais o chip "Só para o Mestre" que o jogador armou para o próximo teste dele; a visibilidade da rolagem do pedido segue o pedido.
- Ficha: depois do × de remover uma ação em Ataques e Habilidades o foco vai para o título do painel, em vez de cair no início da página.
- Menu ⋯ do post (feed e post aberto): Esc fecha o menu e o foco volta ao botão ⋯; o item de Pix passa a ter papel de item de menu.
- Acessibilidade: no compositor, os filtros Lo-Fi (Padrão, Xerox, VHS, Risógrafo) e as proporções da imagem (Original, 16:9…) dizem qual está escolhido (`aria-pressed`), cada grupo com nome.

- Mesa: com o Fairplay (laboratório) ligado, o painel Rolagens do Escudo do Mestre ganha a coluna "Conferida", com o mesmo selo da Crônica em cada rolagem verificável. Sem a flag, nada muda.
- Mesa: o 1º quadro já mostra o papel salvo ("Jogador" na Mesa sem preferências); antes nascia "Mestre" e só virava "Jogador" quando a leitura do cofre redesenhava, e um clique nessa janela não mudava o texto. O E2E da Mesa espera a tela ligada e confere a visão-alvo depois do clique.
- Compositor: a 320 px o rodapé aberto (ferramentas, contador, Ecoar e Postar) quebra de linha em vez de rolar a página de lado, também com a fonte do navegador aumentada (ponto de quebra em `em`); nenhuma ação some e os botões mantêm 44 px.
- Acessibilidade: os botões de escolher arquivo (foto, áudio e vídeo do compositor, "Restaurar de um arquivo", "Importar Regras" e as duas fotos de comunidade) passam a receber foco pelo teclado; o campo deixa de ser `hidden`/`display:none` e o botão mostra o contorno de foco.
- Acessibilidade: curtir, estrela e salvar passam a dizer se estão ligados (`aria-pressed`, e `aria-checked` na estrela do menu "mais", que agora é `menuitemcheckbox`) no feed, no post aberto e no cartão de imagem; o valor troca no clique.
- Ficha: no assistente de criar ficha e em "Editar ficha", o campo recusado passa a sair com `aria-invalid="true"` e `aria-describedby` apontando para a mensagem da lista de avisos (leitor de tela diz qual campo tem erro e por quê). Os campos do sistema (Deslocamento, salvaguardas, especialização) e o seletor de sistema ficam para depois.
- Spec e changelog: a folha do HUD no celular (até 75% da altura, presa ao rodapé) pode cobrir a barra de painéis e fecha por "Fechar" ou Esc; no computador o painel abre para cima da barra e não a cobre. Corrige a linha do HUD da v7.172, que prometia que o painel nunca cobre a barra
- Subversus: sem handouts, sem ações clicáveis e sem movimentações, a tela mostra o cartão de estado vazio (com `role="status"`) no lugar de um parágrafo cinza solto.
- Layout: as abas do perfil (Publicações, Amizades, Voxels, Salvos, Sobre) passam para a linha de baixo quando não cabem, em vez de alargar a página; com a fonte do navegador em 20 px, a 320 px a barra passava da tela em 35 px. Com a fonte padrão nada muda.
- Mesa: um clique em ação que grava (copiar convite, mudar o grid, rolar, mexer na mochila) redesenhava a tela duas vezes, na hora e de novo ao assentar; agora o desenho da hora vai para o próximo quadro e é cancelado se a gravação assentar antes dele: gravação de até um quadro sai com 1 desenho, e gravação mais longa mostra o resultado no próximo quadro e desenha o estado final ao assentar. A rejeição da gravação também passou a ter teste. Testes em `tests/mesa-um-redesenho-por-clique.test.js`.
- Acessibilidade: o Esc fecha os modais de apontamento e de denúncia e devolve o foco ao botão que os abriu.
- Teclado: a gaveta de identidade prende o foco enquanto está aberta (Tab e Shift+Tab circulam dentro dela, sem passar por links escondidos), o Esc fecha com o foco onde estiver e o foco volta ao botão que abriu.
- Teclado: a folha "Espalhe esta pauta" prende o foco enquanto está aberta (Tab e Shift+Tab circulam dentro dela, sem sair para a página atrás).
- Acessibilidade: ao fechar a folha "Espalhe esta pauta" (Esc, Cancelar ou toque fora), o foco volta ao botão que a abriu, e não mais ao início da página.
- Ficha: o pacote de sistema da 5e passa a se chamar `5e` ("5e (SRD 5.2)" no seletor), com aviso de não afiliação; o id antigo deixa de existir (nenhuma ficha o usava). Sai a imagem órfã da cantina e a entrada dela no manifesto. A atribuição CC-BY do SRD 5.2 segue igual.
- Docs: ROADMAP ganha `SUB-21` a `SUB-28` na frente do Subversus (perícias clicáveis, rolagem só para o Mestre, painel de rolagens, pedir teste, inventário em grade, bandeja de tokens, importar por cima e ping), com prioridade Must/Should/Could/Won't e dependências.

## [2026-11-26] — SW `v7.174-mesa-rede-aperto` (corte `develop → main`)

*Correções na Mesa pela rede (laboratório), na malha social, no relay e no pacote Tormenta20.*

- Malha: o anúncio da chave de DM passa a levar uma prova assinada pela conta ([#639](https://github.com/yurikayel/vox/pull/639))
- Relay: o registro de endereço respeita a conexão viva do peer ([#640](https://github.com/yurikayel/vox/pull/640))
- Tormenta20: a Iniciativa vem da perícia e o painel Editar não mostra Dado de Vida nem Deslocamento quando o pacote não os declara ([#641](https://github.com/yurikayel/vox/pull/641))
- Mesa pela rede (laboratório): Mestre e jogador provam a posse da chave da mesa ao abrir o canal ([#642](https://github.com/yurikayel/vox/pull/642))
- Ficha: o seletor de sistema mostra o aviso de não afiliação de cada pacote, Tormenta20 e GURPS ([#643](https://github.com/yurikayel/vox/pull/643))
- Docs: ROADMAP de 26/11 refeito — `REV-16` encerrado, `EXP-02`/`EXP-05` marcados, estado de `main`/`develop` e referências atualizados, e itens novos `SUB-19`, `SUB-20`, `PM-116`…`PM-118` e a regra da nightly verde antes do corte.
- Processo: orquestração passa a "ler é livre, escrever pede caneta" — leitura, análise e revisão em paralelo; no máximo 3 agentes escrevendo no repositório, com mutex de arquivos, arquivos quentes com um portador, merge serial e no máximo 2 execuções pesadas ao mesmo tempo (AGENTS.md, metodo-agentes-mutex-e-revisor.md).

## [2026-11-26] — SW `v7.173-mesa-canvas-mobile` (corte `develop → main`)

*Correções pós-#628 para a nightly da `main`: canvas do mapa no celular e texto dos JSDoc da sinalização.*

- Mesa: no celular o mapa não estoura mais a largura da tela enquanto o layout da Mesa ainda carrega

## [2026-11-26] — SW `v7.172-subversus-sistemas` (corte `develop → main`)

*Subversus: pacotes T20 e GURPS 4e, derivados e HUD por sistema, reservas PM/PF, `.voxchar` com `pools_base`, mesa pela rede (laboratório), HUD completo e Fairplay (SUB-01 a SUB-11, SUB-17 e SUB-18).*

- HUD: no GURPS 4e a defesa mostrada é a Esquiva calculada (com o peso do inventário), no lugar da CA
- Ficha: na faixa da aba Jogar, as reservas de PM (Tormenta20) e PF (GURPS) ganham botões de gastar e recuperar 1 ponto e o campo "Definir máximo"; o gasto vai pelo livro-razão e nunca passa de 0 nem do máximo
- Ficha portátil: o `.voxchar` passa a levar o PV máximo e os máximos das reservas do sistema (PM do Tormenta20, PF do GURPS), inteiros de 0 a 9999 e só dos recursos do pacote; o atual, o livro-razão, o ouro e os espaços de magia continuam fora, e a importação avisa quando o arquivo não traz os máximos de um sistema com reservas (SUB-18, `format` segue 1)
- Ficha e HUD: entrada inválida no inventário (vazia ou que não é item) é ignorada em vez de derrubar o HUD e a faixa; o pacote de sistema passa a conferir `display.hud.defense`
- Ficha: reservas de PM (Tormenta20) e PF (GURPS) com máximo e atual na faixa de derivados, e indicador de PM no HUD do Tormenta20; o atual muda pelo livro-razão e nunca passa do máximo (campo de editar e botões de gastar ainda não). D&D inalterado.
- Ficha: no GURPS 4e a faixa mostra PV, PF, Esquiva, Deslocamento, Deslocamento Básico, Velocidade Básica e nível de Carga (com o peso do inventário), sem nenhum texto do livro (fatia 3 do SUB-17). D&D e Tormenta20 inalterados.
- Mesa pela rede (laboratório): com `vox.lab.mesa-rede` e o endereço do nó em `vox.lab.mesa-rede.url`, Mestre e jogador em aparelhos diferentes se conectam por WebRTC (sinalização só de oferta, resposta e ICE) e o Fairplay roda por cima; sem a flag ou se a rede não montar, a Mesa segue pela mesma origem. A tela mostra o estado da conexão. Corrigido o cancelamento do prazo de registro, que falhava no navegador. Testado com dois navegadores em loopback (SUB-08, fatias 2 e 3).
- Ficha: no Tormenta20 a faixa mostra Defesa, Iniciativa e Deslocamento (sem Proficiência, Percepção passiva, salvaguardas por atributo e testes contra a morte) e o HUD chama a defesa de "Defesa". D&D inalterado (fatia 2 do SUB-17).
- Ficha: o pacote de sistema passa a declarar o que a faixa de derivados e o rótulo da defesa no HUD mostram (`display`, validado com tetos e texto puro). O D&D 2024 declara exatamente o que mostrava, sem diferença visível; pacote sem `display` segue como antes (spec `derivados-por-sistema-v0`, fatia 1 do SUB-17).
- HUD da Mesa: os painéis em meia tela com conteúdo longo (mochila cheia, Crônica longa) agora cabem na tela, rolam por dentro e não cobrem a barra de painéis nem empurram o mapa: no computador abrem para cima da barra, no celular viram folha presa ao rodapé (até 75% da altura).
- Ficha: "Copiar link da ficha" (painel Editar, com confirmação) gera um link só de leitura `#/ficha/ver#voxchar=…` com a ficha-base comprimida (até cerca de 8 KB; acima disso, só arquivo). Quem abre vê a ficha sem gravar nada, com o aviso de que o conteúdo veio de um link, e pode "Usar como modelo" (ficha nova, estado de jogo no padrão) ou baixar o `.voxchar`. Não há revogação do link.
- HUD da Mesa: usar um consumível do cinto passa a mandar um delta relativo (`adjust_qty`, inteiro de −99 a 99, quantidade nunca negativa), então dois cliques rápidos gastam dois e não um quando a resposta da rede demora.
- Ficha: novo sistema "Tormenta20 (estrutura)" no seletor, com 6 atributos, 29 perícias básicas, PV, PM e Defesa; sem nenhum texto do livro. A tela de derivados ainda é a do D&D (spec `pacote-t20-v0`).
- Ficha: novo sistema "GURPS 4e (matemática)" no seletor, com ST, DX, IQ, HT, PV e PF, secundários, níveis de carga e o teste 3d6 sob NH em funções puras; sem nenhum texto do livro. A tela de derivados ainda é a do D&D (spec `pacote-gurps4e-v0`).
- HUD da Mesa: cinco painéis em meia tela sobre o mapa (Ficha, Itens, Habilidades, Mapa e Crônica), abertos pelos botões da barra ou pelas teclas C, I, S, M e R (só com o foco na área do mapa e fora de campo de texto; sem ficha, Ficha, Itens e Habilidades ficam desabilitados). Não é janela modal: o mapa segue visível, Esc fecha, o foco entra no painel e volta ao botão que o abriu; no celular o painel ocupa a tela. Tab continua navegando o foco e não é atalho.
- HUD da Mesa: cinto de 4 consumíveis (itens com a tag `consumivel`; clicar gasta 1), indicador de magia no rótulo do sistema (só com espaços de magia), favoritos (até 6, marcados em "Favoritar" na mochila) que ocupam as vagas de atalhos, e o PV próprio passa a ser anunciado por uma região viva fixa. Painéis em meia tela ficam para o próximo PR.
- Ficha: criar ou salvar ficha como jogador não troca mais a ficha ativa da mesa, que é decisão do Mestre; o jogador remoto continua vendo a própria ficha. Para o Mestre e no modo local nada muda.
- HUD da Mesa: abaixo do mapa aparecem o retrato (iniciais e cor do token), nome, PV, CA e condições da ficha própria (até 4, com "+N"), os retratos do grupo com PV e, no celular, a linha "Nome · PV · CA". De outras pessoas só aparece o que a projeção do jogador entrega (PV em número ou rótulo de estado, conforme o modo do token).
- Fairplay (laboratório): o compromisso da rolagem passa a ser `sha256-bound-v1`, amarrado ao `rollId` e ao `peerId`; reaproveitar o compromisso em outra rolagem ou por outro par, ou mandar `alg` ausente ou desconhecido, é recusado (`rpg-crypto-table.js`, `vtt-fairplay-roll.js`, `vtt-fairplay-log.js`, ADR-040 §2.3a).
- Ficha: botão "Nova ficha" abre o assistente com três entradas: Rápido (só o nome, o resto nos padrões), Guiado (7 passos, com equipamento em memória e resumo) e Importar (`.voxchar`). Nada é gravado antes do resumo, e sair pede confirmação (Esc inclusive); nome, classe e ancestralidade vão até 60 caracteres e o Dado de Vida de d4 a d12. Módulos carregados sob demanda, fora do precache.
- Fairplay (laboratório): o Mestre aprova ou recusa quem pede para entrar; o jogador vê "Aguardando aprovação do Mestre", "Entrada recusada" ou o aviso de que não deu para falar com o Mestre, com a opção de tentar de novo.
- Ficha: exportar a ficha-base para um arquivo `.voxchar` e importar um `.voxchar` como ficha nova, no painel Editar; o arquivo não leva identidade, PV atual, condições nem notas do Mestre, e a importação recusa arquivo grande, malformado ou com número fora da faixa, com o motivo (`voxchar.js`, `voxchar-check.js`, `tests/subversus-voxchar.test.js`, spec `docs/specs/voxchar-v0.md`).
- Testes: 10 esperas fixas (lead-tab, círculos da sidebar, aviso consultivo, explode) viram `waitUntil`; a catraca de `tests/sem-esperas-fixas.test.js` desce de 51 para 41. Sem mudança em código de produção.
- Testes (relay): o smoke de carga de sinalização desliga o modo debug do asyncio só nele (o debug instrumenta cada tarefa e mede o harness, não o servidor: 3,0-3,4 s → 0,6 s sozinho) e assere que segue desligado; limite de 5 s intacto. Sem mudança em código de produção.
- Testes: o envio do Dado de Vida pelo painel Editar (d10 grava, em branco mantém o d8 padrão, valor fora de d4–d12 é ignorado, ficha sem o campo não quebra) passa a ter teste próprio (`tests/subversus-ficha-dado-de-vida-envio.test.js`).
- Ficha: o Dado de Vida ganha campo no painel Editar (d4 a d12, inválido é ignorado) e a aba Jogar avisa que vale d8 até o jogador definir o seu; teste de que Exaustão 5 não é fatal (`system-rest.js`, `tests/subversus-ficha-dado-de-vida.test.js`).
- Ficha: o painel Editar deixa de ajustar valores em silêncio; nome vazio, CA fora de 1–40, atributo fora de 1–30 ou não inteiro , sistema desconhecido, Deslocamento fora de 0–200 ou em branco, salvaguarda desconhecida e especialização em perícia não treinada recusam o Salvar com o motivo de cada campo, mantendo o que foi digitado e sem gravar nada (`sheet-edit-validate.js`, `tests/subversus-ficha-edicao-validacao.test.js`).
- Ficha (D&D 2024): condições do SRD 5.2 como marcas (sem efeito automático), Exaustão em nível 0–6 com o efeito só informativo, Dados de Vida (dado digitado, um por nível) e descansos: o longo devolve PV, espaços de magia e todos os dados, baixa a Exaustão em 1 e zera os testes contra a morte; o curto só zera esses testes se os PV estão acima de 0, e cada Dado de Vida gasto cura dado + CON (`system-rest.js`, `dungeon-persistence-sheet-rest.js`, `screen-sheet-rest.js`).
- Mesa 2D: o token ligado a uma ficha mostra o retrato (avatar), os PV da ficha e o selo "Sua vez" na iniciativa; com o token selecionado, o alcance do Deslocamento aparece na grade e tocar no chão traça o caminho (sem considerar paredes). SW permanece `v7.171`.
- Diorama B2 (`vox.lab.diorama`): modo `1ª` Pessoa (olhos do token, sem cutaway, WASD), portais na lente (marcador, descrição e clique), volumes `box`/`cylinder`/`ramp` ligados no GL; núcleo sobe ao medido na catraca (43.635 B / 14.927 B gzip); nenhum arquivo novo em `SHELL_ASSETS`. SW permanece `v7.171`.
- Auditoria diária jurídica/técnica: `scripts/legal-compliance-audit.mjs` (LEG-01..05) + testes; workflow `nightly-audit.yml` (cron 03h BRT) com supply-chain, SAST/Semgrep, `validate`+knip informativo, E2E Playwright e alerta por issue `auditoria-diaria`.
- Limpeza de tip: removido radar de ecossistema aposentado; prosa de docs/CHANGELOG/LESSONS/POSITIONING/specs da Mesa neutralizada (sem nomes de referência de mercado); SW permanece `v7.171`.
- Governança/CI (PTL): `CODEOWNERS` com paths exatos de `device-merge.js` e `vtt-fairplay-*.js`; `npm run validate` alinha a `lint:all` + `shell-budget-check` + `secrets-audit`; ROADMAP/HARDENING/método de agentes com teto **2**; documentado alias `client/revolução/`; metadata SW `v7.171`.
- Relay: respostas 500 passam a ser genéricas (`{"error":"internal_error"}`) com detalhe só no log; `os.utime` no cache deixa de contar falha de permissão como integridade (TOCTOU `FileNotFoundError` segue contando).
- Convergência multi-aparelho (`device-merge`): timestamp efetivo usa `Math.max` entre campos de data (não `editedAt ?? deletedAt`), evitando ressuscitar contato/comunidade/lista quando o tombstone tem `deletedAt` maior que o `editedAt` antigo; SW `vox-pwa-v7.171-device-merge-tombstone`; import único em `passphrase-vault.js`.
- Limpeza de assets e scripts auxiliares: removidos do tip arquivos de referência de interface e scripts de coleta auxiliares; guia Stitch reduzido a capturas `dungeon-ui-2026-11-20__*`; crédito SRD 5.2 (CC-BY-4.0) registrado em `docs/legal/licenca-e-contribuicoes.md`.
- Ficha (D&D 2024): salvaguardas treinadas, especialização (só em perícia treinada) e Deslocamento editáveis no painel Editar; lista de salvaguardas e Deslocamento em metros na aba Jogar; testes contra a morte com 0 PV (sucesso, falha, zerar); item da mochila ganha campo opcional Armadura (leve, média, pesada, escudo + CA digitada) e a CA do cabeçalho passa a vir da armadura equipada (sem armadura, a CA salva); itens antigos não mudam (`dungeon-persistence-sheet-system.js`, `screen-sheet-system-extras.js`, `tests/subversus-ficha-ca-saves.test.js`).
- Subversus (Zero-Spoiler): `FAIRPLAY_ADMIT` entra em `GM_ONLY_OPS`; o filtro de autoria recusa a admissão feita por jogador (antes só o reducer a ignorava).
- Subversus (Zero-Spoiler): o estado e os deltas enviados ao jogador filtram pela névoa tokens, portas, desenhos, gabaritos, portais, volumes e a iniciativa; remoções, trocas de andar, movimentos sob névoa e `FOG_SET` pedem novo snapshot; o Mestre segue completo. A regra fica em `isTokenRevealedByFog`/`isDoorRevealedByFog`, também usada pelo Diorama.
- Subversus (Fairplay, atrás de `vox.lab.fairplay`, sem mudança visível): o Mestre passa a aprovar a admissão (par pendente até `approveFairplayPeer`) e pode revogar (`FAIRPLAY_REVOKE`, op nova persistida); ops de par revogado são recusadas, readmitir exige novo `FAIRPLAY_ADMIT` de `lamport` maior, e o condutor só liga se `peerId` for o `routeId` do par. Com a flag desligada nada muda. A emenda está aceita (2026-11-25) na §3.1 do ADR-040 (`vtt-fairplay-log.js`, `vtt-sync.js`, `vtt-fairplay-wire.js`, `tests/subversus-fairplay-aprovacao.test.js`).
- Subversus (Fairplay, preparação, sem mudança visível): a admissão de quem entra na mesa (`FAIRPLAY_ADMIT`) é gravada no log mesmo com a flag `vox.lab.fairplay` desligada; o log guarda só as trocas de chave que alguma rolagem guardada ainda usa; as ops Fairplay do snapshot de quem entra respeitam um orçamento de 256 KiB (as rolagens mais antigas saem primeiro, as mais novas vão inteiras); e a refeitura do estado é testada por trabalho por op, não por tempo (`vtt-fairplay-log.js`, `tests/subversus-fairplay-reconstrucao.test.js`).
- Subversus (Ficha, pacote de sistema plugado): a aba Jogar mostra os números do personagem calculados pelo pacote (proficiência, CA base, iniciativa e percepção passiva, com os rótulos do sistema) e o painel Editar ganha o seletor de Sistema (hoje só D&D 2024). Fichas antigas são lidas pelo pacote sem gravar nada; salvar a edição passa a guardar `system` e as escolhas, e os números acompanham nível e atributos na hora. Os 4 módulos saem de `UNPLUGGED_MODULES` (`screen-sheet-derived.js`, `tests/subversus-ficha-sistema.test.js`).
- Subversus (Diorama, atrás de `vox.lab.diorama`): o canvas GL tem `aria-label` desde a criação, mesmo se os extras (gestos e picking) não carregarem; o teste que proíbe import estático de input/pick passa a pegar imports em várias linhas. A catraca do núcleo subiu de 41.842 B para 41.874 B de fonte (+32 B do rótulo); gzip 14.381 B.
- Subversus (Ficha, pacote de sistema, ficha-personagem-brainstorm §4): nasce o formato do pacote de sistema (atributos, testes, recursos e parâmetros de fórmula, validado) e o pacote `dnd5e-2024` (SRD 5.2 sob CC-BY-4.0, com a atribuição no pacote e no README; só nomes e matemática). Funções puras calculam modificador, proficiência, perícias, salvaguardas, CA base, iniciativa e percepção passiva sem gravar derivado; a Lyra legada migra para o pacote sem perder campo nenhum e a migração é idempotente. Sem mudança visível ainda (`client/js/dungeon/system-pack.js`, `system-pack-dnd5e-2024.js`, `system-derive.js`, `system-migrate.js`, `tests/subversus-pacote-de-sistema.test.js`).
- Subversus (Fairplay, atrás de `vox.lab.fairplay`): quem entra na mesa agora reenvia a chave de sessão quando o Mestre a recusa por ter assinado antes do snapshot; antes a chave se perdia e a rolagem verificada nunca fechava.
- Subversus (ficha em abas, spec da ficha §5.1/§5.2): a ficha ganha as abas Jogar / Habilidades / Itens / Sobre, duas colunas no desktop (cabeçalho, atributos e recursos à esquerda), "Mais usados" (ataques, depois perícias) e "Todos os testes" a partir das ações da ficha; usa só botões que o controlador já trata e a aba escolhida sobrevive ao redesenho (`client/js/dungeon/screen-sheet-tabs.js`, `screen-sheet.js`, `dungeon-dom-focus.js`, `client/css/dungeon-layout.css`, `tests/subversus-ficha-abas.test.js`).
- Subversus (Diorama, atrás de `vox.lab.diorama`): gestos (`diorama-input.js`) e picking (`diorama-pick.js`) deixam de ser importados de forma estática pelo núcleo e passam a carregar por `import()` dinâmico (`diorama-extras.js`) só ao escolher Isométrico ou 3D. Sem os extras a lente desenha, mas não tem gestos nem picking. O núcleo medido ficou em 41.823 B de fonte e 14.368 B de gzip, dentro da catraca (41.842 B e 14.334 B + folga). `diorama-layers.js` segue estático: geometria, GL e texturas dependem dele.
- Subversus (Mesa, aba Mapa): novo HUD rápido com até 6 atalhos tirados da ficha (as primeiras ações de ataque/perícia, Rolar d20, Mover e Abrir ficha).
- Subversus (Ficha, inventário em grade, ficha-personagem-brainstorm §5.4): a mochila vira uma grade 10×4 arrumada sozinha (maior área primeiro, desempate por altura e nome, da esquerda para a direita e de cima para baixo); o equipado fica à parte; a carga aparece contra o limite (15 lb por ponto de Força, regra do D&D) com o motivo por escrito, vermelha quando passa; o que não cabe é avisado. Itens aceitam `w`/`h` opcionais (fichas antigas seguem iguais; sem eles vale o tamanho padrão pelo nome). Usa só as ações `inv-equip`/`inv-remove` que já existiam. O campo de peso do formulário agora diz "libras (lb)", que é a unidade guardada (`client/js/dungeon/screen-sheet-inventory.js`, `vtt-inventory.js`, `tests/subversus-inventario-grade.test.js`).
- Subversus (Mesa): o layout desktop começa em 1024px (antes 960px na gaveta e 820px no dock/mobile), os controles da Mesa ganham alvo de toque de 44×44 em qualquer aparelho de toque (`pointer: coarse`) e não só em telas estreitas, e `prefers-reduced-motion` zera animações e transições dentro da Mesa (`client/css/dungeon-layout.css`; fronteira mobile alinhada em `agora.css`).
- Subversus (Diorama, atrás de `vox.lab.diorama`): a lente 3D passa a ligar de verdade ao escolher Isométrico ou 3D; antes o mapa lia o campo errado da sessão e a tela ficava sempre em 2D.
- Subversus (Diorama, atrás de `vox.lab.diorama`): a lente 3D narra a cena numa região `aria-live` visualmente oculta (tokens e portas visíveis; com token selecionado, distância e direção de cada um). O texto sai da mesma visão do jogador usada no desenho e no picking, então não cita token na névoa, token do Mestre nem porta secreta; no 2D a região fica vazia. `describeDioramaView` em `diorama-geom.js`.
- Subversus (Fairplay, admissão no log e estado que persiste): nova op `FAIRPLAY_ADMIT`, só do Mestre; o reducer só aceita `FAIRPLAY_KEY` de quem foi admitido (vale no replay, no backup e para quem entra tarde) e o Mestre admite quem entra na mesa antes de qualquer op dele. A campanha guarda as ops Fairplay assinadas (admissões, chaves vigentes e as 50 rolagens mais novas), então o estado não se perde quando o Mestre recarrega, e o snapshot refaz o estado do jogador de uma vez, em tempo linear (`client/js/dungeon/vtt-fairplay-log.js`, `vtt-sync.js`, `tests/subversus-fairplay-admit.test.js`, `tests/subversus-fairplay-persistencia.test.js`, `tests/subversus-fairplay-reconstrucao.test.js`, `tests/subversus-fairplay-entrada-tarde.test.js`). A admissão exige `lamport` menor que o da chave; o snapshot não leva mais o estado Fairplay pronto, só as ops (admissões e chaves nunca cortadas, 50 rolagens mais novas inteiras); o estado é refeito em tempo linear e igual ao ao vivo, inclusive após troca de chave; o backup importado descarta o estado Fairplay.
- Subversus (Mesa e ficha, spec §3.1 "fonte única de estado"): a faixa de status da mesa mostra PV e moedas da ficha ativa e "—" quando o dado não existe (antes caía em 24 PV e 50 moedas); novo `sheet-view-model.js` (PV, moedas, peso) e `lbToKg`/`totalCarriedKg` em `vtt-inventory.js`, que convertem libras em quilos de verdade. A troca em `screen-sheet.js` (que ainda rotula libras como kg) fica para o PR seguinte (`client/js/dungeon/sheet-view-model.js`, `tests/subversus-sheet-view-model.test.js`).
- Subversus (Diorama, atrás de `vox.lab.diorama`): o piso 3D mostra a imagem do mapa (reduzida a no máximo 2048×2048) e os standees mostram o avatar do token (atlas único de 64 px por avatar; sem avatar segue a cor). Chão e avatares usam a mesma névoa do jogador (fragmento descartado fora da área revelada), no máximo 3 chamadas de desenho por quadro, e as texturas são liberadas ao sair do 3D. Imagens vêm do armazenamento de blobs (`mapBlobHash`/`avatarBlobHash`), carregadas em segundo plano. Novo: `diorama-textures.js`.
- Subversus (Acampamento e Escudo, spec §3.1): o Acampamento mostra o **Grupo** (nome, classe, nível e PV de cada ficha da campanha) e os **Espólios** (o que cada personagem carrega); o Escudo do Mestre mostra as **Salvaguardas do grupo** em lote (modificador de cada atributo, sem proficiência, que a ficha ainda não guarda). Só renderização com dados já existentes, "—" quando falta dado (`client/js/dungeon/party-view-model.js`, `screen-party-panels.js`, `tests/subversus-grupo-salvaguardas.test.js`).
- Subversus (Fairplay, admissão no log e estado que persiste): nova op `FAIRPLAY_ADMIT`, só do Mestre; o reducer só aceita `FAIRPLAY_KEY` de quem foi admitido (vale no replay, no backup e para quem entra tarde) e o Mestre admite quem entra na mesa antes de qualquer op dele. A campanha guarda as ops Fairplay assinadas (admissões, chaves vigentes e as 200 rolagens mais novas), então o estado não se perde quando o Mestre recarrega, e o snapshot refaz o estado do jogador de uma vez, em tempo linear (`client/js/dungeon/vtt-fairplay-log.js`, `vtt-sync.js`, `tests/subversus-fairplay-admit.test.js`, `tests/subversus-fairplay-persistencia.test.js`).
- Subversus (Fairplay, admissão no log e estado que persiste): nova op `FAIRPLAY_ADMIT`, só do Mestre; o reducer só aceita `FAIRPLAY_KEY` de quem foi admitido (vale no replay, no backup e para quem entra tarde) e o Mestre admite quem entra na mesa antes de qualquer op dele. A campanha guarda as ops Fairplay assinadas (admissões, chaves vigentes e as 200 rolagens mais novas), então o estado não se perde quando o Mestre recarrega, e o snapshot refaz o estado do jogador de uma vez, em tempo linear (`client/js/dungeon/vtt-fairplay-log.js`, `vtt-sync.js`, `tests/subversus-fairplay-admit.test.js`, `tests/subversus-fairplay-persistencia.test.js`, `tests/subversus-fairplay-reconstrucao.test.js`). A admissão exige `lamport` menor que o da chave; o snapshot não leva mais o estado Fairplay pronto, só as ops (admissões e chaves nunca cortadas, 200 rolagens mais novas inteiras); o estado é refeito em tempo linear e igual ao ao vivo, inclusive após troca de chave; o backup importado descarta o estado Fairplay.
- Subversus (Fairplay na rolagem, P1/P2 do ADR-040): com `vox.lab.fairplay` ligada, condutor ativo e 2+ pares na mesa, a rolagem pública de um dado é aberta pela mesa e só entra na Crônica ao fechar, com `fairplay: {rollId, value}`; enquanto roda mostra "rolando com a mesa…", e a Crônica lista o motivo por pessoa (inclusive "segurada no caminho") e a contagem das que não fecharam. O selo "verificada pela mesa, sem você" ganhou classe e CSS. Sem a flag, sem condutor ou com um par só, a rolagem não muda (`client/js/dungeon/vtt-fairplay-roll-flow.js`, `dice-engine.js`, `tests/subversus-fairplay-rolagem.test.js`).
- Subversus (Diorama, atrás de `vox.lab.diorama`): gestos na lente 3D (`client/js/dungeon/diorama/diorama-input.js`). Botão direito/`Alt` orbita, botão esquerdo ou um dedo move o mapa, dois dedos dão zoom e giro, a roda dá zoom; o canvas 3D recebe foco e responde ao teclado (setas giram, `Shift`+setas movem, `+`/`-` zoom, `Home` reinicia). Arrasto não dispara o clique de seleção; vários eventos viram um único desenho por quadro. Câmera: `zoomCamera` e `panCamera` (limitado ao piso); no modo Iso a inclinação fica fixa.
- Subversus (ficha): textos em linguagem leiga, sem siglas de implementação (CRDT, OR-Set, Delta-Ledger, RRF, "Saldo Negativo"): "Ficha guardada neste aparelho", "Inventário compartilhado", "Proteção contra gasto além do saldo" e "Para conferir: como a ficha é guardada"; só textos (`screen-sheet.js`).
- Subversus (Fairplay, admissão e snapshot): o Mestre só aceita `FAIRPLAY_KEY` de par admitido na mesa (motivo `not_admitted`) e o jogador reconfere ao aplicar; o snapshot leva as ops Fairplay assinadas e o jogador refaz o estado a partir das que verificam, descartando o estado pronto; o selo "✓ Verificada" só aparece para quem participou da rolagem, senão mostra "verificada pela mesa, sem você" (`client/js/dungeon/vtt-sync.js`, `client/js/dungeon/vtt-fairplay-selo.js`).
- Subversus (Mesa 2D, spec §3 U7): no desktop o clique duplo do mouse alterna a porta e o clique simples só seleciona; no toque o toque simples continua abrindo. Jogador não interage com porta na névoa, e a permissão de abrir segue com o redutor (`canvas-input.js`).
- Subversus (Fairplay, endurecimento da sincronização): o jogador só aceita `SNAPSHOT_FILTERED` e `COMMIT_OP` vindos do Mestre e confere remetente e assinatura nas ops Fairplay; o Mestre recusa (`ts_out_of_range`) op Fairplay com relógio do autor fora de ±5 s; op recusada na chegada ao jogador pede novo snapshot em vez de sumir (`client/js/dungeon/vtt-sync.js`, `tests/subversus-fairplay-sync-endurecer.test.js`).
- Subversus (Diorama, atrás de `vox.lab.diorama`): a lente 3D ganha névoa de guerra (máscara `R8` de `floor.fog`, preto para o jogador e 50% para o Mestre), standees de tokens, portas abertas (baixas) e fechadas, e picking por raio: clicar num token seleciona e numa porta alterna, como no 2D. A visibilidade reaproveita `projectTacticsFloorForPlayer` e a camada `player` dos tokens (jogador não recebe porta secreta nem token do Mestre). Novos: `diorama-layers.js` e `diorama-pick.js`.
- Subversus (Diorama, atrás de `vox.lab.diorama`): a lente 3D ganha névoa de guerra (máscara `R8` de `floor.fog`, preto para o jogador e 50% para o Mestre), standees de tokens, portas abertas (baixas) e fechadas, e picking por raio: clicar num token seleciona e numa porta alterna, como no 2D. A visibilidade reaproveita `projectTacticsFloorForPlayer` e a camada `player` dos tokens (jogador não recebe porta secreta nem token do Mestre). Com a névoa ligada, o jogador não recebe geometria nem alvo de picking para token ou porta dentro dela (o shader só descarta o fragmento). Novos: `diorama-layers.js` e `diorama-pick.js`.
- Subversus (Fairplay, PR-3b do ADR-040): selo na Crônica atrás da flag `vox.lab.fairplay` (desligada por padrão). A rolagem registrada com `fairplay.rollId` mostra "✓ Verificada" (tocável, com resumo leigo), "rolando com a mesa…" ou "não verificada" com o motivo, sempre pela conta refeita neste aparelho (`client/js/dungeon/vtt-fairplay-selo.js`); um `verified` vindo de outro par é ignorado. A Crônica também conta, por pessoa, as rolagens que não fecharam. Testes em `tests/subversus-fairplay-selo.test.js`.
- Subversus (Fairplay, PR-3b parte 1 do ADR-040): partes de backup cifradas com chave ECDH P-256 efêmera da sessão + HKDF-SHA-256 + AES-256-GCM (`client/js/dungeon/vtt-fairplay-cipher.js`); o reducer recusa parte em claro e chave com parte privada; condutor por aparelho (`client/js/dungeon/vtt-fairplay-driver.js`) manda compromisso, partes, revelação, liberação para recuperação e fechamento no prazo, e reenvia depois de `OP_REJECTED`. O condutor só liga com a flag `vox.lab.fairplay` (`client/js/dungeon/vtt-fairplay-wire.js`), no par do jogador e no do Mestre.
- Subversus (Fairplay, PR-3a do ADR-040): fases `FAIRPLAY_KEY/OPEN/COMMIT/SHARES/REVEAL/SHARE/CLOSE` no log da campanha (`client/js/dungeon/vtt-fairplay-log.js`), com recusa fora de fase, `commitO` ausente ou repetido e `lamport` atrasado; `verifyFairplayRecord` refaz a conta em cada aparelho. A camada de baixo (`rpg-crypto-table.js`) passa a exigir `commitO` na revelação e na recuperação. O Mestre devolve `OP_REJECTED` (`out_of_phase`) quando o reducer recusa uma op. Sem interface ainda: as partes vão em claro até o PR-3b.
- Subversus (Fairplay): `createFairplayRollOffer` separa o compromisso público (`commit`), a semente que fica no aparelho (`secret`) e as partes de backup (`shares`, uma por par); `resolveFairplayRoll` recebe `commits`/`reveals`/`recoveries` e só aceita revelação de quem se comprometeu na mesma rolagem, verificando contra o compromisso da fase 1.
*Lotes 8–10 em `develop` (`8923b5b4`, `#481`–`#489`).*

### Adicionado
- **Aviso local preventivo v0 (`F11`, `#481`, `#484` via `#486`):** heurística local consultiva sem ML (`client/js/shared/local-advisory.js`), UI consultiva pré-publicação no compositor (`client/js/app/inline-composer-publish.js`), ocultação/borrão local em 1 toque (`client/js/moderation.js`, `client/js/app/post-more-actions.js`, `client/js/app/post-more-menu.js`) e testes (`tests/local-advisory.test.js`, `tests/f11-advisory-ui.test.js`).
- **Renderização persistida do borrão local no feed (`F11`, `#487` via `#488`):** cartões borrados localmente renderizam estado `.is-locally-blurred` com banner discreto e revelação em 1 toque (**Mostrar conteúdo**) via delegação de eventos (`client/js/render/feed-post-item.js`, `client/js/app/dom-delegates.js`, `tests/f11-feed-blur-render.test.js`).
- **Convergência multi-aparelho no restore (`PM-13`, `#485` via `#486`):** `followedCommunities` e `localLists` convergidos via `device-merge` no restore Tier A (`client/js/identity/inbox-backup.js`, `tests/pm13-communities-lists-merge.test.js`).

### Alterado / Performance
- **Dieta do shell — 3º corte lazy (`PM-01`, `#486`):** tela `#/frase` carregada sob demanda (`client/js/app/screens-phrase-view.js`, `-16,2 KiB` no precache) + `tests/pm01-lazy-third-screen.test.js`.
- **Dieta do shell — 4º corte lazy (`PM-01`, `#488`):** tela `#/guardioes` e seu renderizador carregados sob demanda (`client/js/app/screens-guardians-view.js`, `-11,4 KiB` no precache) + `tests/pm01-lazy-fourth-screen.test.js`.

### CI / Qualidade / Documentação
- **Catraca de mutação AST Tier A (`PM-112` F3, `#482` via `#481`):** `scripts/mutate-tier-a.mjs` promovido para portão bloqueante no `ci.yml` com `--min-score 70` + `tests/mutate-tier-a.test.js`.
- **Documentação (`#483` via `#481`, `#489` via `#488`):** promoção dos itens fechados pós-release `#480` no `docs/ROADMAP.md`, fechamento da entrada `#480` no `CHANGELOG.md`, sincronização de `docs/ROADMAP.md`, `docs/FEATURES.md` e `CHANGELOG.md` pós-Lotes 8–9 e adição dos roteiros `R-21` e `R-22` em `docs/process/roteiros-verificacao-v0.md`.

## [2026-11-24] — Release #480

*Corte `develop → main` (`14d8ab1b`, Lotes 1–7 + Onda A, `#437`–`#479`).*

### Adicionado
- **Rust `vox-node` (`ADR-039` PR4.1a–PR4.4, `#446`, `#462`, `#468`, `#469`, `#471`, `#479`):** scaffold do crate `rust/vox-node` + `rust/deny.toml` no CI, sinalização WebSocket, paridade HTTP do relay (sidecars SHA-256 e `genesis_guard`), modo `--mode memoria` (porta `3922`, `control.token`) para packaging Windows Vox Memória e fachada loopback embarcada, `cdylib` C-ABI e fallback JNI Android (`PR4.4`).
- **Modo Assembleia (`PM-23`, `#456`, `#463`):** UI v0 (pauta, RSVP e ata assinada em `app/assembly-ui.js`, `assembly-minutes.js`, `render/assembly-panel.js`) e lista de presença assinável com voto com prazo (`assembly-presence.js`).
- **Modo Ensaio (`PM-100`, `#459`):** runtime local-only (`client/js/rehearsal-mode.js`), faixa UI "Ensaio" e guardas anti-vazamento em gossip, memória central e upload.
- **Caminho de volta POSSE (`PM-105`, `#467`):** rota read-first com verificação offline de assinatura (`app/screens-posse-return.js`, `render/posse-return.js`).
- **Convergência multi-aparelho (`PM-13`, `#476`):** primitiva determinística Tier A em `client/js/shared/device-merge.js` integrada a `contacts.js` e `identity/inbox-backup.js`.
- **Recuperação, disponibilidade, backup e verificação de campo:** QR SVG offline imprimível no cartão da frase (`REV-14`, `#451`), métrica local-only de disponibilidade em `#/status` (`PM-75`, `#454`), guia de teste de 5 min no celular com relatório local (`PM-73`, `#455`), botão de backup HTML standalone offline na tela de rede (`EXP-04`, `#466`) e rota lazy `#/sobre` com licença AGPL-3.0-or-later e canal DPO (`LAN-03`, `#473`).
- **Primitivas `shared/` e navegação:** `lead-tab.js` (eleição de aba líder e `withWebLock`, `#444`), `schedule-commit.js` (janela Desfazer de 4 s, `#445`), `reduce-lww.js` (`#447`) e View Transition segura com `prefers-reduced-motion` (`#452`).
- **Benchmark e apoio voluntário:** benchmark real Chromium IndexedDB startup (`LAN-23`, `scripts/idb-startup-bench.mjs`, `#475`) e `.github/FUNDING.yml` com nota honesta no README e `INFRA-CUSTOS.md` (`REV-22`, `#458`).

### Alterado / Refatorado
- **Dieta do shell (`PM-01`, `#460`, `#477`):** lazy loading da pilha de devolução por guardiões (`app/screens-guardian-return-view.js`) e da pilha rara de assistentes guiados (`app/screens-guided.js`, passo 3).
- **Triagem `labs/parado/` (`REV-02`, `#450`, `#453`, `#461`):** arquivamento de `idb-store.js` e `vox-identity.js`, fatiamento de `kit-genesis.js` em `data`/`validate`/fachada e plug lazy na criação de comunidade (`app/compose-community-kit.js`).
- **Primitiva `action-runner` (`#443`):** `runButtonAction` / `bindActionDelegate` extraída para `client/js/shared/action-runner.js` (zero dependências de `app/`) e ligada em `submitCommunityLeave` (`screens-community.js`).
- **Branding (`ADR-011`, `#439`):** descontinuação do termo legado de nó em CI, packaging Windows, docs e código.
- **Service Worker:** atualização do shell na série `v7.162`–`v7.166` (valor canônico em `client/sw.js` e `docs/release-metadata.json`).

### Corrigido
- **Fairplay da mesa (ADR-040):** chave da sessão conferida na curva P-256, partes liberadas amarradas ao hash publicado e com `y` em hex, admissão por `keyLamport` com limites de campos, fechamento do compromisso com menos participantes sem reduzir o quórum e condutor que só revela com o log completo reenvia passos que falharam sem trocar a semente, só repete o passo em recusa de fase, e a recuperação fecha pelo prazo (partes conferidas por hash).
- **Virada `SIGV2_FROM` (24/11/2026) e portão v1 (`PM-85` / `PM-102`, `#449`, `#470`):** rejeição de itens novos assinados em v1 pós-`SIGV2_FROM` (`sig-format.js`, `central-memory-hydrate.js`), preservação de `vxSigv` em `identity-link.js` e alinhamento de teste pós-cutover no relógio real.
- **Deploy Pages (`#441`):** separação entre build e deploy no `deploy-pages.yml` para evitar corrida de artefato.

### CI / Qualidade / Documentação
- **Catracas no CI (`PM-115`, `LAN-23`, `PM-112`, `#442`, `#448`):** `npm run lint:all` e `shell-budget` ativos no `ci.yml`, linhas PM-111/PM-112 no `.github/PULL_REQUEST_TEMPLATE.md` e aviso de mutação AST Tier A no diff de PR (fase F2).
- **Documentação e specs (`#437`, `#464`, `#465`, `#472`, `#474`, `#478`):** alinhamento do `ROADMAP.md`, `metodo-agentes-mutex-e-revisor.md` (teto de 3 agentes em paralelo) e `CHANGELOG.md`, reescrita do rascunho NLnet NGI Zero (`LAN-36`), espelho curto da Garantia da Praça na Voxpedia (`PM-104`, pré-REV-12), spec de aviso local preventivo F11 (`docs/specs/aviso-local-preventivo-v0.md`) e roteiros de verificação numerados v0 (`docs/process/roteiros-verificacao-v0.md`).

## [2026-11-23] — SW `v7.161-central-memory-split` (releases #407 e #440)

- Segurança: os mapas locais (não lidas, DM, telemetria de gateway, chaves DM, handles) gravam por `withEntry` (`Map` + `Object.fromEntries`) em vez de escrita dinâmica em objeto, para o CodeQL reconhecer a proteção que o #435 já fazia com `isSafeKey`.
- Segurança (CodeQL, release #407): ids vindos de fora não mexem mais no protótipo dos mapas locais (novo `shared/safe-key.js`, usado em não lidas, DM, telemetria de gateway, chaves DM e handles); rota e aba só escolhem funções da própria tabela (`Object.hasOwn`); `vox-embed.js` aceita só `data-base` http(s); o SW confere a origem da mensagem; relatório de complexidade escapa a barra invertida.
- Comunidade: sair da rota enquanto a comunidade ainda carrega não deixa mais a página atrasada desenhar por cima da tela nova (ex.: `#/c/…` → `#/voxpedia` mostrava a comunidade). O escopo da rota passa a morar em `app/navigation.js` (`setRouteScope`/`getRouteScope`, sem ciclo) e `showCommunity` confere se ele foi abortado antes de desenhar. E2E: `test_03` abre os `<details>` da Mesa (mini-grade e Auditoria Técnica) fechados desde o redesenho.
- Testes: `cov-t4-compose-forms` "falha ao assinar" deixa de ser instável — a tentativa usa comunidade própria (um post de outro teste que chegue tarde ao cache não conta como gravado), a falha lista o que vazou e o `wipeLocalAccount` passa a ser aguardado.
- Labs (Webxdc): `inlineCartridgeAssets` troca por data URL só a referência exata da imagem (valor de `src`/`href` e `url(...)`). Antes trocava por substring: `./i.png` virava `./data:…` (imagem quebrada), `ai.png` recebia a imagem de `i.png` e texto comum com o nome era alterado. Achado pelo lote de cobertura T7.

- Refactor: `central-memory.js` (484 linhas) vira fachada de 140 linhas com a mesma API pública (ciclo de sincronização, envio automático e cursor), e as partes vão para `central-memory-urls.js` (endereços e transporte), `central-memory-bundle.js` (pacote local e cursor `syncCursor`), `central-memory-apply.js` (aplicar o pacote remoto e a trava de hidratação) e `central-memory-directory.js` (cartões do diretório). As 32 funções conferidas por AST como idênticas, salvo o prefixo `syncCursor.`; nenhum ciclo novo. SW `vox-pwa-v7.161-central-memory-split` com os quatro módulos no precache.

- Refactor: `app/screens-dm.js` (475 linhas) vira fachada de 45 linhas com a mesma API pública (`pollInboxMessages`, `showDmList`, `showDmThread`, `handleSendDmSubmit`, `initDmListeners`), e as partes vão para `screens-dm-inbox.js` (caixa de entrada), `screens-dm-list.js` (lista de conversas), `screens-dm-thread.js` (conversa, envio, reações, painel dividido) e `screens-dm-draft.js` (rascunho: resposta, cartão de contexto, foto). As três variáveis de rascunho viram campos do objeto compartilhado `dmDraft`; nenhum ciclo novo. SW `vox-pwa-v7.160-dm-split` com os quatro módulos no precache.

- Refactor: `render/shell.js` (818 linhas) vira fachada de 112 linhas com a mesma API pública, e as partes vão para `shell-nav.js` (navegação, ícones, badge de DM, círculos), `shell-chrome.js` (marca, barra superior, selos, tema), `shell-drawer.js` (barra lateral e gaveta de identidade) e `shell-layout.js` (avisos e peças de página). Sem ciclo entre os módulos; `attachTopBarBehavior` separa busca (`attachTopBarSearch`) e gaveta (`attachIdentityDrawerBehavior`). Testes de texto-fonte leem pelo `tests/helpers/shell-render-source.mjs`. SW `vox-pwa-v7.159-shell-split` com os quatro módulos no precache.

- Perfil: salvar a chave Pix voltou a funcionar — o formulário lia `valid`/`error` em vez de `ok`/`errorPt` de `validatePixKey` (toda chave válida mostrava "undefined" e não era gravada) e passava o texto a `setPixKey` em vez do registro `{ normalized, type, masked }`. Achado pelo lote de cobertura T3 (`tests/perfil-pix-salvar.test.js`).

- Testes: cobertura do cliente sobe de 78,8% para 95,3% (lotes T1–T7, `tests/cov-*`); relay em 91,9%. Pisos de `scripts/coverage-floor.json` sobem para esses valores (meta 90%).

- Testes: `relay/test_contract_api.py` não sai mais para a internet — os gateways upstream ficam vazios durante o teste, e o `/tx/` ausente vira 404 local (antes o pedido ia a `arweave.net` com timeout de 8 s contra 5 s do cliente e falhava de forma intermitente no CI).

- Testes: métrica de cobertura com catraca — `npm run coverage:js` (linhas de código do cliente, sem brancos/comentários; arquivo não carregado conta 0%) e `npm run coverage:py` (instruções do relay, stdlib); pisos em `scripts/coverage-floor.json` (base 22/11: 78,8% / 91,9%; meta 90%); CI roda no Node 24 e no Python 3.12 (`docs/TESTES.md` §3.2).

- Relay: o arquivo de blob da memória central passa por `safe_path.child_of` (recusa symlink para fora de `blobs/`; alertas CodeQL `py/path-injection`); triagem do `py/partial-ssrf` em `docs/security/codeql-relay-python-triagem.md` (`relay/test_central_memory_blob_path.py`).

### Chore: alertas Dependabot (qs, minimatch)
- `package.json`: `overrides` para `qs` (^6.16.2) e `minimatch` (^11.0.9) fecham 3 alertas médios (#1, #2, #5); `npm audit` restante: `glob`/`@stryker-mutator/tap-runner` sem correção upstream.

- Docs: `docs/ROADMAP.md` ganha as evidências dos PRs #394–#403 em `develop` (22/11/2026); nenhuma caixa `code` marcada antes do merge em `main`.

- Persistência de credenciais endurecida: sessão do Bluesky e segredos de contas vinculadas só vão ao armazenamento cifrados pela chave do aparelho (sem ela ficam em memória); callback de login com `state` desconhecido não encerra fluxos pendentes (`tests/credential-persistence.test.js`).
### Feat / Ops / Refactor: PM-19 (espelhos), PM-25 (`.ics`), PM-31 (transparência moderação), Onda 3 (`init` & `linked-accounts`)
- `scripts/verify-mirrors.mjs` + `.github/workflows/mirror-verify.yml` (`PM-19`): compara `CACHE_NAME` do `sw.js` dos espelhos `live` com o repositório; CLI `--offline` e suíte `tests/mirror-verify.test.js`.
- `client/js/aviso-ics.js` + `render/aviso.js` + `app/aviso-flow.js` (`PM-25`): exportação RFC 5545 `.ics` ("📅 Agenda (.ics)") para convocações com data e testes em `tests/aviso-ics.test.js`.
- `client/js/moderation-log.js` + `render/network-sections.js` + `app/network-screen-moderation.js` (`PM-31`): resumo agregado e exportação em Markdown (`vox-transparencia-moderacao.md`) sem expor PII de denunciantes/listas pessoais + `tests/moderation-log.test.js`.
- `client/js/app/init.js` (504 → 19 linhas) e `client/js/linked-accounts.js` (590 → 43 linhas): fatiados em 9 submódulos SLAP mantendo 100% dos exports públicos.
- `client/sw.js`: `CACHE_NAME` `vox-pwa-v7.158-pm19-pm25-pm31-onda3` (+11 módulos no `SHELL_ASSETS`).

### Feat / Refactor / A11y: PM-26 (contador mensal/economia de dados), PM-27 ("Ouvir post"), Onda 3 (`inline-composer`, `screens-network`, `cache-node`)
- `client/js/peers-settings.js` + `render/network-sections.js` (`PM-26`): acumulado mensal UTC (`vox-monthly-usage`, `getMonthlyUsage`), detecção ativa de economia de dados/4G (`isDataSaverActive`) e indicador em `#/settings/network` + testes em `tests/pm26-data-saver.test.js`.
- `client/js/shared/post-speech.js` + `app/post-more-{actions,menu}.js` (`PM-27` / `LAN-22`): ação **Ouvir post** via Web Speech API (`pt-BR`), parada automática em `hashchange` e fallback honesto + testes em `tests/post-speech.test.js`.
- `client/js/app/inline-composer.js` (774 → 80 linhas), `client/js/cache-node.js` (794 → 57 linhas) e `client/js/app/screens-network.js` (659 → 35 linhas): fatiados em 17 submódulos SLAP mantendo 100% dos exports públicos, mais helper `tests/helpers/inline-composer-source.mjs`.
- `client/sw.js`: `CACHE_NAME` `vox-pwa-v7.157-pm26-pm27-onda3` (+18 módulos no `SHELL_ASSETS`).

### Feat / Refactor / Hardening: PM-96 (Bluesky ADR-026), PM-30 (quarentena), PM-66 (`PLR0913`/`lint:all`), Onda 3 (`screens-profile` & `explode-dispatch`)
- `client/js/bsky-oauth.js` + `identity/key-at-rest.js` (`PM-96` / ADR-026): sela chave DPoP (`keys`) e tokens OAuth do Bluesky com a chave do aparelho (`sealJson`/`openSealed`); migra sessões legadas em `startKeysAtRest()` mantendo `loadBskySession()` síncrono e testes em `tests/bsky-oauth-rest.test.js`.
- `client/js/community-updates.js` + `render/community-page.js` + `app/community-controls.js` (`PM-30`): torna `newKeyQuarantine` editável por dono/moderador via `community_update` assinado, preservando estado anterior quando ausente e validando em `tests/community-quarantine-update.test.js`.
- `client/js/app/screens-profile.js` (962 → 141 linhas) e `client/js/explode-dispatch.js` (789 → 114 linhas): fatiados em submódulos SLAP (`profile-screen-*.js` e `explode-{crosspost,events,intent,ui}.js`), mantendo 100% da API pública.
- Hardening (`PM-66` / `PM-115`): zero warnings ESLint em `tests/login-roundtrip-harness.js` (zerando `tests/`, `scripts/` e `tools/` no `lint:all`) e zero erros Ruff `PLR0913` (`>5` params) em `relay/signaling.py`, `scripts/generate_brand_icons.py` e `packaging/node-zero-windows/tray_app.py`.
- `client/sw.js`: `CACHE_NAME` `vox-pwa-v7.156-pm96-pm30-onda3` (+9 módulos no `SHELL_ASSETS`).

### Refactor / Fix / Hardening: Onda 3 (`render/profile` & `render/network`), 4ª varredura QA e PM-66
- `client/js/render/profile.js` (1274 → 32 linhas) e `client/js/render/network.js` (561 → 51 linhas): fatiados em módulos SLAP (`profile-{compose-topic,compose-wizards,header,settings,tabs,wallet}.js` e `network-{form,participation,sections,steward}.js`), mantendo 100% da API pública.
- `client/js/social-login.js` + `bsky-oauth.js`: limpeza cruzada de fluxos PKCE/Bluesky no início do login; preservação estrita da conferência RFC 9207 (`issRequired` / `iss`).
- `client/js/app/screens-phrase.js`: descarta folha de impressão da frase de recuperação no `hashchange` e exporta `printCard`.
- `client/js/labs/parado/webxdc-crdt.js`: LWW inteiro determinístico em `setItem`, isolamento de `data: null` (`hasOwnProperty`) e suporte a `pendingMoves` fora de ordem.
- Hardening PM-66: zero erros/avisos Ruff (`F,C901,E,I,PLR0915`) em `relay/`, `scripts/` e `packaging/` e zero warnings ESLint em `scripts/*.mjs`.
- `client/sw.js`: `CACHE_NAME` `vox-pwa-v7.155-onda3-profile-network` (+10 módulos no `SHELL_ASSETS`).
### Fix: simulador de cota (REV-11/PM-74)
- `scripts/replication-quota-sim.mjs`: `ttlMs`/`defaultTtlMs` <= 0 são rejeitados; JSDoc e spec (`replicacao-por-grau-v0.md`) documentam que `pinned` não isenta de cota; teste novo e títulos alinhados.
### Fix: validador de retorno POSSE (PM-105)
- `scripts/posse-return-check.mjs`: `allowedHosts` vazio agora falha fechado (erro claro) em vez de aceitar qualquer host; `runCli` aceita `{ stdout }` injetável. Testes novos.

### Feat: primitivas de execução (`action-runner`, `async-dedupe`, `state-machine`, scroll restore)
- `client/js/app/action-runner.js`: `runButtonAction` e `bindActionDelegate` (`disabled`/`aria-busy`, proteção contra reentrância, restauração em `finally` respeitando `isConnected`, e roteamento de erro); plugado em `app/init.js` (Open Frames e `.btn-repost`).
- `client/js/app/route.js`: `rememberRouteScroll` e `restoreRouteScroll` preservam a rolagem por hash em retornos pelo histórico (`popstate`) e levam ao topo em rotas novas.
- `client/js/shared/async-dedupe.js`: `dedupeAsync` / `createAsyncDeduper` / `clearInFlight`; plugado em `graphql-gateway.js` (`loadConfig`), `profile-directory.js` (`fetchAndCacheOnChainProfile`) e limpo em troca de identidade (`init.js`).
- `client/js/shared/state-machine.js`: `createMachine` reativa sobre `signal` com `guard` e hooks; plugada no ciclo da sinalização WebRTC (`webrtc-peer-state.js` + `webrtc-signaling-ws.js`) e na gravação de voz (`app/inline-composer.js`, `createVoiceRecordMachine`).
- `client/sw.js`: `CACHE_NAME` `vox-pwa-v7.153-runtime-primitives` (+3 módulos no `SHELL_ASSETS`).
- Testes: `tests/action-runner.test.js`, `tests/async-dedupe.test.js`, `tests/route-scroll.test.js` e `tests/state-machine.test.js`.

### Feat: núcleo reativo fail-closed + frutos (`memo`/`resource`/`persisted`/`keyed-list`)
- `client/js/shared/signals.js`: `signal` / `batch` / `createScope` (sem `effect` solto); `AbortSignal` + `onCleanup` + `memo` + `resource` + `onError`; freeze por cópia (incl. `Object.create(null)`); flush 1-a-1; dispose se 1ª execução lançar.
- `client/js/shared/persisted-signal.js` + `keyed-list.js`: storage validado com sync entre abas; reconciliação DOM por chave.
- Consumidores: `app/dm-badge-live.js` (badge + hint + gen anti-corrida); `app/sidebar-circles-live.js` (keyed-list); `route.js` passa `scope` ao handler.
- `scripts/layers-lib.mjs`: `render/` não importa `shared/signals.js`; shell `setAfterShellMount` multi-callback.
- `client/sw.js`: `CACHE_NAME` `vox-pwa-v7.152-signals-fruits`.
- Testes: signals (freeze/zumbi/flush), persisted, keyed-list, dm-badge comportamental.

### Refactor: fatiamento SLAP de `webrtc-peer.js` (Onda 3 PR4)
- `client/js/webrtc-peer.js` (~1000 → ~45 linhas) virou fachada; extraídos `webrtc-peer-state.js`, `webrtc-signaling-config.js`, `webrtc-signaling-send.js`, `webrtc-signaling-ws.js`, `webrtc-connection.js` e `webrtc-messaging.js`; API pública preservada; `sw.js` inalterado no shell (só `./js/webrtc-peer.js`); `CACHE_NAME` `vox-pwa-v7.150-webrtc-split`; helper `tests/helpers/webrtc-peer-source.mjs` para asserções de string; 0 ciclos (`audit:layers`).

### Refactor: fatiamento SLAP de `render/feed.js` (Onda 3 PR3)
- `client/js/render/feed.js` (~1112 → ~14 linhas) virou fachada; extraídos `feed-composer.js`, `feed-comments.js`, `feed-post-toolbar.js`, `feed-post-media.js`, `feed-post-item.js` e `feed-chrome.js`; API pública preservada; `sw.js` inalterado no shell (só `./js/render/feed.js`); `CACHE_NAME` `vox-pwa-v7.149-feed-split`; helper `tests/helpers/feed-render-source.mjs` para asserções de string; 0 ciclos (`audit:layers`).

### Refactor: fatiamento SLAP de `render/community.js` (Onda 3 PR2)
- `client/js/render/community.js` (~1138 → ~45 linhas) virou fachada; extraídos `community-shared.js`, `community-home.js`, `community-topics.js`, `community-neighbors.js`, `community-page.js` e `community-governance.js`; API pública preservada para `render.js` e testes; `sw.js` inalterado (só `./js/render/community.js`); 0 ciclos (`audit:layers`).

### Refactor: fatiamento SLAP de `graphql.js` (Onda 3 PR1)
- `client/js/graphql.js` (~820 → ~310 linhas) virou fachada; extraídos `graphql-queries.js` (strings GraphQL), `graphql-gateway.js` (transporte/config) e `graphql-mappers.js` (tagValue + mapeadores); imports externos permanecem em `graphql.js`; 0 ciclos (`audit:layers`).

### Testes: guardas Tier A verify/Shamir/vault (`tests/tier-a-mutation-guards.test.js`)
- Cobertura de bordas em `signed-verify.js`, `shamir-gf256.js` e `vault/vault-crypto.js` (PM-112 / TESTES §3.3); sem alteração de produção.

### Refactor: desmembramento de `screens-compose.js` em módulos de domínio focados
- `client/js/app/screens-compose.js` (1058 → 34 linhas) convertido em fachada pura re-exportando 7 módulos coesos (`compose-shared`, `compose-community`, `compose-topic`, `compose-listing`, `compose-proposal`, `compose-reply`, `compose-inline-replies`), todos `<= 350` linhas e 0 ciclos; `client/sw.js` e `docs/release-metadata.json` atualizados (`vox-pwa-v7.148-compose-split`).

### Fix: hardening de bordas HTTP, tipos JSON, disco em GET e signaling em `relay/`
- `relay/blind_relay.py`: `GET /relay/envelope/<id>` e `GET /relay/snapshot/<id>` não criam mais diretórios vazios no disco para canais inexistentes.
- `relay/server.py`, `relay/oauth_exchange.py`: `/oauth/exchange` responde `400` (em vez de `502`) para JSON/UTF-8 inválidos ou payload não-objeto; `/oauth/exchange`, `/peer/beacon` e `/p2p/seed` respondem `413` quando o corpo excede o teto.
- `relay/p2p_seeder.py`, `relay/central_memory.py`, `relay/genesis_guard.py`: recusam JSON não-objeto, booleanos como inteiro/porta, tipos inválidos e `Infinity`/`NaN` com `400` (sem `500`), e `register_seed_request` lê metadados `byteLength`/`mime`/`data` da memória central.
- `relay/signaling.py`: `on_register` valida `peerId` string não vazia, limpa registro anterior ao reregistrar e `cleanup()` só desregistra o handler ativo; 15 novos testes em `relay/test_relay_edge_hardening.py`.

### Testes: PM-112 — protótipo de mutador AST Tier A sobre `espree`
- `scripts/mutate-tier-a.mjs` (`npm run audit:mutate:tier-a`) e `tests/mutate-tier-a.test.js`: descoberta de mutantes via AST (`espree`, zero dependência nova), execução segura por hook ESM em `os.tmpdir()` (com conferência SHA-256) nos modos `--file`/`--base`/`--max`/`--json`; resultados medidos em `docs/process/pm-112-mutation-spike-2026-11.md`.

### Testes: `inbox.js` — mata 5 mutantes sobreviventes de Tier A (PM-112)
- `tests/inbox.test.js`: cobre validação de parâmetros e propagação de `lastErr`/erro padrão em `pushSealed`, failover de push, bordas de `pullMine` e `getRelayHttpUrls`, e retorno `false` em argumentos ausentes ou falhas de relay em `deleteSealed` (eliminando os 5 sobreviventes em `:107`, `:134`, `:168` e `:171`).

### Doc: fechamento DOC-04 — feed, inline-composer e catraca de regressão
- `client/js/render/feed.js`, `client/js/app/inline-composer.js`: badges Lo-Fi removem `(100% Grátis)` e `Permaweb Arweave`, descrevendo mídia leve para a malha.
- `tests/doc-04-honest-copy.test.js`: amplia a catraca DOC-04 para `render/feed.js`, `app/inline-composer.js` e varredura de termos proibidos (`100% P2P`, `imunidade total`, `imunidade regulat`, `ranking de nós`).
- `docs/ROADMAP.md`, `docs/audits/honest-copy-audit-2026-10-23.md`: DOC-04 marcado concluído (`[x]`).

### Doc: DOC-04 — mock, profile, community e topic (copy honesta)
- `mock.js`, faixa demo (`shell.js`) e tour em `network.js`: tour fictício na malha, sem Arweave por padrão.
- `render/profile.js`, `community.js`, `topic.js`: origem malha vs gateway; carteira Arweave opcional com `arweaveUpload: false`.
- `tests/doc-04-honest-copy.test.js`; `honest-copy-audit`.

### Doc: DOC-04 — status, rede e Voxpedia (copy honesta)
- `client/js/render/status.js`, `render/network.js`: leitura via gateways vs gravação Arweave (`arweaveUpload: false`).
- `client/js/render/voxpedia.js`: labs Webxdc/Mesa alinhados a `FEATURES.md`.
- `docs/ROADMAP.md`, `docs/audits/honest-copy-audit-2026-10-23.md`; testes em `status-render.test.js`, `supporter-mode.test.js`.

### Doc: DOC-04 — ajuda-teste e feed (copy honesta)
- `client/js/render/ajuda-teste.js`: Arweave pausado, POSSE sem permaweb automático.
- `client/js/render/feed.js`: barra Escudo Cidadão sem hype “100% cronológico”.

### Doc: DOC-04 parcial — Voxpedia × FEATURES (Arweave pausado)
- `client/js/render/voxpedia.js`: copy alinhada a `FEATURES.md` (`arweaveUpload: false`, malha, OAuth fora da entrada).
- `docs/audits/honest-copy-audit-2026-10-23.md`, `tests/voxpedia.test.js`.

### Doc: JSDoc completo em `client/js/labs/parado/` (dívida #316)
- 14 módulos do laboratório: cabeçalho `@file` + JSDoc em todos os exports; `audit:docs` **79 → 0** (`docs-debt.json` esvaziado com `--prune`).

### Fix: Mesa E5 P1 handouts + prefs visão jogador
- `screen-notes.js`: `renderHandoutViewer` usa visibilidade `shared` (schema VTT), links `https?` externos; drawer Z3 na sessão jogador.
- `dungeon-persistence.js` / `dungeon-controller.js`: `viewerRole` persiste em `vox-dungeon-prefs-v1`.
- `docs/FEATURES.md`, `docs/specs/mesa-referenciais-vtt-v0.md`: status E5 alinhado.

### Docs: login e ROADMAP pós-#336
- `docs/process/plano-testes-login.md`: LT-02/06/07 fechados (#322–#326); só **LT-09** adiado.
- `docs/ROADMAP.md`: `main` `5d5f566` (#336), PM-01 passo 2, backlog login/DM/hardening.

### Code: Mesa E5 P0/P1 — join P2P jogador, handouts, Tormenta20
- `dungeon-vtt-join.js`, `route-parse.js`, `dungeon-controller.js`: rota `#/dungeon/entrar/:id?gm=...#k=...` conecta jogador via `BroadcastChannel` + `createVttSyncPeer` (visão filtrada, sem clonar campanha GM).
- `screen-notes.js`: `renderHandoutViewer` para handouts públicos; `vtt-levelup.js`: preset `tormenta20`.
- `tests/dungeon-vtt-join.test.js`, `vtt-levelup.test.js`: regressão join e preset.

### Docs: ROADMAP pós-release v7.147 (#319/#320)
- `docs/ROADMAP.md`: § "Onde estamos (nov/2026)" e janela 19–26/11 encerrada — `main` `f39f344`, lacunas LT pós-#310, DOC-06/07 em `main`, foco pós-release em hardening doc.

### E2E Playwright: Mesa TTRPG (UI completa)
- `e2e/test_mesa_ttrpg_e2e.py`: modo jogador (`is-session-player`, drawer Z3, aba Mestre oculta), GM (canvas, fórmula, crônica), acampamento (4 rotas, calendário), mobile.

### Testes: cobertura TTRPG / Mesa (E5.0)
- Novos: `ttrpg-screens-smoke`, `ttrpg-actions-smoke`, `ttrpg-table-tactics`, `dungeon-controller-e4`, `dungeon-layout-style`, `vtt-campaign-reducer`, `vtt-tactics-schema`, `vtt-tactics-reducer`, `canvas-tactics-layers`.
- Correções UI: abas Mestre ocultas para jogador em todas as rotas; drawer Z3 com bandeja visível no desktop.
- Matriz de testes em `mesa-ui-brainstorm-v0.md` §5.1.

### Docs + UI: Mesa Soberana E5.0 — brainstorm UI VTT e layout sessão
- `docs/specs/mesa-ui-brainstorm-v0.md`: anatomia de mesas hospedadas de referência, zonas Z0–Z5, wireframes, backlog UI.
- `client/js/dungeon/dungeon-ui-contract.js`, `screen-table-layout.js`, `dungeon-layout-style.js`, `client/css/dungeon-layout.css`: modo jogador (mapa hero, drawer crônica/dados), cromo por papel, CSS lazy.
- `mesa-referenciais-vtt-v0.md`: coluna de referência de mercado + link ao brainstorm.

### Docs: Mesa Soberana — referenciais VTT e roadmap E5
- `docs/specs/mesa-referenciais-vtt-v0.md`: posicionamento vs mesas hospedadas de referência; princípios de produto; matriz fazer/não fazer; backlog E5 (P0–P3).
- `docs/specs/ai-social-dungeon-v0.md`, `docs/FEATURES.md`: links para o spec de referenciais.

### Code: Mesa Soberana (Entrega 4) — campanha longa & polimento
- `client/js/dungeon/vtt-calendar.js`, `vtt-inventory.js`, `vtt-levelup.js`, `vtt-campaign-reducer.js`: calendário customizável com atalhos de tempo, inventário OR-Set na ficha, evolução de nível com marcos imutáveis e ops `CALENDAR_*` / `INVENTORY_*` / `LEVEL_UP_APPLY` (GM para tempo; fail-closed na projeção de notas `gm_only`).
- `client/js/dungeon/obsidian-bridge.js`, `vtt-portable.js`: parse JSON Canvas 1.0 (`mapas/*.canvas` no `.voxrpg.zip`), `data_mundo` na crônica exportada e inventário nas fichas `.md`.
- `client/js/dungeon/screen-notes.js`, `screen-camp.js`, `screen-sheet.js`, `screen-table.js`, `dungeon-persistence.js`, `dungeon-controller.js`: painel de notas por pasta, relógio de campanha, UI de inventário/level-up, import `.canvas` e `dice-3d.js` com `import()` dinâmico + preferência `localStorage` (`vox-dungeon-prefs-v1`).
- `tests/vtt-{calendar,inventory,levelup,canvas,e4-adversarial}.test.js`, `docs/specs/ai-social-dungeon-v0.md`, `docs/FEATURES.md`: suíte E4 sem novos bytes no precache cívico.

### Code: Mesa Soberana (Entrega 3) — tático & combate (iniciativa, condições, névoa, desenho/régua, AoE e portas/andares)
- `client/js/dungeon/vtt-tactics-schema.js`, `vtt-tactics-geometry.js`, `vtt-tactics-reducer.js`: catálogo de 12 condições com decremento automático por turno na iniciativa, portas (`closed`/`open`/`locked`/`secret`, Zero-Spoiler e permissões fail-closed), andares (`elevation_z`), simplificação RDP de polilinhas (`simplifyPolyline`), hit-test de 4 gabaritos AoE (`circle`, `cone`, `cube`, `line`) e névoa de guerra manual.
- `client/js/dungeon/canvas-tactics-layers.js`, `canvas-renderer.js`, `canvas-input.js`: renderização em 8 camadas (desenhos, AoE com destaque nos alvos, portas, badges de condições, névoa `evenodd` e régua em células/metros) + ferramentas interativas no `PointerEvents`.
- `client/js/dungeon/dungeon-tactics-actions.js`, `screen-table-tactics.js`, `screen-table.js`, `dungeon-controller.js`, `vtt-sync.js`, `tests/vtt-tactics-{geometry,combat}.test.js`: barra tática, painel de iniciativa Zero-Spoiler e suíte completa sem novos bytes no precache cívico.

### Code: Mesa Soberana (Entrega 2) — mapa `<canvas>` 2D, tokens, Camada do Mestre e protocolo sync P2P
- `client/js/dungeon/vtt-scene-schema.js`, `vtt-geometry.js`, `vtt-reducer.js`: cenas/andares/tokens (`player` vs `gm`), câmera pan/zoom, grade quadrada/hex, distâncias (`5e`, `5e-alt`, euclidiana, hex), permissões Mestre/Jogador (`isAuthorizedVttOp`) e projeção Zero-Spoiler fail-closed (remove tokens GM e redige PV exato quando `hpVisible === "status"`).
- `client/js/dungeon/canvas-renderer.js`, `canvas-input.js`, `dungeon-scene-actions.js`: renderização 2D sob demanda (0% CPU em repouso), gestos desktop + touch mobile (`PointerEvents`, pinça 2 dedos, snap na grade) e upload de mapas deduplicados por SHA-256.
- `client/js/dungeon/vtt-sync-codec.js`, `vtt-sync.js`: convites `#/dungeon/entrar/:id?gm=...#k=...`, assinatura ECDSA P-256 (`INV-7`) vinculada ao `routeId`, `SNAPSHOT_FILTERED`/`COMMIT_OP` sem vazamentos e `WANT_BLOB`/`BLOB_CHUNK` (16 KiB) com verificação SHA-256 e bloqueio de blobs ocultos.
- `client/js/dungeon/screen-table.js`, `screen-dm.js`, `dungeon-controller.js`, `tests/vtt-{geometry,sync,canvas}.test.js`: tabuleiro 2D e painel Camada GM/convite P2P integrados sem novos bytes no precache cívico.
### Fix
- `client/js/webrtc-peer.js`: `getNostrSignalingRelays` filtra relays antes do transporte Nostr (`buildNostrSignalingCandidates`); `ws://` na config não é mais repassado. Sem bump de SW.
- `tests/assinaturas-e-sinais-malicioso.test.js`: o único `test.todo` com asserção falha virou teste de regressão documentando o v1 (ADR-021 §2.6), sem mudança de protocolo LAN-18.
### Tests: cliente drena 413/429 do relay (#306)
- `tests/relay-413-client.test.js`: prova que `readResponseText`, `central-memory` e `upload` leem o corpo antes do fechamento (`bodyUsed`), evitando RST/10053 e mantendo o status legível; alinha `upload.js` ao mesmo helper.
### Testes: LT-02 — `lockAfterPasswordBackup` com `remote=0`
- `tests/login-rede-ruim.test.js`: promove o `test.todo` — criação com relay fora garante `saved.locked`, chaves travadas e export bloqueado mesmo quando só a cópia local do cofre existe.
### Code: LT-07d — retoma poll da malha após recarga na espera do cofre
- `app/onboarding-email.js`: com `loadMeshPending` e rascunho `meshWaiting`, após recarga mostra status da malha, repõe `vaultEmail` no formulário e reinicia o poll (senha continua fora do storage; CodeQL 282). `app/onboarding.js`: `onMeshRestored` no fluxo de entrada. Testes: `tests/onboarding-reload-keyboard.test.js`.
### Code: PM-01 passo 2 — lazy routing aviso/compose e menos bytes no precache (SW `v7.147-pm01-passo-2-lazy`)
- `client/js/app/route.js`: `import()` sob demanda para rotas de aviso (`#/c/…/avisos`, `#/compose/aviso`) e composição (`#/compose/*`), no mesmo padrão do passo 1 (voxpedia/ajuda/labs).
- `client/sw.js`: remove do `SHELL_ASSETS` render Voxpedia/ajuda-teste, pilha de aviso/termo/sorteio e fluxos de moderação natural já alcançáveis só por `import()` dinâmico; mantém `screens-compose.js` no precache (respostas inline em `init.js`).
- `tests/shell-reachability.test.js`, `tests/depurple-paper.test.js`: guardiões PM-01 passo 2.
### Code: LT-06a — Web Lock na criação entre abas e aviso de storage na entrada
- `client/js/identity/tab-sync.js`: `withLocalAccountCreationLock` (`vox-local-account-create-v0`) serializa a primeira criação de conta entre abas (complementa LT-06c).
- `client/js/identity/local-account.js`: criação nova sob o lock, com releitura do storage após esperar; `getAccountStorageIssue` + `warnIfAccountNotPersisted` na entrada.
- `tests/local-account-race.test.js`, `tests/login-storage-edge.test.js`, `tests/tab-sync.test.js`, `tests/setup.js` (mock `navigator.locks`), `docs/process/plano-testes-login.md` §5.1 `LT-06a`.

## [2026-11-20] — SW `v7.147-community-split` (release #306–#317)

### Release
- `develop` → `main`: #306 drain HTTP · #307 cofre v2 · #308 mesh flood · #309–#311 identity/LT-06 · #310 LT-07 · #312–#316 JSDoc · #313 split comunidade (SW v7.147) · #314 Mesa E1 (lazy) · #315 JSON/LT-04 · #317 índice ops. Pós-deploy: hard refresh ([`ops-pages-rollback.md`](./docs/operations/ops-pages-rollback.md)).

### Docs: zera toda a dívida ativa de `audit:docs` fora de `labs/parado/` (199 → 79, -120 achados)
- `client/js/` (24 módulos ativos restantes fora de `labs/parado/`, incluindo `arweave-lib.js`, `chat-bridge.js`, `contacts.js`, `data/profiles-brazil-uf.js`, `electoral-period.js`, `gateway-telemetry.js`, `gossip-retract-ui.js`, `handles.js`, `labs/mofn-lab.js`, `mesh-profile.js`, `nostr-transport.js`, `peers-cache-manifest.js`, `peers-gossip-profile.js`, `pix-key.js`, `post-ownership.js`, `post-wire.js`, `qr-url-gf.js`, `qr-url.js`, `rate-limit.js`, `reply-thread.js`, `repost-index.js`, `repost.js`, `sky-theme.js`, `story-card.js`): JSDoc (`@param`/`@returns`/descrições) nos exports sem alterar lógica.
- `scripts/docs-debt.json`: podado via `npm run audit:docs -- --prune` (199 → 79 achados; 0 achados em módulos ativos, restando apenas `client/js/labs/parado/`).

### Code: blindagem contra JSON não-objeto em storage de cofre/backup e fuzzing `LT-04` sem exclusões
- `client/js/vault/mesh-vault.js`: `loadMine` e `pickHolders` validam `plainRecord` e normalizam `sentTo`/`previousHolders` como arrays (evita `TypeError: ... is not iterable` em `markSent`/`rememberMine`/`pickHolders`); `loadPending` exige `plainRecord(p)` e `plainRecord(p.request)`.
- `client/js/vault/vault-store.js`: `readLocalVaultRecord` rejeita JSON não-objeto no `localStorage` para impedir que lixo local em array/primitivo bloqueie a recuperação remota do cofre.
- `client/js/identity/inbox-backup.js`: `readState` usa `readStoredRecord` (`keystore.js`), ignorando valores não-objeto no `localStorage`.
- `tests/login-properties-files.test.js`, `docs/process/plano-testes-login.md`: remove exclusões de `SEED_STORAGE`, `local-account`, `accounts-vault` e `HELD_STORAGE` no sorteio `LT-04`, exercita `storeSeed`/`holderTick`/`inboxBackup` sob JSON aleatório e adiciona teste `PM-111` red-on-base.

### Refactor: desmembramento de `screens-community.js` (< 25 imports e <= 350 linhas, Fraqueza #14)
- `client/js/app/`: extrai `community-metadata.js` (metadados, `checkCommunityMembership`, `dispatchCommunityModAction`), `community-data.js`, `community-controls.js`, `community-listing-handlers.js`, `community-topic-screen.js` (`showTopic`, `resolveTopicContent`) e `screens-vote.js` (`showProposal`, `showVote`, apuração e voto), reduzindo `screens-community.js` de 40 para 23 imports (1.280 → 187 linhas) com 0 ciclos.
- `client/js/app/route.js`, `client/js/app/init.js`: importam `showTopic`, `showProposal` e `showVote` dos novos módulos focados.
- `client/sw.js`, `docs/release-metadata.json`: registra os 6 novos módulos em `SHELL_ASSETS` e atualiza `CACHE_NAME` para `vox-pwa-v7.147-community-split`.
- `tests/community-forum-refinements.test.js`: catraca `< 25` imports em `screens-community.js` e preservação de exports.

### Code: LT-06c — corrida de criação de conta entre abas e promoção de teste `storage-corrupt-2`
- `client/js/identity/local-account.js` (`LT-06c`): `createAccountUnlessWiped` confere `!hasStoredAccount()` antes de gravar chave de DM e concluir a criação; se outra aba já gravou `vox-local-account-v1` durante a geração assíncrona de chaves, descarta a semente gerada em voo e adota a conta existente.
- `tests/local-account-race.test.js`, `tests/storage-corrupt-2.test.js`, `docs/process/plano-testes-login.md`: teste `PM-111` red-on-base para `LT-06c` e promoção do `TODO` de `local-account` em `storage-corrupt-2.test.js`.

### Docs: quitação de 102 achados JSDoc em 12 módulos raiz de `client/js/` (`audit:docs` 301 → 199)
- `client/js/` (`central-memory-hydrate.js`, `color-mode.js`, `listing-ui.js`, `peers-blob-affinity.js`, `profile-card.js`, `qr-url-codec.js`, `sig-format.js`, `social-login.js`, `steward-wizard.js`, `storage-persistence.js`, `topic-permaweb.js`, `upload.js`): cabeçalhos `@file` e JSDoc (`@param`, `@returns`) nos exports.
- `scripts/docs-debt.json`: podado via `npm run audit:docs -- --prune` (dívida cai de 301 para 199 achados; os 12 módulos zerados).

### Code: LT-07a/b/c — proteção contra redesenho no `hashchange`, focus trap/Escape e retomada do kit de e-mail
- `client/js/app/onboarding.js` (`LT-07a`): `checkOAuthEnrichStep` não redesenha o modal quando `#oauth-enrich-overlay` já está aberto.
- `client/js/render/genesis-entry.js`, `client/js/render/focus-trap.js` (`LT-07b`): `renderOAuthEnrich` ativa focus trap (ignorando seções `[hidden]` e tratando `Escape`), foca o primeiro campo ao abrir e `closeOAuthEnrich` devolve o foco ao elemento anterior.
- `client/js/app/onboarding-email.js` (`LT-07c`): `resumeGenesisEmailKit` reconstrói `to` e `copyText` do `mailtoUrl` salvo em `sessionStorage`, mantendo copiar e baixar funcionais após recarregar a página.
- `tests/onboarding-reload-keyboard.test.js`, `docs/process/plano-testes-login.md`: 3 testes `PM-111` red-on-base.

### Code: LT-06b (cache de conta entre abas) e leitura JSON segura em `local-account.js`
- `client/js/identity/local-account.js`: `getCachedRouteIdSync` e `syncCurrentAccountMetadataToVault` descartam `cachedAccount` quando `vox-local-account-v1` foi apagado do `localStorage` por outra aba (`LT-06b`), impedindo que a conta apagada fique viva em memória ou ressuscite em `vox-accounts-vault-v1`; leituras de JSON (`readVaultMap`, `getProfileEnrichment`, `getPixKey`, `loadStoredLocalAccount`) passam por `readStoredRecord`/`isPlainRecord` (`keystore.js`).
- `client/js/identity/tab-sync.js`, `tests/tab-sync.test.js`, `docs/process/plano-testes-login.md`: limpeza incondicional ao recarregar storage vazio e testes `PM-111` red-on-base.

### Code: cofre na malha — teto de pedidos pendentes por guarda contra flood de avisos
- `client/js/vault/mesh-vault.js`: `addNotice` deixa de descartar avisos antigos não decididos (`slice(-50)`) e aplica teto de 7 avisos pendentes por guarda (`MAX_NOTICES_PER_HOLDER = 7`, teto total 50).
- `client/js/app/mesh-vault-flow.js`: `noteNewRequests` limita a 7 pedidos em aberto não decididos por dona em cada guarda (`MAX_REQUESTS_PER_OWNER = 7`), impedindo que flood de pedidos desloque o pedido inicial da fila de veto.
- `tests/mesh-vault-adversarial-flow.test.js`: reativa teste adversarial de flood de 60 pedidos (`PM-111` red-on-base).

### Code: bordas adversariais do cofre v2 e arquivo cifrado (`.voxid`)
- `client/js/vault/vault-crypto.js`: `encryptVaultV2` valida `iterations` inteiro dentro da faixa aceita por `isV2Record` (`[100_000, 5_000_000]`), recusando com `RangeError` antes de gravar cofre que o app não abriria.
- `client/js/identity/account-backup-wrap.js`: `decryptWrappedBytes` decodifica `env.salt` dentro do `try/catch`, devolvendo erro amigável quando o Base64 do sal está corrompido.
- `tests/cofre-envelope-adversarial.test.js`, `tests/cofre-link-e-backup-adversarial.test.js`: 2 `test.todo` (`🔴`) promovidos a testes ativos (PM-111 red-on-base).

### Code: drena corpo HTTP em erros relay (413/429)
- `readResponseText` em `fetch-timeout.js`; `central-memory`, `graphql` e `upload` leem o corpo antes de fechar a resposta.

### Docs: PM-112 spike mutação Tier A
- `docs/process/pm-112-mutation-spike-2026-11.md` — Stryker adiado; PM-111 + adversarial até F2.

## [2026-11-19] — SW `v7.146-dm-limits-6b` (release #296–#302)

### Release
- `develop` → `main`: #296 mapa BR · #297 IXV/docs · #298 foto comunidade · #299 accept raster · #300 DM 32k + ledger react/read · #301 gatilho INF · #302 [`pacote-anti-bus-factor.md`](./docs/operations/pacote-anti-bus-factor.md). Pós-deploy: hard refresh ([`ops-pages-rollback.md`](./docs/operations/ops-pages-rollback.md)).

### Code: DM #6b — teto de texto 32k e anti-replay de reação/leitura
- `MAX_DM_TEXT_CHARS` (32.768) em `dm-messenger.js`; `maxlength` no compositor; payload acima do teto não vira balão.
- `dm-envelope-ledger.js` + `dm-wire.js`: `env.id` de react/read processado uma vez (`duplicate` no replay).
- SW `v7.146-dm-limits-6b`. Testes adversariais reativados.

### Code: foto de comunidade — raster, compressão e filtro na malha
- `client/js/shared/raster-file-to-jpeg.js`, `community-avatar-image.js`: JPEG na criação/troca; `sanitizeMediaUrl` na renderização; gossip `community`/`community_update` recusa SVG e data URL acima do teto.
- DM reusa `compressRasterFileToJpegDataUrl`. Testes `tests/community-avatar-image.test.js`.

### Docs: catálogo IXV (Énóis → Vox) e glossário (nov/2026)
- `docs/brainstorms/brainstorm-enois-observacao-2026-11.md`: ondas 1–3 com IXV-01…14, §6 índice, §7 explicações (Salas Precisas, Nota de contexto, Coluna).
- `docs/GLOSSARIO.md`: subseção candidatos IXV (**Ágora**, **Explorar**, **Coluna** = blog, Salas Precisas).
- `docs/brainstorms/brainstorm-sintese-praca-de-colunas-2026-11-10.md`: **Ágora** na aba do feed (duplo sentido grego + agora).
- Notas de estratégia (radar de ecossistema): §4.2 ponte ao catálogo IXV.

### Docs: alavancas do mapa, observação Énóis, spec PM-23 (nov/2026)
- Notas de estratégia (radar de ecossistema): §4.2 Énóis expandido; §4.4 cinco alavancas; §4.5 top 5; §3.1 próxima checagem 2027-02-19; §8 fontes reordenadas.
- `docs/brainstorms/brainstorm-enois-observacao-2026-11.md` (novo): 11 rotas, não-copiar, ondas candidatas.
- `docs/specs/modo-assembleia-v0.md` (novo): stub PM-23 (Loomio/Decidim, rituais, campos planos). Sem código nem bump de SW.

### Docs: mapa do tecido social digital BR (nov/2026)
- Notas de estratégia (radar de ecossistema): rede P2P BR de referência reclassificada (Conf. A, PolyForm); §2.2 Fediverso BR; §2.3 cívico; §3.1–3.2 tracking; §4 radar de aprendizados; Énóis (GPL-3.0); **Sua Voz** mantida; notas POSITIONING/LESSONS. Sem código nem bump de SW.

### Code: D4 repost-index, ciclo onboarding, D5 SIGV2 ensaio e PM-01 passo 1 (SW `v7.144`)
- `client/js/repost-index.js`: normaliza `localStorage` não-objeto; promove `2 todo` em `tests/repost-index.test.js`.
- `client/js/app/onboarding-oauth-ui.js` (novo): UI OAuth compartilhada; `screens-network.js` abre modal via `import()`; `scripts/cycles-debt.json` **0 ciclos**.
- `client/js/app/route.js`: rotas voxpedia, ajuda-teste e labs/dungeon em `import()` dinâmico; precache −18 arquivos (~2,58 MiB).
- `tests/sig-format.test.js`: ensaio `SIGV2_FROM` (D5).
- `docs/ROADMAP.md`, `docs/strategy/mvp-tecnico-vox-2026-11.md`, `docs/audits/auditoria-features-arquitetura-2026-11.md`: banner e DoD pós-#290–#292.

### Docs: revisão PTLD e reorganização escaneável do `README.md`
- `README.md`: reestruturado (~361 → 269 linhas) preservando todos os fatos e os padrões do `scripts/release_line.py` — alerta `[!IMPORTANT]` de estado logo no topo (laboratório sem piloto, `arweaveUpload: false`, sinalização 1× Render + Nostr sem TURN, infra adiada até >50 ativos, `main` atrás de `develop`), navegação rápida em lista, arquitetura tripartite (`Vox` / `Vox Populi` / `Vox Memoria`, Steward kit ≠ 4º produto e mini-Mermaid de nó único), matriz de plataformas em 3 colunas, quickstart com requisitos (Node ≥ 22, Python 3.11+, `npm ci`, `npm run validate`), capacidades em 5 temas responsivos com legenda fixa (`✅`/`🧪`/`🚧`/`⏸️`) conferida contra `docs/FEATURES.md`, novidades e tags em `<details>`, diagrama Mermaid de arquitetura, seção de transparência técnica, jargão alinhado ao `GLOSSARIO.md`, remoção de nomes legados (`Nó Zero`/`Node Zero`), um emoji único por H2 e links para `mvp-tecnico-vox-2026-11.md`, `auditoria-features-arquitetura-2026-11.md` e `SECURITY.md`.
- `docs/release-metadata.json` e selo/nota de testes no `README.md`: regerados por `npm run release-line` pós-#290/#291 (**2279 passing · 9 skipped · 13 todo**, total 2301 = 1981 JS + 320 Python). Sem código de produto nem bump de SW.

### Docs: taxonomia tripartite `Vox` · `Vox Populi` · `Vox Memoria` e Conexão local (ADR-011)
- `docs/adr/011-taxonomia-tripartite-produtos-vox.md`: emenda formalizando cliente único (`Vox`), nó de apoio + dashboard simples (`Vox Populi`) e nó de memória perene + dashboard CPU/disco/banda (`Vox Memoria`, substituindo `VoxPopuli-ZeroMemory` / `Node Zero`), além de **Conexão local** (*Usando seu nó*, substituindo `Local Boost`) e exclusão mútua de nó local (`Vox Populi` XOR `Vox Memoria`, encerramento limpo ao trocar).
- `docs/GLOSSARIO.md`, `README.md`, `docs/strategy/analise-repositorio-vox-2026-11.md`, `docs/operations/steward-relay-kit.md`: alinhados à nova nomenclatura. Sem alteração de código nem bump de SW.

### Docs: spec do MVP técnico da plataforma (DOC-07, nov/2026)
- `docs/strategy/mvp-tecnico-vox-2026-11.md` (novo): especificação do MVP técnico em 10 seções (recorte do núcleo offline vs lazy vs labs, recuperação soberana, segurança e `SIGV2_FROM`, descentralização honesta sem TURN/Arweave write, escalabilidade incremental PM-01/REV-02/ADR-035/INF >50, corte explícito fora do MVP e DoD verificável); indexado em `docs/README.md`. Sem código de produto e sem bump de SW.

### Docs: relatório de auditoria (Fases 1–3) e alinhamento de `FEATURES.md` (DOC-06, nov/2026)
- `docs/audits/auditoria-features-arquitetura-2026-11.md` (novo): consolidação empírica das Fases 1–3 (README × fatos, camadas/ciclos/portas ADR-035 e PM-01, matriz `FEATURES.md` × código × testes e top 10 gaps doc vs código); indexado em `docs/README.md`.
- `docs/FEATURES.md`: revisado em 19/11/2026 — corrige `idb-store.js` e `node-health-*.js` (todos em `labs/parado/` / `UNPLUGGED_MODULES`), acrescenta Cofre na malha (ADR-037) e `identity/tab-sync.js`, corrige referência de teste `signed-verify` → `assinaturas-e-sinais-malicioso` e atualiza 18 caminhos pós-ADR-035 / #177 (`identity/`, `vault/`, `app/`, `labs/parado/`). Sem bump de SW.

### Docs: README e metadados de release alinhados ao código (auditoria fase 1, nov/2026)
- `README.md`: selo de armazenamento deixa de dizer "Arweave Permaweb" (gravação pausada, REV-07); badge de testes **2276 passing · 9 skipped · 16 todo**; tabela e nota `develop` vs `main` e Release `v7.40`; Android 7.0+; ADRs apontam para o índice (39); PM-83 em laboratório; PR para `develop`; link para [análise do repositório](./docs/strategy/analise-repositorio-vox-2026-11.md).
- `docs/release-metadata.json`: regerado por `npm run release-line` (`667fcda`, 1981 JS + 320 Python = 2301).
- Sem bump de SW. `main` segue no release #262; o README só chega à `main` no próximo release.

### Docs: prompt Claude auditoria + MVP técnico (nov/2026)
- `docs/process/prompt-auditoria-mvp-tecnico-2026-11.md`: missão em 4 fases (README, camadas, FEATURES, spec MVP); indexado em `docs/README.md`. Sem bump de SW.

### Docs: análise honesta do repositório (nov/2026)
- `docs/strategy/analise-repositorio-vox-2026-11.md`: retrato versionado (arquitetura, três portões, gatilho INF >50, estado Git pós-#281–#283); indexado em `docs/README.md`.
- `docs/ROADMAP.md`: nota de leitura calendário 2027 × INF; "Onde estamos" aponta gatilho >50. Sem bump de SW.

### CI: keepalive do Render tolera partida a frio (#280)
- `sentinel-keepalive.yml`: 60 s por tentativa, até 3 tentativas com pausa de 10 s; só conta falha se as 3 falharem, e o log/issue dizem quantas tentativas e o tempo de cada. Aviso no arquivo e no runbook: o cron do GitHub não é pontual; pinger externo de 5 em 5 min é decisão do dono. Sem bump de SW.
### Docs: infra dos relays adiada até 50 usuários ativos (ROADMAP INF-01…04)
- `docs/ROADMAP.md`: seção com o gatilho de >50 usuários ativos e quatro itens preparados (TURN, segundo nó, `VOX_RELAY_TRUST_PROXY_HOPS` e pinger externo, snapshot autenticado no cliente), com runbook e RFC já em `develop`.
### Correção: snapshot do relay cego autenticado (RFC 0002, opção A, modo `compat`)
- `relay/snapshot_auth.py` (novo) e `relay/blind_relay.py`: `POST /relay/snapshot/<canal>` lê `X-Vox-Snapshot-Proof` (64 hex); o relay guarda só o SHA-256 (`ownerHash`) e o primeiro a provar vira dono. Dono diferente ou ausente → `403`; tetos de salto `MAX_COVERED_JUMP` 1000 e `MAX_EPOCH_JUMP` 16 (`VOX_RELAY_SNAPSHOT_MAX_COVERED_JUMP`/`_MAX_EPOCH_JUMP`); conflito → `409` com `currentEpoch`/`currentCoveredSerial`; reenvio idêntico → `200` `"idempotent": true` sem regravar nem podar. **Só snapshot autenticado poda**; `VOX_RELAY_SNAPSHOT_AUTH=compat` (padrão) aceita sem prova como `auth: false` sem podar nem travar, `enforce` dá `403`. Decisão e autorização sob o lock existente; `hmac.compare_digest`; a resposta e o `GET` nunca trazem `ownerHash`. `server.py` mapeia `SnapshotForbidden`→403 e `SnapshotConflict` (subclasse de `ValueError`)→409 e libera o cabeçalho no preflight.
- O relay não recebe o `Host`: sem o segredo ele não consegue conferir `host`/`channelId` dentro da prova; o vínculo está no cálculo do cliente (registrado no RFC §3).
- **Pendente (cliente):** origem do `segredoSnapshot` (D2), `EpochCompactor` enviar a prova e conferir `sig` antes de aplicar; enquanto isso nenhum snapshot chega autenticado e **a poda por snapshot fica desligada** (envelopes saem só pelo TTL de 7 dias). Reinício do dono pelo steward: apagar `latest_snapshot.json` do canal. Testes: `relay/test_blind_relay_snapshot_auth.py` (34); os dois `skip` de `TestSnapshotSemAutenticacao` viraram 7 testes; `test_store_snapshot_and_prune_deltas` e os testes de poda do adversarial agora mandam a prova (sem prova não se poda mais). RFC 0002 `accepted`; `relay-api.md` lacuna 12 e kit do steward atualizados. O `skip` do aviso de corte no `GET` segue aberto. Sem bump de SW.
### Correção: sinalização (`signaling.py`) com a mesma política de origem do relay completo (R6)
- Fim do `Access-Control-Allow-Origin: *` e do `Allow-Headers: *`: o CORS usa `request_guard.cors_allow_origin` (valor da lista, `Vary: Origin` sempre, nada de `Allow-*` para origem estranha). O handshake do WebSocket recusa com `403` `Origin` fora da lista ou com caractere de controle; sem `Origin` (cliente nativo, nó Linux) segue permitido. App no GitHub Pages/Cloudflare Pages e `localhost` continuam conectando. Testes: `relay/test_signaling_origem.py` (10); `test_signaling.py` não afirma mais `*`. Sem bump de SW.
### Segurança: contêiner do relay roda como `vox` (não-root), sem senha de modelo no coturn e portas no host só em loopback
- `relay/Dockerfile`: usuário `vox` (uid 10001), `USER vox`, `VOLUME` para `/app/.cache` e `/app/.inbox` (dono `vox`), `HEALTHCHECK` com stdlib em `/health`. A sinalização continua em `0.0.0.0` só dentro do contêiner.
- `relay/deploy/docker-compose.yml`: portas 3921 e 3920 publicadas em `127.0.0.1` por padrão (`VOX_SIGNALING_BIND` / `VOX_RELAY_BIND` para abrir de propósito) e healthcheck por serviço.
- `relay/deploy/turnserver.conf`: senha de modelo trocada por placeholder `__DEFINIR_SENHA_TURN__` (coturn recusa autenticação até o runbook definir a credencial real).
- `relay/render.yaml`: comentário sobre `VOX_RELAY_TRUST_PROXY_HOPS` não definido; valor é decisão do dono do deploy.
- Testes: `relay/test_infra_layout.py` (+4: USER não-root, HEALTHCHECK, sem senha no turnserver, publicação só em loopback). Build da imagem não rodado aqui (Docker indisponível): NOT RUN. Sem bump de SW.
### Docs: divergências doc × código (HARDENING, ADR-002, ADR-021, release-metadata)
- `HARDENING.md`: dívida de camadas é 0 (`layers-debt.json` com `violations: []`); ADR-002 ganha emenda 1 (relay `POST /oauth/exchange`); ADR-021 status "implementado, §2.6 aberta"; `release-metadata.json` e README regenerados (315e334, 1962 JS + 244 Python).
### Correção: CSP — `frame-src` vira lista explícita (R7 da revisão DevSecOps)
- `client/index.html` e `client/_headers`: `frame-src 'self' blob: https:` passa a `'self' blob:` + `accounts.google.com`, `www.facebook.com`, `web.facebook.com`, `staticxx.facebook.com` (os únicos iframes de rede são os dos SDKs de `oauth-profile.js`; os cartuchos usam `srcdoc`).
- Mantidos de propósito: `script-src` com `accounts.google.com` e `connect.facebook.net` (`signInWithGoogle`/`signInWithMeta*` ainda carregam esses scripts quando o operador configura `oauth.json`); `connect-src https: wss:` (relay, gateway, PDS Bluesky e Turbo digitados pela pessoa); `img-src`/`media-src https:` (avatar e mídia de posts vêm de URL remota arbitrária).
- `tests/csp.test.js`: 2 testes novos (`frame-src` sem `https:` solto; `script-src` só com hosts que o código ainda usa).

### Documentação: RFC 0002 propõe autenticar o snapshot do relay cego (lacuna 12 do `relay-api.md`)
- `docs/rfc/0002-snapshot-autenticado-do-relay-cego.md`: prova de dono por cabeçalho no padrão do ADR-027, teto de salto de `coveredSerial` e `epoch`, idempotência, modos `compat`/`enforce`, ataques e testes que fecham os `skip`. **Só proposta, sem código** (`relay/*.py` intocado); decisões D1–D7 pendentes do dono. `docs/specs/relay-api.md` marca a lacuna 12 como proposta. Sem bump de SW.
### Docs: runbook de TURN em produção e segundo nó de sinalização (R10)
- `docs/operations/turn-e-segundo-no.md`: estado medido, caminho A (Worker Cloudflare), caminho B (coturn), segundo nó com failover e variáveis do relay, checklists e decisões do dono. Só documento; limites de free tier marcados NÃO VERIFICADO. Sem bump de SW.
### Correção: gossip P2P com teto de tamanho, tipo só de lista e sincronização que não amplifica banda (R3)
- `client/js/peers.js`: mensagem acima de 1 MiB, post/edição/lápide acima de 512 KiB e cartão acima de 64 KiB são descartados em silêncio e contados (`getGossipDropCounts()`: `oversizedMessage`, `oversizedItem`, `oversizedProfileCard`, `unknownType`); tipos vêm de um `Map` (antes `obj[type]`: `"__proto__"` derrubava `handleVoxMessage`). Constantes e contadores em `peers-gossip-profile.js` (já no precache do SW).
- `client/js/peer-sync.js`: `nonce` e hashes só valem como texto; `SYNC_WANT` só é servido uma vez e só com o nonce do nosso inventário; `loadBlob` que lança deixa o post ir sem blob. `post-supersede.js`: lápide só com `ts` também vale. Testes: os 8 `test.todo` de `p2p-gossip-malicioso` e `peer-sync-malicioso` viraram testes (+2 novos). Sem bump de SW.
### Correção (R1, cripto): transporte Nostr verifica assinatura e não deixa tomar o `peerId` de outro
- `client/js/nostr-transport.js`: `handleEvent` confere formato, kind, sala, destinatário e frescor (±10 min) e depois `verifyEvent` (id + Schnorr) antes de qualquer efeito. O `hello` não ganhou campo: a assinatura do próprio evento cobre pubkey, sala e `peerId`. O primeiro pubkey de um `peerId` vale em `hello`, `peer-info`, `offer`, `answer` e `ice` (antes uma `offer` com `from` alheio sobrescrevia o par). `peer-info` valida tipo e tamanho de `address` (≤256) e `dmPub` (objeto ≤4096 em JSON); evento acima de 128 KiB e `peerId` acima de 128 caracteres são descartados. `b64` deixa de estourar a pilha com payload grande.
- `client/js/nostr-event.js`: `isFreshEvent` e `createSeenWindow` (ids só de eventos verificados, teto 4096 e prazo de 20 min); a janela antiga de 2000 ids era esvaziável por eventos sem assinatura.
- `client/js/nostr-signaling.js`: candidato precisa ser `wss://` com host e sem credenciais; `ws://` e `wss://` vazio saem.
- Testes: os seis `test.todo` de bug de `tests/assinaturas-e-sinais-malicioso.test.js` viraram testes normais, mais seis novos ali e dois em `tests/nostr-event.test.js`. Pendente (arquivo de outra sessão): `getNostrRelays` em `webrtc-peer.js` ainda repassa `ws://` ao transporte. Sem bump de SW.
### Arquitetura: catraca de ciclos de import (ADR-035 §3.4); ciclo `identity/inbox-backup` ↔ `own-posts` desfeito
- `scripts/cycles-audit.mjs` + `cycles-lib.mjs` (chamado por `npm run audit:layers`): componentes fortemente conexos do grafo de imports estáticos por AST; baseline em `scripts/cycles-debt.json` (1 componente de 3 módulos, só desce). `inbox-backup.js` carrega `own-posts.js` por `import()` (sem mudar comportamento). Testes: `tests/cycles-audit.test.js` (4). Sem bump de SW.
### Correção: `Access-Control-Allow-Origin` sai de constante, não do cabeçalho `Origin` (CodeQL 283, py/http-response-splitting)
- `request_guard.cors_allow_origin` devolve a entrada correspondente de `APP_ORIGINS` / `VOX_RELAY_ALLOWED_ORIGINS` (ou a origem de loopback reconstruída de esquema e nome fixos e porta numérica) em vez de ecoar o texto recebido, e recusa origem com CR, LF, tab, espaço, NUL ou outro caractere de controle antes de comparar. Origem de loopback com caminho, usuário ou porta inválida deixa de receber CORS. Testes: `relay/test_cors_origens.py` (13). Sem bump de SW.
### Correção: busca upstream de transação só com id já validado (CodeQL 287)
- `relay/server.py`: `_fetch_transaction` recusa imediatamente se `is_tx_id` falhar (43 caracteres, conjunto fixo), antes de montar o URL nos gateways da lista fechada. Sem bump de SW.
### Correção: caminho do cofre na memória central via `safe_path.child_of` (CodeQL path-injection)
- `relay/vault_store.py`: arquivo `vaults/<id>.json` só é resolvido com `child_of` após validar o nome. Sem bump de SW.
### Correção: e-mail e Senha Soberana fora de `sessionStorage` (CodeQL 282 / 284)
- `app/onboarding-email.js`: o rascunho (`vox-genesis-resume-v1`) guarda só passo, nome e sinalizadores; `pass` e `email` são descartados em `writeGenesisResume`. Após recarregar, e-mail e senha voltam vazios (foco no primeiro campo do passo); na espera da malha a pessoa preenche os dois de novo e o pedido continua pelo endereço em `loadMeshPending`. `readGenesisResume` regrava rascunhos antigos que ainda tinham segredo ou e-mail. Testes: `tests/onboarding-reload-keyboard.test.js`. Sem bump de SW.
### Refatoração: nome externo vira caminho só por `relay/safe_path.py` (alertas CodeQL `py/path-injection` 266–281)
- Novo `child_of(raiz, nome, é_válido)`: validador de caracteres e tamanho (sem regex) como primeira porta e `realpath` do filho com `startswith(realpath(raiz) + os.sep)` como segunda; recusa com `ValueError` (inclui symlink para fora da raiz). Usado em `blind_relay.py` (canal, envelopes, snapshot), `inbox.py` (caixa e mensagem) e `server.py` (`/tx/`, `/vox/index/`, `POST /vox/mirror`). `TX_ID_REGEX` e os demais padrões viram funções de conjunto de caracteres (`is_tx_id`, `is_index_name`, `_is_stored_name`); o `$` aceitava `\n` final. Respostas HTTP iguais; `inbox` com endereço só de símbolos (ex. `!!!`) deixa de gravar na raiz da caixa e passa a recusar. CodeQL não foi rodado localmente: a prova é o job do CI. Nome acima de 255 caracteres é recusado antes do validador e nenhuma regex toca texto externo (`py/polynomial-redos`, alertas 285 e 286). Testes: `relay/test_safe_path.py` (17). Sem bump de SW.
### CI: `red-on-base` só roda contra a base em PR `fix:`; teste de importar posts não depende de turnos do loop
- `scripts/red-on-base.mjs`: PR que não é `fix:` (inclusive `release:` para `main`) não executa os testes novos contra a base; antes o job estourava 10 min com testes que travam na base. O veredito `info` agora diz que não rodou.
- `tests/app-own-posts-ui.test.js`: `importar: arquivo da própria conta…` espera a condição (`waitFor`) em vez de 20 `setImmediate`, que falhava no Node 24 do CI.
### Correção: CORS do relay completo reflete só origem permitida (THREAT-MODEL T32)
- `relay/server.py` deixa de mandar `Access-Control-Allow-Origin: *`: reflete a origem só se for do app (GitHub Pages, Cloudflare Pages), `localhost`/`127.0.0.1` ou de `VOX_RELAY_ALLOWED_ORIGINS`, e sempre manda `Vary: Origin`. Origem estranha ou ausente não recebe `Allow-Origin`, `Allow-Methods`, `Allow-Headers` nem `Allow-Private-Network` (preflight incluso). Testes: `relay/test_cors_origens.py` (9). Pendente: `signaling.py` (só saúde) e `ZeroCentralMemory.cs` ainda usam `*`. Sem bump de SW.
### Correção e testes: transporte Nostr não lança com evento malformado; 15 suítes resgatadas das sessões S30
- `client/js/nostr-transport.js`: `tagValue` aceita evento sem lista de tags ou tag que não é lista (antes `TypeError`).
- Testes novos (dados das sessões Claude da rodada S30, que não tinham equivalente em `develop`): `app-*` (5), `assinaturas-e-sinais-malicioso`, `p2p-gossip-malicioso`, `peer-sync-malicioso`, `boot-scripts`, `qr-url-gf`, `repost-index`, `cofre-envelope-adversarial`, `cofre-link-e-backup-adversarial`, `identidade-chaves-adversarial`. Bugs conhecidos entram como `test.todo`.
### Correção: teto global de conexões no servidor de sinalização
- `relay/signaling.py`: `ThreadedTCPServer` passa a limitar conexões simultâneas (padrão 64, `VOX_SIGNAL_MAX_CONNECTIONS`); acima do teto a conexão nova é fechada na hora, no mesmo padrão de `VoxRelayServer`. Limites por IP (`signal`, `signal_msg`) inalterados. Testes: `relay/test_signaling_connection_cap.py` (5). Sem bump de SW.
### Correção: backpressure do chunked-transfer não deixa setInterval nem listeners pendurados
- `waitForBackpressure` centraliza limpeza do poll (`BACKPRESSURE_POLL_MS`), remove listeners de `bufferedamountlow` / `close` / `error` e honora `AbortSignal`; `sendChunksWithBackpressure` aceita `options.signal` e `ChunkReassembler.dispose()` solta transferências parciais. Sem bump de SW. Testes: `tests/chunked-transfer-timers.test.js`.
### Acessibilidade: alvos de toque ≥44px no compose, nav e ações de post (S30-S12)
- Composer inline (ícones de anexo e **Postar**), abas da sidebar com `pointer: coarse`, curtir/comentar/salvar no feed e overlay de foto passam a `min-height`/`min-width` de 44px só em toque ou viewport ≤767px; botões primários do compositor Ágora (`agora-btn`) e fechar gaveta (`agora-icon-btn`) no mesmo critério. Desktop com mouse mantém densidade anterior. Sem bump de SW — checagem manual: DevTools modo responsivo + inspecionar caixa de toque nos três fluxos.
### Correção: clickjacking no GitHub Pages (THREAT-MODEL T33)
- `client/boot-frame-guard.js` (script estático fora de `client/js/` para não exigir entrada no precache do SW): no boot, se a página não é a janela de topo, esconde o shell e mostra aviso com link `target="_top"`. Testes: `tests/boot-frame-guard.test.js`.
### Correção: toasts anunciam por aria-live sem roubar foco
- `showToast` atualiza regiões `vox-toast-status` (`polite`) e `vox-toast-alert` (`assertive` em erros); o balão visual fica com `aria-hidden`. O shell injeta as regiões no markup. Testes: `tests/toast-live-region.test.js`. Sem bump de SW.
### Correção: integridade e timeout do carregador arweave (S27)
- `client/js/arweave-lib.js` exporta o sha384 do inventário, valida o timeout HTTP (1–120 000 ms) e confere o bundle vendorizado antes do `import()`, alinhado a `docs/DEPENDENCIAS.md`. Testes: `tests/arweave-integridade.test.js`. Sem bump de SW (comportamento só em caminhos Arweave já raros com `arweaveUpload` desligado).
### Acessibilidade: foco do teclado após publicar no compositor
- Após publicação bem-sucedida, o foco vai para o gatilho recolhido do feed ou para a região de anúncio da etapa de revisão (compositor em etapas, resposta e feira). Testes: `tests/compose-focus-after-publish.test.js`. Sem bump de SW.
### Correção: preso de foco em modais e menu ⋯ (S30-S9)
- Módulo reutilizável `client/js/render/focus-trap.js`: Tab e Shift+Tab circulam dentro do diálogo; ao fechar, o foco volta a quem abriu.
- `modal-host` liga o preso quando o contêiner ganha conteúdo; `clearModalHost` desliga e restaura o foco.
- Menu ⋯ da publicação (`post-more-menu`) usa o mesmo preso enquanto a folha está aberta.
- Testes: `tests/focus-trap.test.js` (DOM falso em Node). Sem bump de SW.
### Acessibilidade: alt significativo ou decorativo em imagens do feed, lightbox e compositor
- Posts com legenda visível passam a usar `alt=""` na hero (evita repetir título/corpo para leitores de tela); `imageAlt` explícito, foto sem legenda e prévia do compositor inline seguem regras dedicadas (`photo-chrome.js`, `composer-media.js`, `post-media-lightbox.js`). Testes: `tests/image-alt.test.js`. Sem bump de SW.
### Testes: esperas fixas em suíte legada trocadas por timers simulados ou awaits
- Nove arquivos em `tests/` (`node-health-api`, `contact-notify`, `dom-delegates`, `mesh-vault-ui`, `webrtc`, `chunked-transfer`, `signaling-telemetry`, `nostr-ephemeral-relay`) deixam de usar `setTimeout` real onde dava para manter o comportamento com `mock.timers`, microtarefas, `setImmediate` ou awaits explícitos (`peer-sync.test.js` mantém 50 ms: inventário é disparado sem `await` em `announce`). `tests/setup.js` intocado. Sem bump de SW.
### Testes: login com rede ruim (LT-02 resto, S30-S7)
- `tests/login-rede-ruim.test.js`: relay falso por `fetch` (fora do ar, 5xx, JSON ilegível, lixo, queda no meio); criar e restaurar cofre v2 com cripto real; mensagens honestas (LAN-21) e avisos de `handleRestoreFailure` na volta sem servidor ou com cofre corrompido; separa 5xx de “sem servidor”. Pendência anotada: `probeVaultUrl` sem timeout (S3 / `fetch-timeout`).

### Correção: GET do cofre com corpo ilegível não finge “sem servidor”
- `client/js/vault/vault-store.js` (`probeVaultUrl`): quando o relay responde HTTP 200 mas o JSON quebra, o servidor conta como alcançado (`reachable: true`) em vez de offline; a volta não marca `noServer` e a tela não pede link do e-mail à toa. Prova: `tests/login-rede-ruim.test.js` (red-on-base). Sem bump de SW.
### Correção: conta e rota sincronizadas entre abas (S30-S5)
- Quando a conta ativa ou o hash mudam em outra aba do mesmo origin, esta aba recarrega a identidade a partir do `localStorage` (`switchActiveAccount` / `ensureLocalAccount`) e repinta a rota, sem criar conta nova. Canal `vox-tab-sync-v0` para hash; `storage` para chaves de identidade. Boot em `initGossipListeners` via `client/js/identity/tab-sync.js` (sem entrada no service worker). Testes: `tests/tab-sync.test.js`.
### Documentação: glossário pt-BR da interface (S30-S25)
- [GLOSSARIO.md](./docs/GLOSSARIO.md): linguagem leiga para termos da UI (conta, cofre, malha, par, guardiões, steward, mensagens, comunidades). Entrada no [índice docs/](./docs/README.md). Sem código e sem bump de SW.
### Documentação: ROADMAP alinhado ao `develop` (login, DM, timeout, render)
- `docs/ROADMAP.md`: cabeçalho **Revisado** em 18/11/2026; *Onde estamos* e **REV-09** com prazos no `relay/signaling.py`; **REV-14** com passo 4 (ADR-037); lacunas **LT-02,06,07,09** e **LT-01,03,04,05,08,10** em *Concluído*; **DOC-04** e **PM-115** com evidência de testes de render/DM. Sem código e sem bump de SW.
### Correção: datas em pt-BR centralizadas e sem "Invalid Date"
- `client/js/shared/date-format.js` concentra `parseInstant` e formatação pt-BR (curta, por extenso e só data). Call sites em `render/util.js`, `aviso.js`, `render/aviso.js`, `app/sorteio-flow.js`, `app/natural-mod-flow.js` e `email-kit.js` deixam de chamar `toLocaleString`/`toLocaleDateString` soltos; instantâneo inválido vira texto vazio. Testes: `tests/date-format.test.js`. Sem bump de SW.
### Correção: registro do service worker sem erro engolido (S30-S28)
- `client/js/boot-sw.js`: falha ao registrar `./sw.js` passa a ir para `console.warn` em vez de um `catch` vazio; o app continua sem offline naquele aparelho, mas fica rastreável em diagnóstico. Sem bump de SW (só o boot).
- Testes: `tests/boot-sw.test.js`.
### Correção: jargão nas telas de status, pacto e i18n (S30-S15)
- `#/status`, pacto de boas-vindas e `i18n-pt-br.js` passam a usar português claro alinhado ao glossário da interface (malha, aparelhos, servidor comunitário), sem `gossip`, `verifyPayload`, `IndexedDB` ou `PM-18` na superfície. Algoritmo da conta (`P-256`) permanece visível na tela de status.
- Testes: `tests/jargao-ui.test.js` (novo, 4 casos; falham na base por asserção). Sem bump de SW.
### Testes: LT-08 E2E de login sem falso verde (S30-S2)
- `scripts/login-e2e.mjs`: exit 1 em falha real; `pageerror` do Chromium passa a ser asserção (antes só acumulava); import do Playwright sem `catch` mudo; variáveis `PLAYWRIGHT_CORE_PATH` e `CHROMIUM_EXECUTABLE_PATH` documentadas no cabeçalho.
### Testes: fumaça offline no navegador (S30)
- `scripts/offline-e2e.mjs`: Chromium headless, só loopback; após precache do Service Worker, emula offline e recarrega (servidor local inalcançável), classifica falha de rede como `offline` e cria conta só com nome com chip **Offline** visível. Manual do mantenedor (fora do CI), mesmo modelo que `scripts/login-e2e.mjs`. Sem bump de SW.
### Testes: lacunas em `client/js/app/` (S30-S18)
- Novos: `tests/navigation.test.js` (desvio `setRoute`/`route`), `tests/context-shell.test.js` (`makeShellProps`, quarentena no compartilhar), `tests/route-wire.test.js` (`wireRoute`, `routeImpl`, `routeTitle` e `#/settings/network`). Sem bump de SW.
### Testes: lacunas S30-S21 (`short-id`, `post-supersede`)
- `tests/short-id.test.js`: encurtamento de `vx_`, `0x`, `did:` e conta oficial para rótulo.
- `tests/post-supersede.test.js`: `isSupersededLocally` com lápide, versão local mais nova e choque de autor. Sem bump de SW.
### Testes: malha — inventário peer-sync, tetos PM-52 e ingestão de cache-manifest
- `tests/peer-sync-wants.test.js`: `computeWants`, `inventoryMessage` e ordem de `messagesForWant` (remoções antes de posts e cartões).
- `tests/peers-settings-cap.test.js`: `clampCellularCapMb`, `canServeNow` (Wi-Fi, `wifiOnly`, teto no 4G) e normalização ao salvar preferências.
- `tests/peers-cache-manifest-guard.test.js`: ingestão rejeita formato, assinatura e `communityId` divergente; manifesto antigo não sobrescreve o mais novo; pins de várias comunidades viram prioridade WANT. Sem bump de SW.
### Testes: feed, revisão e canal (`render/`)
- `tests/render-feed-review-channel.test.js`: painel de comentários e composer aninhado escapam ids hostis; quarentena local desabilita compartilhar com `data-id` seguro; pílula "em revisão" e shells do canal. Complementa PR #232 (dm, pauta, tag-polis). Sem bump de SW.
### Testes: cofre no armazenamento e limpeza local (S19)
- `tests/vault-store-adversarial.test.js`: cópia local revogada não expõe registro; JSON corrompido no aparelho cede ao cofre remoto mais novo; gravação local/remota e revogação com marca `revoked`.
- `tests/account-backup-wrap-adversarial.test.js`: `peekBackupKind`, senha vazia, adulteração do envelope e iteração fora da faixa no wrap do arquivo de soberania.
- `tests/local-wipe-adversarial.test.js`: confirmação dupla, política de chaves pessoais vs neutras e tolerância à ausência de `indexedDB`. Sem bump de SW.

### Correção: relay cego não perde deltas no cold boot; memória central confere item e blob
- **Snapshot apaga por serial, não por timestamp:** só somem os envelopes com `0 < serial <= coveredSerial`; antes, um delta com relógio atrasado e serial acima da cobertura era apagado em silêncio. Snapshot que recua `coveredSerial` agora dá `400` (abriria um buraco). Sem `coveredSerial` nada é apagado (vale o TTL de 7 dias).
- **Listagem:** com `since_serial` a ordem é por serial, então a página cortada em 100 é contígua e o cliente pagina sem pular itens. Arquivo ruim no disco (serial/timestamp fora do formato) não derruba mais a listagem do canal; `serial`/`timestamp` inválidos na entrada dão `400`.
- **Ids de envelope:** derivados do conteúdo (`env_<ts>_<sha256>`); antes, mesmo timestamp com nonce vazio ou igual nos 16 primeiros caracteres sobrescrevia o envelope anterior de outro remetente. Reenvio idêntico é idempotente e não renova a validade.
- **Memória central:** `MAX_ITEM_BYTES` (512 KB) passa a valer para post, perfil, tombstone e manifesto; o SHA-256 do blob é conferido contra `hash` (mesma regra do `computeBlobHash` do cliente), então lixo sob hash alheio deixa de bloquear o blob verdadeiro.
- **Só documentado (mudança de contrato):** snapshot sem autenticação e `GET` sem aviso de corte em 100 ([relay-api.md](./docs/specs/relay-api.md), "Mudanças de contrato pendentes"). Testes: `relay/test_blind_relay_adversarial.py`, `relay/test_central_memory_limites.py`. Teste alterado de propósito: `test_store_snapshot_and_prune_deltas` (poda por serial) e fixtures de blob em `test_server.py` e `test_relay_limites_e_rotas.py` (hash agora confere). Sem bump de SW.
### Correção: storage corrompido nos guardiões, na trava de chaves e nas saídas (rodada 2)
- `guardians.js`, `key-lock.js`, `account-exit.js` e `identity-seed.js` leem o `localStorage` pelos helpers comuns de `identity/keystore.js` (`readStoredRecord`, `writeStoredJson`, `ownRecord`): array, número, string, null, `__proto__` e JSON inválido contam como vazio, sem misturar chaves de índice no mapa nem apagar o que é válido; entradas e divisões malformadas são ignoradas.
- Cota cheia não lança nem finge: `storeHeldShare`, `applyReceipt` e `recordOwnerSplit` devolvem `false`, `dropHeldShare` devolve `null`, `lockKeys` devolve `null` (a cópia anterior segue valendo) e `sendGuardianShares` responde `storage-full` com aviso na tela. Testes: `tests/storage-corrupt-2.test.js`. Casos de `local-account.js` ficam como `todo` no mesmo arquivo.
### Correção: relay atende várias conexões e o 413 chega legível
- `relay/server.py` usava `HTTPServer` (uma conexão por vez, sem prazo de socket): um cliente lento travava todos. Agora é `VoxRelayServer` (`ThreadingHTTPServer`, threads daemon, teto de 64 conexões em `VOX_RELAY_MAX_CONNECTIONS`) e cada leitura/escrita tem prazo de 10 s (`VOX_RELAY_SOCKET_TIMEOUT`). `inbox.py` e `vault_store.save_vault` ganharam lock (um leitor podia ver o JSON pela metade e apagar a mensagem; dois pedidos simultâneos podiam virar os dois dono do mesmo cofre).
- Respostas 413/429 fechavam sem ler o corpo e o cliente recebia reset (erro 10053 no Windows). Agora toda resposta traz `Content-Length` e `Connection: close`, e o relay drena até 1 MiB (máx. 2 s) do corpo pendente antes de fechar. `blind_relay.store_envelope` passa a sanear o `nonce` do envelope (virava parte do nome do arquivo; com `../` ou `\` escapava do diretório do canal). Testes: `relay/test_relay_threading.py` (10). Sem bump de SW.
### Correção: "Apagar conta local" apaga de fato e só diz "apagadas" quando apagou
- Sai também a credencial TURN própria (`vox-custom-turn-config`) e o cache de apelidos→endereço (`vox-handles-cache`); antes ambos ficavam na lista de "neutros". O cofre de chaves (`keystore.js`) fecha cada conexão ao terminar a operação, atende o aviso de versão e `closeKeystore()` solta tudo (e esquece a chave do aparelho em memória) antes de `deleteDatabase`; o armazém de laboratório (`vox-store-db`) também solta a conexão no aviso de versão. Banco que o navegador bloqueia (outra aba segurando) não conta mais como apagado: `wipeLocalDevice` devolve `{ complete, pending }` e o Perfil mostra aviso de erro pedindo para fechar as outras abas. Sem bump de SW (`CACHE_NAME` só no release). Testes: `tests/device-wipe.test.js`.

### Infra: `vox-relay` do docker-compose sobe e `release-binarios` só escreve no release
- `relay/Dockerfile` copia todos os módulos para `/app/relay/` (pacote, `PYTHONPATH=/app`) em vez de quatro arquivos soltos; o `server.py` (que faz `from relay import ...`) passa a subir com `python -m relay.server`. O CMD padrão segue sendo só o sinalizador (`relay/signaling.py`), usado por Render/HF. `relay/.dockerignore` deixa os `test_*.py` de fora; o compose aponta cache e caixa de entrada para os volumes (`VOX_RELAY_CACHE_DIR`, `VOX_RELAY_INBOX_DIR`).
- `release-binarios.yml`: o build roda com `contents: read` (inclusive em `pull_request`); `contents: write`, `id-token` e `attestations` ficam no job `publicar`, que não roda em PR. Sem mudança no SW.
### Correção: cartão de contexto da DM revalidado na tela e na restauração do backup
- A restauração do backup no e-mail gravava o cartão, a citação e a foto da DM crus, e a tela os lia crus: `href` externo ou `javascript:`, foto por URL externa (pixel de rastreio) e campos de 1 MB passavam. Agora `sanitizeStoredDm` normaliza na restauração e `render/dm.js` revalida na leitura (cobre também linhas já gravadas). `id`, `pixKey`, `communityId` e autor da citação acima de 200 caracteres são descartados, não cortados. Testes: `tests/dm-card-restore-adversarial.test.js`.
### Acessibilidade: título e foco por rota; botões só com ícone rotulados
- O roteador (`routeImpl`) passa a definir `document.title` como "Tela · Vox" e mover o foco para o h1 da tela (`tabindex=-1`) (`routeTitle` em `route-parse.js`, `announceRoute` em `route.js`). Botão de ocultar resposta (🛡️) e de remover conta do cofre (✕) ganham `aria-label`. Testes: `tests/a11y-rotas-botoes.test.js`. Sem mudança em `sw.js` (CACHE_NAME fica para o release).
### Correção: apagar conta no meio da criação não traz a conta de volta
- `wipeLocalAccount` passa a incrementar uma época e soltar a criação em voo de `ensureLocalAccount`; a criação confere a época antes de gravar conta, chave de DM e entrada no cofre local e, se o wipe rodou no meio, desfaz a semente e a chave de DM que já tinha gravado. Quem esperava recebe a conta nova, nunca a apagada; chamada feita depois do wipe não entra mais na criação antiga. Duas abas (conta que ressuscita na outra aba) continua fora. `client/sw.js` e `CACHE_NAME` não mudaram. Testes: `tests/local-account-wipe-race.test.js`.
### Correção: vazamentos de WebSocket de sinalização e de listener no lab Open Frames
- `connectSignaling` reaproveita o socket vivo da mesma URL (ou solta e fecha o antigo) em vez de abrir um novo a cada `savePeerSettings`/`initWebRtc`, inclusive em chamadas concorrentes. O lab Open Frames remove o listener `message` ao remontar e ao sair da rota (`hashchange`). `client/sw.js` intocado (CACHE_NAME só no release). Testes: `tests/vazamentos-ws-labs.test.js`.
### Documentação: PRs mesclados que não tinham linha (#181–#218)
Entradas acrescentadas por conferência dos PRs mesclados em `develop` com este arquivo. Só acréscimo; nada reescrito. Os PRs anteriores ao #177 já entram por tema nas seções abaixo. Sem bump de SW.
- **Relay:** rate limit por IP em token bucket, por classe de endpoint (`mailbox`, `beacon`, `write`, `signal`, `signal_msg`), com 429 e `Retry-After` (`relay/rate_limit.py`, #203). Testes de `GET /`, `/status`, `/ping` e `/peer/beacon` (`relay/test_relay_get_endpoints.py`, 7 casos, #194).
- **Segurança e identidade:** "Apagar conta local" passa a apagar toda chave `vox-`/`vox_`/`vox.` do storage (exceto lista de preferências neutras) e os bancos IndexedDB `vox-cache-db`, `vox-keystore` e `vox-store-db` (`identity/local-wipe.js`, #197).
- **DMs:** `tests/dm-adversarial.test.js` (33 casos) e 5 correções pequenas que eles provaram necessárias (#202).
- **Cofre na malha:** testes de relógio nas bordas de 5 min, 24 h e 72 h (LT-05, `tests/mesh-vault-clock.test.js`, 8 casos, #189) e testes adversariais com correções pequenas em `vault/*` e `mesh-vault-flow.js` (#218).
- **Plano de testes do login:** LT-02 falhas de rede (`tests/login-network-faults.test.js`, 7 casos, #207), LT-04 propriedades com semente fixa (#208), LT-08 E2E em navegador local, manual do mantenedor (`scripts/login-e2e.mjs`, #198); matriz do plano atualizada (#216).
- **Testes de rota:** `#/communities` (`tests/route-communities.test.js`, #195).
- **ADR:** emendas de revisão dos ADR-034, 035 e 036, sem mudar status (#181).
- **Documentação:** JSDoc do lote 5, `client/js/render` (#215); 9 âncoras `#L` corrigidas no dossiê arquivado (#191); 4 contradições entre specs, ROADMAP e código (embed, moderador natural, mochila, matriz do CI) (#192); escolha de modelo e esforço por tarefa no método de agentes (#199); fluxo de PR para `develop` no `operacao-protocolo-integracao.md` (#206).

### Documentação: modelo de ameaças com cinco ameaças abertas (T30–T34)
- [THREAT-MODEL.md](./docs/THREAT-MODEL.md): slowloris no relay, 413 sem drenar o corpo, CORS `*` em GETs sem auth, GitHub Pages sem cabeçalhos de segurança e endereço do cofre v1 sem sal; cada uma com arquivo:linha e mitigação proposta. Só docs; sem bump de SW.
### Documentação: sub-itens abertos de LT-06 e LT-07 no plano de testes do login
- `docs/process/plano-testes-login.md` §5.1 lista, com arquivo:linha, os achados abertos de duas abas e de recarga/teclado. Só documentação; sem correção prometida.

### Docs: relay-api §6 alinhado ao rate limit real e `VOX_RELAY_TRUST_PROXY_HOPS` por deploy
- Referências de linha atualizadas, `signal_msg` descarta sem resposta e por IP, riscos de hops baixo (balde único, caso do nó Render hoje com 0) e alto (spoofing de `X-Forwarded-For`) e valor por host. `client/sw.js` intocado.

### Correção: `fetch` sem prazo ganha timeout (`fetch-timeout.js`)
- Helper `fetchWithTimeout` (AbortController + prazo padrão 8 s, aceita `signal` externo, rejeita mesmo se o `fetch` ignorar o signal). Migrados `central-memory`, `graphql` (inclui `gateways.json`), `upload` e `turn-credentials` (rede muda cai na espera padrão). `central-memory-hydrate` e `memory-server-choice` não fazem `fetch` direto. Teste: `tests/fetch-timeout.test.js`. Release: se o módulo novo entrar no precache, incluir `fetch-timeout.js` em `client/sw.js` (não tocado aqui).
### Correção: erros engolidos na DM não perdem mais chave nem mensagem
- `ensureDmKeys` e a caixa de saída guardam o texto ilegível em `*-ilegivel` antes de regravar; a mensagem vencida só sai da caixa depois de marcada "Não entregue"; `dispatchSealedEnvelope` devolve `failed` quando nem a caixa guardou; DM direta que não abre, reação não enviada e backup que não monta agora avisam a pessoa. Testes: `tests/dm-erros-engolidos.test.js`.

### Correção: avisa no passo de criação quando a conta não grava no aparelho
- `ensureLocalAccount` registra falha de quota/bloqueio e o onboarding mostra aviso em `#oauth-enrich-error` sem travar o fluxo. Testes: `tests/local-account-storage-full.test.js`, `tests/onboarding-steps.test.js`.

### Correção: storage corrompido (JSON não-objeto) não quebra malha nem conta
- Leitores das cópias na malha e das sementes ignoram JSON que não é objeto (top-level e, nas cópias, cada entrada inválida); mesmo tratamento que chave ausente ou JSON inválido. Testes: `tests/storage-corrupt.test.js`.

### Correção: foco no campo certo após erro na entrada (LT-07)
- `setOAuthEnrichError` aceita `focusId` opcional; `validateEmailEntryIssue` aponta nome, e-mail ou senha conforme a falha. Testes: `tests/onboarding-steps.test.js`.

### Correção: entrada retoma após recarga (LT-07)
- Rascunho da criação de conta e espera do cofre na malha voltam no `sessionStorage` após recarregar a página; o pedido à malha continua pelo endereço já gravado. Foco inicial na tela da frase; cartão de impressão fora da ordem de Tab. Testes: `tests/onboarding-reload-keyboard.test.js`.

### Correção: relay — espelho recusa corpo grande cedo
- `POST /vox/mirror` compara `Content-Length` com o teto de 256 KiB antes de ler o corpo e responde 413 com `mirror.body_too_large`, alinhado ao restante dos handlers de escrita.

### Correção: uma só conta quando `ensureLocalAccount` corre em paralelo
- Chamadas simultâneas com armazenamento vazio compartilham a mesma criação em voo e o mesmo `routeId` persistido. Teste: `tests/local-account-race.test.js`.

### Correção: acessibilidade do login (cofre na malha e "Já tenho conta")
- Faixa "Foi você?" é anunciada quando aparece (`role="alert"`, em vez de `alertdialog`); depois de responder, o foco vai para a próxima faixa ou para um lugar estável, e não cai no `body` (WCAG 4.1.3 e 2.4.3). Região de status da malha fica sempre no DOM, vazia até ter texto; erro de "Já tenho conta" sem `aria-live` duplicado; seta do "← Voltar" escondida do leitor. SW `v7.143`. Testes: `tests/mesh-vault-ui.test.js`.

### Documentação: ADR-039, Rust por fases (proposed)
- [ADR-039](./docs/adr/039-rust-por-fases.md) (**proposed**): mais Rust com o tempo, onde ganha em segurança, em 6 fases (fundação de CI, `vox-core` de referência, Argon2id do cofre, troca da cripto própria e ML-KEM, relay, nó nativo). A chave privada P-256 do navegador continua no WebCrypto não exportável; WebAssembly só para o que o WebCrypto não tem. Decisão A-27 em [DECISOES.md](./docs/DECISOES.md). Sem código e sem bump de SW.

### Testes: "Corrigir e-mail" revoga o endereço errado (LT-03)
- `tests/email-kit-correct.test.js`: com criptografia real e só rede/storage falsos, o e-mail errado deixa de abrir (revogado com a prova de dono), o certo com a mesma senha abre o mesmo `routeId`, a senha não vai ao `mailto:`/storage/rede, e corrigir para o mesmo e-mail não estraga nada.
- Correção: `createEmailAccountKit` recusa e-mail sem `@` antes de gravar; antes gravava o cofre novo e revogava o anterior para só então falhar ao montar o kit (a tela já barrava, a função não).

### Documentação: emenda da revisão do ADR-038
- `about` do manifesto é só o texto longo (apresentação, regras, links); título, descrição curta, foto, categoria e modo de publicação continuam só no `community_update`, para não haver duas fontes.
- O `community_update` passa a seguir o mesmo cálculo de versão do manifesto quando o v1 for implementado (futuro limitado a 10 minutos, sem volta): hoje uma atualização datada no futuro distante trava título e descrição. Testes esperados acrescentados na spec v1 §9.
- Linha "manifesto de comunidade v1 — planejado" em [FEATURES.md](./docs/FEATURES.md). Sem código, sem bump de SW.

### Documentação: ADR-038, subrede e manifesto de comunidade v1 (proposto)
- [ADR-038](./docs/adr/038-subrede-malha-e-manifesto.md) (**proposed**): a comunidade é um território assinado na malha mais um manifesto que só sugere. Mesma regra de permissão do PM-09; `issuedAt` só cresce; tema por lista fechada com contraste; módulos aceitos pela pessoa, um por um; extensões só na v2; fork é `communityId` novo.
- Spec [community-manifest-v1](./docs/specs/community-manifest-v1.md) substitui o rascunho v0. Ameaça T28 no [THREAT-MODEL](./docs/THREAT-MODEL.md), decisão A-26 e EXP-03 no ROADMAP apontando para o ADR. Sem código e sem bump de SW.

### Novidade: cofre na malha e tela única de volta (ADR-037)
- Quem entra com e-mail e senha passa a ter o cofre cifrado (o mesmo v2) copiado para até 7 laços mútuos, guardiões primeiro, que o guardam como caixa preta. Num aparelho novo, se o cofre não está em lugar nenhum, o Vox pede o cofre à malha por uma caixa cega do relay: quem guarda avisa a dona ("Foi você?") e libera depois de 24 h, ou já com "Fui eu"; "Não fui eu" veta aquele pedido. Pedido vale 72 h. Sem servidor de contas e sem criptografia nova (`client/js/vault/mesh-vault.js`, `client/js/app/mesh-vault-flow.js`, `client/js/app/mesh-vault-ui.js`).
- "Já tenho conta" vira um caminho só: e-mail, senha e Entrar; kit, frase, guardiões, QR e arquivos ficam em "Outras formas de voltar".
- Correção encontrada pelo plano de testes: "Apagar conta local" agora apaga também as cópias guardadas para outros, o pedido de volta e os avisos.
- Ameaça T27 no [THREAT-MODEL](./docs/THREAT-MODEL.md), decisão A-25 e [plano de testes do login](./docs/process/plano-testes-login.md) (invariantes, matriz por caminho e lacunas LT-01–LT-10).
- Testes: `tests/mesh-vault.test.js` (21), `tests/mesh-vault-flow.test.js` (20, vários aparelhos com relay falso e criptografia real), `tests/mesh-vault-ui.test.js` (9). SW `v7.141`.

### Documentação: aceite dos ADR-034, ADR-035 e ADR-036
- **ADR-035** passa a **accepted** (camadas e contextos; catraca `audit:layers` no CI; `vault/` e `identity/` feitos).
- **ADR-034** e **ADR-036** passam a **aceito como direção** (direção aceita pelo mantenedor; nada implementado sem RFC 0002 e LAN-18 onde couber). Atualiza [DECISOES.md](./docs/DECISOES.md) A-22–A-24. Sem bump de SW.

### Documentação: JSDoc do lote 3 (`client/js/app/`)
- JSDoc completo (cabeçalho `@file`, `@param`, `@returns`) em todos os exports dos módulos de `client/js/app/` listados na dívida de documentação. Só comentários mudaram. `npm run audit:docs -- --prune` reduz a dívida de 1.602 para 1.392 achados. Sem bump de SW (comportamento igual).

### Correção: replicação no Bluesky por login leva o link do post
- Com a conta do Bluesky ligada por login (OAuth), a replicação automática montava o texto com um campo `url` que a carga não tem, e o link canônico do post sumia. Agora os dois caminhos (login e App Password) usam o mesmo texto: título, corpo e link, até 295 caracteres (`linked-accounts.js`).
- Testes: `tests/bsky-oauth-replication-link.test.js` (novo, 2 casos; os 2 falham no código de antes). SW `v7.140`.

### Documentação: JSDoc do lote 2 (malha, WebRTC, contas vinculadas e cache)
- JSDoc completo (descrição, `@param`, `@returns`) em todos os exports de `peers.js`, `webrtc-peer.js`, `linked-accounts.js` e `cache-node.js`, mais o cabeçalho `@file` de `peers.js` e de `cache-node.js` (que tinha só um comentário de linha). Só comentários mudaram: os tokens de código dos quatro arquivos são idênticos aos de antes. A dívida de `audit:docs` cai de 1.736 para 1.602 achados (`scripts/docs-debt.json`, `--prune`). Sem bump de SW (comportamento igual).

### Documentação: JSDoc do lote 1 (moderação e sincronização)
- JSDoc completo (descrição, `@param`, `@returns`) em todos os exports de `moderation.js`, `peer-sync.js`, `report-review.js` e `vox-link.js`, mais o cabeçalho de `moderation.js`. Só comentários mudaram; nenhuma linha de código. A dívida de `audit:docs` cai de 1.870 para 1.736 achados (`scripts/docs-debt.json`, `--prune`). Sem bump de SW (comportamento igual).

### Dívida: módulos não plugados vão para `labs/parado/` (ADR-035)
- Os 21 módulos que nenhuma tela carrega (`UNPLUGGED_MODULES` no `sw.js`) saíram da raiz de `client/js` (e de `render/`) para `client/js/labs/parado/`, com um README que diz o que são e como plugar. Pela regra de camadas, só `app` e o laboratório podem importá-los. Sem mudança de lógica: só caminhos de import; `settings-guardian` e `node-health-badge` passam a importar `escapeHtml` de `shared/html.js` (base), já que `labs` não importa `render`.
- Caminhos atualizados em `UNPLUGGED_MODULES`, `permaweb-manifest.json`, testes, `docs-debt.json` e docs. SW `v7.139`.

### Testes: vermelho na base (PM-111)
- **Job `red-on-base` no CI (só PR):** roda os testes novos ou alterados contra o código da base (`scripts/red-on-base.mjs` e `scripts/red-on-base-reporter.mjs`). Em PR `fix:` ao menos um precisa falhar por asserção; falha por import ou função ausente é inconclusiva. Nos outros PRs só informa. Rótulo `red-on-base:skip` para `fix:` de CI ou documentação. Regra em [TESTES.md §3.4](./docs/TESTES.md#34-vermelho-na-base-o-teste-prova-o-defeito-pm-111).
- Testes: `tests/red-on-base.test.js` (novo, 9 casos), com um repositório git de mentira.

### Testes: base do plano para código feito por IA (PM-110)
- **CODEOWNERS sem caminho morto:** 8 linhas apontavam para arquivos que mudaram para `client/js/identity/` e `client/js/vault/` e não marcavam mais nada como sensível. Agora marcam as duas pastas, mais `sig-format.js`; `tests/codeowners-paths.test.js` reprova caminho que não existe.
- **[TESTES.md](./docs/TESTES.md):** nova §3.3 (o Tier A dos testes são as linhas de `client/js/` do CODEOWNERS) e a §4 conferida com o `ci.yml` (job `e2e-mesh`, Python 3.15, CodeQL, e o ESLint do CI não cobre `tests/`).
- **ROADMAP:** PM-111…PM-115 abertos (vermelho na base, mutação no diff do Tier A, smokes no `e2e-mesh`, contratos, higiene dos testes). Sem mudança no cliente nem no SW.

### Dívida: camadas zeradas (ADR-035)
- `post-more-menu.js` e `post-more-actions.js` (menu ⋯ das publicações) abrem a folha, ligam os cliques e disparam fluxos: são controle, não montagem de HTML. Foram de `render/` para `app/` sem mudar a lógica (só caminhos de import).
- `moderation.js` não importa mais `app/natural-mod-flow.js`: ganha `setNaturalHideLoader(fn)`, e o `app.js` liga o carregador do moderador natural na partida, ainda sob demanda e atrás da flag de laboratório. Sem carregador, não há arquivamento natural (como sem a flag).
- `scripts/layers-debt.json` fica vazio: 8 → 0 imports proibidos; daqui em diante qualquer import que suba de camada reprova o CI.
- Testes: `tests/moderation-natural-loader.test.js` (novo, 3 casos). 3 testes mudaram só o caminho do arquivo lido. SW `v7.138`.

### Dívida: dois módulos de tela voltam para `app/` (ADR-035)
- `inline-composer.js` e `dom-delegates.js` só eram usados pela camada `app` e importavam fluxos dela; foram movidos para `client/js/app/` sem mudar código (só os caminhos de import). A dívida de camadas cai de 11 para 8 imports proibidos (`scripts/layers-debt.json`, `--prune`).
- Caminhos atualizados no precache do SW, `permaweb-manifest.json`, testes, `docs-debt.json` e links de docs. SW `v7.137`.

### Segurança: cartão de perfil só entra assinado
- **Cartões vindos da sincronização** (memória central e malha ao conectar) passam a valer só com o cartão assinado pelo dono (`signedCard`), conferido pela chave da própria conta e pelo `routeId`; campos soltos de nome, foto e bio que chegam junto não são mais confiados. O cartão de cada conta é guardado no diretório com a forma assinada, que é o que viaja na sincronização ([ADR-021](./docs/adr/021-integridade-na-entrada-forma-assinada.md)).
- O nome que chegava junto da identidade do par ao conectar não é mais aplicado; nome e foto chegam no cartão assinado.
- Um cartão vencido só remove o cartão de quem o assinou (a validação vem antes do vencimento) (`peers-gossip-profile.js`, `peers.js`, `central-memory.js`).
- Efeito visível: um nome conhecido só por outro caminho sem assinatura não chega mais pela sincronização; os nomes continuam vindo dos posts assinados e dos cartões assinados.
- Testes: `tests/profile-card-assinatura.test.js` (novo, 7 casos; os 7 falham no código de antes). Dois testes mudaram de propósito para mandar cartões assinados (`central-memory.test.js`, `profile-card-share.test.js`), pois o comportamento antigo era aceitar cartão sem assinatura. SW `v7.136`.

### Correção: lab do AI Social Dungeon (revisão de 16/11)
- **CD do co-mestre:** a tela do mestre lia `dc`, mas o roteador de regras entrega `suggestedDc`; a sugestão mostrava sempre CD 14. Agora mostra a da regra (Persuasão 13, Investigação 15…) (`screen-dm.js`).
- **Slider de comunidades:** com 0% a comunidade aparecia com 614/410 MB (`||` trocava 0 pelo valor padrão); agora mostra 0 MB. O arrasto redesenhava a tela inteira a cada passo, trocando o próprio slider na mão da pessoa; agora só os rótulos e o chip "Próximo turno" mudam (`screen-camp.js`, `dungeon-controller.js`).
- **Atestação de lore:** confirmar o mesmo card duas vezes somava testemunha; agora é uma atestação por pessoa, e contestar troca a anterior (`dungeon-state.js`).
- **`op_id` sem colisão:** ids vinham da hora + tamanho do ledger (`dungeon-state.js`) ou só do tamanho do ledger (`applyTurnResolutionToSheet` em `rpg-sheet-and-lore.js`); dois jogadores geravam o mesmo id e juntar os ledgers perdia uma jogada. Agora são aleatórios (`crypto.randomUUID()`). Spec atualizada.
- Testes: `tests/dungeon-revisao.test.js` (novo, 5 casos; os 5 falham no código de antes). SW `v7.135`.

### Segurança: eslint 10.15.0 (minimatch 11)
- Dependência só de desenvolvimento: `eslint` ^10.14.0 → ^10.15.0, que traz `minimatch` 11.0.9 no lugar de 10.2.6 (alerta Dependabot moderado GHSA-g3hv-75wg-m249, negação de serviço por expansão de padrões). Nada vai para o navegador; sem bump de SW. `npm audit`: 0 vulnerabilidades. Inventário em `docs/DEPENDENCIAS.md`.

### Correção: Service Worker só intercepta GET
- **`client/sw.js`:** o listener de `fetch` passava todo pedido do mesmo domínio pelo caminho do cache, inclusive POST/PUT/DELETE (por exemplo, para um relay servido no mesmo domínio). O Cache API não guarda nem casa esses métodos, e o corpo do pedido atravessava o SW à toa; em `config/signaling.json`, um POST tentaria `cache.put` e geraria uma rejeição não tratada. Agora só GET passa pelo SW; o resto vai direto à rede pelo navegador.
- Testes: `tests/sw-fetch-methods.test.js` (novo, 2 casos; roda o `sw.js` real numa sandbox `node:vm` e falha no código de antes). SW `v7.134`.

### Correção: sinalização com prazos e mensagens fragmentadas
- **`relay/signaling.py`:** o handshake HTTP passa a ter prazo total, e o resto de um quadro precisa chegar num prazo depois do cabeçalho; antes, uma conexão que não terminava segurava a thread dela sem limite. Pares registrados e quietos continuam conectados.
- **Fragmentos:** mensagens em vários quadros (FIN=0 + continuação) são remontadas, com teto para a soma; antes, o primeiro pedaço era lido como mensagem inteira e o resto era ignorado. Erros de protocolo encerram a conexão.
- Testes: `relay/test_signaling_robustez.py` (novo, 8 casos; os 5 de servidor falham no código de antes). Só o servidor de sinalização mudou; o cliente não muda (sem bump de SW).

### Correção: lab de Open Frames em iframe volta a responder
- **`#/labs/frames`:** o demo roda em iframe `sandbox` sem `allow-same-origin` (origem opaca), e o navegador entrega as mensagens dele com origem `"null"`; o host só aceitava a origem do app e recusava tudo, então o iframe não redimensionava e as ações não chegavam. Agora, para iframe opaco, o host aceita `"null"` só quando a mensagem vem da janela do próprio iframe (`open-frames-host.js`); mensagens de outras janelas são recusadas mesmo com a origem na lista. O lab mostra a última ação recebida.
- **Script do demo fora do HTML:** a CSP publicada (`_headers`, `script-src 'self'` sem `'unsafe-inline'`) bloquearia o script inline de `client/embed/frame-demo.html`; ele foi para `client/embed/frame-demo.js` (no precache).
- `allow-same-origin` continua proibido junto de `allow-scripts` (o frame sairia do sandbox). Spec atualizada (`docs/specs/open-frames-v2.md`).
- Testes: 4 casos novos em `tests/open-frames-host.test.js`. SW `v7.133`.

### Correção: Open Frames no feed contam as ações de todos e o botão não trava
- **Apuração:** o cartão de enquete ou abaixo-assinado era desenhado só com a ação deste aparelho; votos e assinaturas de outras pessoas (recebidos por gossip e guardados) só apareciam depois de votar de novo. Agora, quando o cartão entra na página, a apuração é completada com todas as ações guardadas (`client/js/app/frame-ui.js`, novo, no precache).
- **Botão:** depois de um voto bem-sucedido o botão ficava desabilitado em "Gravando…"; agora volta ao normal e a escolha fica marcada.
- **Voto mudado:** a enquete contava, para quem mudou de voto, o voto mais antigo (as ações chegam da mais nova para a mais velha); agora vale o de maior `ts` (`frames.js`).
- Testes: `tests/frame-ui.test.js` (novo, 5 casos). SW `v7.132`.

### Correção: login do Bluesky abandonado não captura o login seguinte; `iss` conferido
- **Callback escolhido pelo `state`:** um login do Bluesky iniciado e não concluído deixava o fluxo guardado na aba, e o callback seguinte de outra rede (GitHub, X, Threads…) ia para o Bluesky e falhava uma vez. Agora o callback vai para o fluxo cujo `state` confere; qualquer callback, e qualquer novo início de login, encerra os fluxos pendentes da aba (`social-login.js`).
- **`iss` (RFC 9207):** quando o servidor do Bluesky anuncia `authorization_response_iss_parameter_supported`, callback sem `iss` é recusado; antes, a ausência passava (`bsky-oauth.js`). `iss` diferente do emissor continua recusado.
- Testes: `tests/social-login-callback.test.js` (novo, 5 casos, `fetch` falso). SW `v7.131`.

### Correção: a cópia impressa da frase não fica na página
- **Imprimir cartão** (`#/frase`) põe uma cópia do cartão com as 12 palavras no `body` só para a impressão. Antes, ela só saía no `afterprint`; em navegador que não dispara esse evento, a cópia ficava na página depois de sair da tela, contra a regra de que a frase vive só na tela. Agora sai também ao trocar de rota, ao sair da página e ao seguir para a conferência; imprimir de novo não empilha cópias; sem `print()` no navegador, nem entra.
- Lógica em `client/js/app/phrase-print.js` (novo, no precache); testes em `tests/phrase-print.test.js`. SW `v7.130`.

### Conta numa pasta só, com portas de entrada (ADR-035 §3.2, segundo contexto)
- **`client/js/identity/`:** 15 módulos da conta (conta local, travamento e chaves em repouso, semente, frase de recuperação, arquivo de soberania, saídas soberanas, limpeza local, guardiões e backup no e-mail) mudaram para a pasta, com `git mv`. Nenhuma regra mudou; a identidade está congelada para tudo que não seja correção.
- **Portas:** fora da pasta, importa-se por `identity/index.js` ou, para quem só precisa da chave do aparelho e da chave de DM (`crypto-dm.js`, `wallet.js`), por `identity/keys.js`, que evita o ciclo `crypto-dm → identity/index → local-account → crypto-dm`. `npm run audit:layers` reprova import de fora que pule as portas.
- **Ficaram na raiz:** `shamir-gf256` (também do RPG), `signed-verify`, `sig-format` e os módulos de contas sociais.
- **Documentação:** os exports movidos ganharam JSDoc completo; as 64 entradas de dívida do `audit:docs` desses arquivos foram pagas, não renomeadas. Links em README, ARCHITECTURE, IDENTITY e ADRs apontam para o caminho novo.
- **Ciclos:** o componente com ciclo do grafo de imports foi de 113 para 120 módulos (a porta e 6 módulos que só usavam `local-account`); registrado no ADR-035.
- Testes: imports e caminhos lidos nos testes apontam para `client/js/identity/`, sem mudar asserções; caso novo em `tests/layers-audit.test.js` para as portas da conta. SW `v7.129`.

### ADR-036 proposto: agilidade criptográfica e transição pós-quântica
- **Inventário** de onde cada algoritmo é usado no cliente (assinatura e DM em curva elíptica; cofre, semente e chaves em repouso simétricos; Arweave, Nostr e Bluesky definidos pelos protocolos deles).
- **Regra:** todo formato novo diz o seu algoritmo dentro do que é assinado; o leitor recusa algoritmo desconhecido.
- **Direção:** DM v2 híbrida (ECDH + ML-KEM-768) primeiro, por causa do "guarda agora, abre depois"; assinatura com pré-compromisso ML-DSA junto da RFC 0002 (ADR-034); a frase de 12 palavras restaura também as chaves novas. Nada de código; atualizados DECISOES (A-24) e o índice de ADRs.
### Cofre numa pasta só, com porta de entrada (ADR-035 §3.2, primeiro contexto)
- **`client/js/vault/`:** `vault-crypto`, `vault-store`, `vault-legacy`, `passphrase-vault` e `oauth-vault` mudaram para a pasta, com `git mv` (o histórico segue o arquivo). Nenhuma regra mudou.
- **Portas:** fora da pasta, importa-se por `vault/index.js` (o que é público: migração v1, login social, Senha Soberana, cofre no link, servidores de memória) ou por `vault/envelope.js` (só cifrar e abrir um registro, usado por `key-lock.js` e `inbox-backup.js` para não fechar um ciclo de imports). O `oauth-vault.js` deixou de reexportar peças dos outros módulos; isso agora é papel da porta.
- **Conferência:** `npm run audit:layers` reprova import de fora da pasta que pule a porta (`CONTEXT_DOORS` em `scripts/layers-lib.mjs`). Hoje não há nenhum.
- **Documentação:** os exports do cofre ganharam JSDoc completo; as 26 entradas de dívida do `audit:docs` desses arquivos foram pagas, não renomeadas.
- Testes: os testes passam a importar os caminhos novos (`vault/index.js` no lugar de `oauth-vault.js`), sem mudar asserções; caso novo em `tests/layers-audit.test.js` para a regra da porta. SW `v7.128`.

### ADR-035 proposto: camadas e contextos no cliente, com catraca no CI
- **Regra de camadas:** `app` importa qualquer camada; `render` só `render` e `base`; `base` só `base`; `labs`/`dungeon` só `labs` e `base`, e só `app` carrega o laboratório. `npm run audit:layers` lê os imports pela árvore sintática (espree), entra no `validate` e no CI e reprova import proibido novo. Os 11 imports que já sobem de camada (6 arquivos) ficam em `scripts/layers-debt.json`, numa lista que só diminui.
- **Direção:** uma pasta por assunto com porta de entrada (`index.js`), um assunto por PR, começando por `vault/`; caminho único para operações de conta; armazenamento local com dono; os módulos não plugados (já fora do precache, PM-04) saem da raiz para `labs/` ou do repositório.
- Testes: `tests/layers-audit.test.js` (novo). Atualizados DECISOES (A-23), HARDENING, índice de ADRs e `scripts/README.md`. Sem mudança no app.

### Correção: trocar a Senha Soberana pelo Perfil; pôr e-mail tira do ar o cofre só-senha
- **Senha atual:** o cartão "Soberania & Sincronização" ganha o campo "Senha atual, só para trocar a Senha Soberana". Antes, depois do primeiro cofre a conta ficava travada pela senha, e uma senha nova dava "Senha incorreta" sem ter onde informar a antiga. Com a senha atual, a conta é aberta, gravada com a nova e o endereço antigo é revogado.
- **E-mail:** gravar o cofre com e-mail (Perfil ou assistente de backup) revoga o cofre só-senha anterior da mesma senha, como a restauração já fazia (ADR-032 §6.3). Antes, ele ficava no ar e abria só com a senha. Só é revogado o que existe; endereço sem cofre não ganha marca.
- **Revogação só quando o cofre novo chegou lá fora:** se nenhum servidor aceitou o cofre novo, o antigo continua nos servidores (é o único) e só a cópia deste aparelho sai. Antes, um servidor que recusava o novo e aceitava a revogação deixava a conta sem cofre remoto. Vale também para a troca de senha e o kit de e-mail.
- **Trocar a senha e pôr e-mail de uma vez** também tira do ar o cofre só-senha da senha antiga; antes a senha antiga continuava abrindo a conta.
- O campo "Senha atual" é limpo depois de gravar; antes, o clique seguinte (ex.: o QR) dava "Senha incorreta".
- Testes: `tests/profile-vault-change.test.js` (novo; 6 casos, os de revogação falham com o código anterior). SW `v7.127`.

### ADR-034 proposto: raiz e subchaves por aparelho
- Desenho para perder o celular sem perder a conta: a chave de assinatura de hoje vira a raiz (o `vx_…` não muda), cada aparelho assina com uma subchave delegada, e a raiz publica um registro de chaves com as revogadas. Nada de código; a forma assinada nova pede a RFC 0002 e a revisão externa de cripto (LAN-18). Atualizados ADR-032 §3.6, DECISOES (A-22), ROADMAP (PM-13) e o índice de ADRs.

### Correção: o QR do Perfil para outro aparelho volta a funcionar
- **"📲 QR Code para Celular" sempre falhava:** o link do cofre tinha uns 251 bytes no endereço oficial, e o codificador de QR ia só até a versão 9 (230 bytes). Agora o QR leva um cofre mínimo: a conta, a semente da frase de 12 palavras e o nome, se couber, cifrados só pela senha (`buildQrSyncRecord`). O cofre completo continua gravado e o link continua levando tudo; Pix e o resto chegam por eles. Conta de antes da frase não tem semente e recebe o motivo em vez de um QR que não abre.
- **Codificador de QR:** ganha a versão 11 (321 bytes, ECC L, 4 blocos, contagem de 16 bits). A versão 10 fica de fora, porque em ECC L ela mistura blocos de dois tamanhos.
- Testes: `tests/qr-sync-record.test.js` (novo) e a versão 11 em `tests/qr-url.test.js`. O teste antigo que esperava erro com 231 bytes mudou de propósito: 231 bytes agora vai para a versão 11, e o erro passa a ser acima de 321. SW `v7.126`.

### Correção: entrar em outra conta não herda nada da anterior; cofre do Perfil com o e-mail da conta
- **Frase, guardiões, arquivo `.voxid` e cofre** passam todos por `importLocalAccountBundle`. Quando a conta que entra é outra, a que estava ativa vai inteira para o cofre local (nome, Pix, enriquecimento, chave de DM), e a que entra fica com o que é dela: do pacote ou, se já esteve neste aparelho, do cofre local. Antes, entrar pela frase ou por um `.voxid` sem nome e sem Pix deixava o nome, a chave Pix e os dados de login da conta anterior na nova, e um `.voxid` sem chave de DM ficava com a chave de DM da anterior.
- **Trocar de conta sem chave de DM guardada** gera uma chave nova em vez de manter a da conta que estava ativa.
- **Cartão "Soberania & Sincronização" do Perfil:** campo de e-mail (opcional) para quem criou a conta com e-mail; o cofre é gravado com ele, como na entrada (ADR-032 Emenda 1). Conta com saída por e-mail e campo vazio pede confirmação, porque sem o e-mail o endereço do cofre sai só da senha. O link e o QR levam o cofre cifrado só pela senha (`syncBundle`), que não sai do aparelho. Os dois botões saíram de `screens-profile.js` para `app/profile-vault-sync.js`; o link é montado com `textContent`, não com `innerHTML`.
- Testes: `tests/restore-account-switch.test.js` (novo; 3 dos 4 falham no código anterior). SW `v7.125`.

### Correção: diretório de perfis reconhece foto de login social pelo host
- `profile-directory.js` decidia se dois cartões eram a mesma pessoa procurando "googleusercontent.com/", "fbcdn.net" e afins em qualquer parte da URL da foto, e cortava o resto. Duas fotos diferentes de um mesmo site, com esse trecho na query, viravam "a mesma pessoa", e a deduplicação ou a poda apagava um cartão. Agora usa `detectSocialAvatarType` (host da URL, só https), a mesma regra de `account-social-match.js` (#150) e de `people-index.js`; na Meta, `psid`/`asid` são lidos como parâmetros da query, não por trecho.
- Testes: `tests/profile-directory-avatar.test.js` (novo; 2 dos 4 falham no código anterior). SW `v7.124`.

### Guardiões, parte 3d: trocar e tirar guardiões (ADR-032 passo 3)
- **Trocar (`#/guardioes`):** com guardiões escolhidos, a tela mostra o estado, explica a troca e o botão vira "Trocar: dividir de novo e enviar", aberto no mínimo atual. A divisão nova revoga a anterior para quem a tinha; quem saiu apaga o pedaço, quem ficou guarda o novo, e os pedaços antigos não se juntam com os novos.
- **Tirar todos os guardiões:** com confirmação. Esquece a divisão e tira a saída `guardioes` antes de mandar a revogação assinada a cada guardião, então guardião offline não deixa a conta marcada como protegida. Recibo atrasado não devolve a saída.
- **Botões de texto da tela** ("Tirar todos", "Parar de guardar") ganham o estilo de link; antes apareciam como botão cru do navegador.
- `removeAllGuardians` (`app/guardians-flow.js`), `clearOwnerSplit` (`guardians.js`). Testes: `tests/guardians-trocar.test.js` (novo) e o arnês comum `tests/guardians-harness.js`, que saiu de `tests/guardians.test.js` sem mudar os testes da 3b. SW `v7.123`.

### AI Social Dungeon como demonstração de laboratório, sem IA (ADR-033)
- **Laboratório `#/dungeon` / `#/labs/dungeon`:** 4 telas de mesa de RPG (acampamento, mesa, ficha, escudo do mestre), isoladas do feed cívico. Cada tela diz que é demonstração: a narração é um roteiro fixo (o selo é "Roteiro"), os outros jogadores e guardiões são de exemplo e nada sai da aba.
- **De verdade:** o d20 é sorteado no aparelho (`crypto.getRandomValues`, sem viés de módulo), e o cofre de Shamir do mestre abre só com o gatilho do jogo (posição [3, 1] e d20 ≥ 15) e 3 das 5 partes (`sealLoreVaultSecret` / `unlockLoreVaultSecret`). Na demonstração, as 5 partes ficam neste aparelho.
- **Saiu o que não era verdade:** selos "IA Local" e "Sabiá-3 BR", o seletor de "Cérebro de IA" com a Maritaca, o hash inventado do dado, "guardiões online", "0 servidores centrais via WebRTC", "Zaps de Apoio" e a reserva de disco que não acontecia.
- **Sem prioridade por chave paga:** o bônus de +10000 para o aparelho com chave da Maritaca saiu de `community-pillar-pool.js`, e o narrador passa a ser o aparelho mais capaz.
- **ADR-033:** IA só no RPG e primeiro no próprio aparelho. Serviço externo só com a chave da própria mesa e o consentimento de todos os jogadores.
- Módulos puros (`community-pillar-pool.js`, `rpg-sheet-and-lore.js`, `rpg-crypto-table.js`, `rpg-maritaca-router.js`, este sem chamada de rede) e a spec `ai-social-dungeon-v0.md` §0 com o que existe e o que é desenho. Testes: `tests/ai-social-dungeon.test.js`, `tests/ai-social-dungeon-coverage.test.js`, `tests/route-parse.test.js`. SW `v7.122`.

### QR do pedido de volta aos guardiões (ADR-032 passo 3c)
- **Tela do pedido (`#/voltar`):** botão "Mostrar QR para quem está do seu lado". O guardião aponta a câmera, abre o pedido e confere o código ali mesmo.
- **Codificador de QR** (`qr-url-codec.js`, `qr-url-layout.js`): ia até a versão 5 (106 bytes); agora vai até a 9 (230 bytes), com os dados em dois blocos intercalados a partir da versão 6, mais padrões de alinhamento e o bloco de informação de versão a partir da 7. O link do pedido, uns 146 bytes, sai em versão 7. `#/guardiao` passa a ser um link aceito pelo QR.
- Testes: `tests/qr-url.test.js` (versões 2–9 ida e volta, bits de versão conferidos com a tabela da norma, link do pedido). Conferido também com o leitor de QR do OpenCV, fora do app. SW `v7.121`.

### Entrada com nome, e-mail e senha e kit de volta no e-mail da própria pessoa (ADR-032 Emenda 1)
- **Entrada em uma etapa:** nome ou apelido, e-mail e senha (mínimo de 12 caracteres). "Criar conta" gera a semente, entra, grava o cofre e abre um rascunho `mailto:` da pessoa para ela mesma. Sem e-mail, a conta nasce só com o nome, como antes, com a faixa de conta provisória.
- **O e-mail não sai do aparelho para nenhum servidor do Vox.** O endereço do cofre, a prova de dono e a chave saem de `e-mail:senha` (PBKDF2-SHA256, 600 mil iterações, `vault-crypto.js`). O servidor de memória só vê um identificador de 64 caracteres.
- **O cofre leva a semente:** a volta refaz a chave de assinatura e a de DM e mantém a frase de 12 palavras. A semente só é aceita se der o mesmo `vx_…`. Cofres antigos, só de senha, continuam abrindo e migram para o endereço novo; o antigo é revogado. Trocar e-mail ou senha também revoga o endereço anterior.
- **Kit no e-mail** (`email-kit.js`): link `#/sync?b=…` (o cofre vai no fragmento, que não chega a servidor nenhum), código `VOX1:…`, data, nome e `vx_…`. **A senha nunca vai.** A frase de 12 palavras só vai se a pessoa marcar a caixa, que vem desmarcada, e o Perfil registra a data. Se o rascunho não abrir: copiar o e-mail pronto ou baixar um `.txt`.
- **"Já tenho conta":** e-mail e senha (busca o cofre no aparelho e nos servidores de memória), ou colar o link, o código ou o texto inteiro do e-mail. Continuam valendo a frase, os guardiões, o QR do outro aparelho e os arquivos.
- THREAT-MODEL T26. Testes: `tests/vault-v2.test.js`, `tests/email-kit.test.js`, `tests/onboarding-steps.test.js`. SW `v7.120`.

### Guardiões, parte 3c: devolver a conta (ADR-032 passo 3)
- **Aparelho novo, `#/voltar`** (também em "Já tenho conta" → "Com os guardiões"): diz qual é a conta (link do perfil ou `vx_…`), gera uma chave temporária (só nesta aba, 24 h, cifrada pelo aparelho) e mostra o link do pedido e um código de 4 palavras. Junta as respostas coladas ou da caixa temporária e entra quando tiver o mínimo: a mesma conta, a mesma DM e a mesma semente.
- **Guardião, `#/guardiao?…`**: mostra o nome e a foto que ele mesmo conhece, há quanto tempo o pedido foi criado e o código. Só devolve depois de marcar que conferiu o código por voz ou pessoalmente. Recusa pedido de mais de 24 h, adiantado, da própria conta ou de conta que não guarda.
- A resposta vai selada para a chave temporária: pela caixa `vxtmp_` (sem o `routeId` da dona), quando há relay, e sempre como texto para colar. Pedaço sem a assinatura da dona não conta, e conta juntada diferente da pedida é recusada antes de trocar chave.
- `guardian-return.js`, `app/guardian-return-flow.js`, `render/guardian-return.js`, `app/screens-guardian-return.js`; `p256.js` comprime o ponto; `account-phrase.js` ganha `restoreFromSecret`. Spec §13 registra o que mudou do §7. Testes: `tests/guardian-return.test.js`. SW `v7.119`.

### Triagem da varredura de cobertura (2026-11-16)
- Dos 99 arquivos `tests/coverage-*` do Antigravity, nenhum entra. 73 clicavam telas num DOM falso sem conferir quase nada, e 14 são do dungeon (vão no PR dele). Os 12 de funções puras misturavam checagens reais, já cobertas pelos testes existentes, com tautologias. Os defeitos reais que eles acharam já estão corrigidos e testados (`tests/achados-cobertura.test.js`).
- **Relay:** entra `relay/test_relay_limites_e_rotas.py` (11 testes), com rotas, limites de tamanho (413), entradas ruins (400), validação de manifesto e quadros WebSocket. A versão original escrevia na pasta `.cache/central_memory` real do relay; agora todas as pastas do relay ficam num diretório temporário. Os três testes com nome de meta de cobertura ganharam nome de comportamento, e as chamadas sem checagem saíram.
- **E2E:** entra `e2e/test_vox_e2e.py` (`npm run test:e2e`, fora do CI): Chromium real com a rede de fora bloqueada, cobrindo entrada e recarga, as rotas principais, os assistentes e dois navegadores na malha. Os testes do dungeon voltam com o PR dele. Documentado em `docs/TESTES.md` §3.1–3.2.

### Correções achadas pela varredura de cobertura (2026-11-16)
- **Comunidade:** a busca vazia, a foto de reserva do autor, o Pix/zap da Feira e o status do anúncio quebravam com `ReferenceError`, porque `escapeHtml`, `brcode` e `listing` eram usados em `app/screens-community.js` sem import. O ESLint do cliente agora reprova nome sem import (`no-undef`).
- **Editar post:** o modal não abria, porque `init.js` chamava uma função e um contêiner que não existem. Agora abre em `#modal-container` com `renderPostEditModal`, e Esc e o clique fora fecham só ele.
- **Mini-apps (Open Frames):** o voto não era gravado. Os botões são desenhados com `data-index`, mas o clique lia `data-btn-index` e chamava funções que não existem. Agora o clique grava o voto assinado e redesenha a apuração.
- **Pix:** `getPixKey()` devolve o registro guardado, e a consulta Pix, o perfil e o anúncio da Feira o tratavam como texto (`toLowerCase` quebrava; o campo mostrava `[object Object]`). O texto agora sai de `storedPixValue` (`pix-key.js`).
- **Moderação local:** a lista de bloqueados e silenciados mostrava `[object Object]`, e Desbloquear não fazia nada; agora usa o `routeId` do registro.
- Testes: `tests/achados-cobertura.test.js`. Os quatro falham sem a correção. SW `v7.118`.

### Fluxo de branches: PR para `develop`, depois `main`
- PRs de feature passam a mirar `develop`; `develop` vai para `main` por PR quando o lote fecha. `develop` foi alinhada com `main` (`1fc0ccc`) e ganhou as mesmas regras de proteção (PR obrigatório, 5 checks, sem force push, sem apagar). CI e CodeQL rodam também em `develop` (`ci.yml`, `codeql.yml`). CONTRIBUTING, CONTRIBUTORS, AGENTS, CLAUDE e DEV §0 dizem isso.

### Modelo de ameaças: T24 (frase) e T25 (guardiões) (ADR-032, antes da parte 3c)
- `docs/THREAT-MODEL.md` ganha as duas linhas prometidas no ADR-032: o que segura e o que sobra na frase de recuperação e nos guardiões, incluindo as condições que a parte 3c (pedir de volta) tem que cumprir para entrar. Só documentação; sem SW novo.

### Guardiões, parte 3b: escolher, dividir, guardar e confirmar (ADR-032 passo 3)
- **Tela `#/guardioes`** (`app/screens-guardians.js`, `render/guardians.js`): escolhe de 3 a 7 pessoas entre os **laços mútuos** (você segue ou tem nos contatos, e a pessoa avisou que adicionou você), o mínimo que devolve a conta (padrão **3 de 5**, explicado em palavras), pede a Senha Soberana se a conta estiver travada, e mostra quantos confirmaram. Também lista de quem você guarda a volta, com "Parar de guardar". Link "Prefiro guardiões" na tela da frase.
- **Mensagens assinadas por DM cifrada** (`guardians.js`, `app/guardians-flow.js`, ligado em `app/dm-wire.js`): pedaço, recibo e revogação. O pedaço só é guardado se veio da própria dona, com assinatura válida, e se o guardião a segue; fica cifrado pelo aparelho e nunca em claro (aparelho sem chave do aparelho recusa o pedaço; `sealJsonStrict` em `keystore.js`), sem tela para abrir (no máximo 20 donas, nunca a própria conta, entra na limpeza local).
- **A saída "guardiões" vale com o mínimo de recibos** e cai se alguém parar de guardar e o total ficar abaixo dele. Divisão nova revoga a antiga; recibo da divisão antiga não conta mais (`clearAccountExit` em `account-exit.js`).
- Devolver a conta (pedido com chave temporária) é a parte 3c. Testes: `tests/guardians.test.js` (dona e três guardiões reais no mesmo navegador). SW `v7.117`.

### Guardiões, parte 3a: Shamir em GF(256) (ADR-032 passo 3)
- `client/js/shamir-gf256.js`: divide a semente (ou a chave, em conta antiga) em N pedaços, de 2 a 7, e junta M deles de volta (Lagrange em zero, corpo do AES). Recusa pedaços de divisões diferentes, repetidos, de tamanhos diferentes e M menor que 2. Puro: sem tela, sem rede, ainda não ligado a nada. Spec: `docs/specs/guardioes-v0.md` §3. Testes: `tests/shamir-gf256.test.js` (exemplos do FIPS-197, vetor fixo 3 de 5, todos os subconjuntos de 2 de 2 a 7 de 7). Fica em `UNPLUGGED_MODULES` (fora do precache) até a parte 3b ligá-lo; sem SW novo.

### Spec dos guardiões aceita (ADR-032, passo 3 — antes do código)
- `docs/specs/guardioes-v0.md`: Shamir em GF(256) sobre a semente (ou a chave, em conta antiga), pedaços assinados pela dona e entregues cifrados por DM, caixa preta no guardião, saída só com M recibos, pedido de volta com chave temporária e conferência por voz ou pessoalmente, troca de guardiões por divisão nova, ameaças (T25) e entrega em 4 partes. Três pontos em aberto para decidir antes do código. Só documentação.

### Tela da frase de recuperação e entrar pela frase (ADR-032, passo 2 — tela)
- **`#/frase`** (`app/screens-phrase.js`, `render/recovery-phrase.js`): mostra as 12 palavras (ou 24, em conta antiga, com o aviso de que DMs antigas não voltam por elas), pede a Senha Soberana se a conta estiver travada, imprime um cartão de uma página e pede 3 palavras sorteadas de volta. Só aí a frase conta como saída e a faixa de conta provisória some.
- **"Criar minha saída"** na faixa agora leva para a frase; "Prefiro senha e cofre" continua levando ao assistente do cofre (`#/backup`).
- **Já tenho conta → frase** (`account-phrase.js`, `app/onboarding.js`): digitar as palavras traz a mesma conta (mesmo `routeId`; DM e semente também, se forem 12 palavras), sem rede. Aceita acento, maiúscula e só as 4 primeiras letras.
- Ainda sem QR no cartão (o leitor de QR do app só lê links do Vox, e pôr a frase num link a vazaria). Testes: `tests/account-phrase.test.js`. SW `v7.116`.

### Frase de recuperação: contas novas nascem de uma semente (ADR-032, passo 2 — núcleo)
- **Conta nova nasce de uma semente de 128 bits** (`identity-seed.js`, `local-account.js`): assinatura e DM saem da mesma semente por HKDF-SHA256 (`recovery-phrase.js`), e a semente vira **12 palavras** da lista BIP-39 em português (`data/bip39-pt.js`, MIT). Contas antigas têm a frase de **24 palavras** tirada da própria chave (sem as chaves de DM).
- **P-256 em JS** (`p256.js`) só para calcular o ponto público a partir do escalar (FIPS 186-5 A.2.1), conferido contra chaves do WebCrypto.
- **Semente protegida como a chave:** cifrada pelo aparelho; quando a conta trava (ADR-026), vai para a cópia da Senha Soberana (`key-lock.js`) e sai do aparelho. Limpeza local e remoção de conta levam a semente junto.
- A tela para ver, confirmar e imprimir a frase vem no próximo PR. Decisões no ADR-032 §5.1–5.2. Testes: `tests/recovery-phrase.test.js`. SW `v7.115`.
### Pronomes, gênero e orientação sexual opcionais nos perfis
- **Qualquer pronome + opções opcionais** (`client/js/profile-identity-meta.js`, `client/js/render/profile-identity-meta.js`, `client/js/app/profile-identity-meta-ui.js`): perfis agora têm campos opcionais para **pronomes** (texto livre para suportar todos os pronomes + atalhos rápidos incluindo `Jacaré 🐊` como humor), **gênero** e **orientação sexual**.
- **Cabeçalho, Pessoas, P2P e Backup**: pílulas discretas com tooltip no hover no cabeçalho do perfil (`client/js/render/profile.js`, `client/css/style.css`), selo de pronome em **Pessoas** (`client/js/people-index.js`, `client/js/render/oauth-modals.js`), propagação no cartão P2P assinado (`profile-card.js`, `mesh-profile.js`, `peers-gossip-profile.js`, `profile-directory.js`) e preservação no `.voxid` e backup por e-mail (`account-backup.js`, `inbox-backup.js`).
- **Service Worker**: novos módulos incluídos em `SHELL_ASSETS` e `CACHE_NAME` incrementado para `vox-pwa-v7.114-real-network-audio-video-upload`.

### Conta provisória até ter saída; Google e Meta fora da entrada (ADR-032, passo 1)
- **Entrada sem Google, Meta e GitHub** (`render/oauth-modals.js`): a entrada pede só o nome. Importar nome e foto vai para Perfil (`render/oauth-import.js`, `openOAuthEnrichModal({ mode: "import" })`), com o aviso "Não guarda sua conta".
- **Faixa "Esta conta só existe neste navegador"** (`app/account-exit-banner.js`) para quem tem conta e ainda não tem saída soberana, com "Criar minha saída" (`#/backup`) e "Agora não" (volta em 7 dias ou 10 posts). Não bloqueia nada.
- **Registro local das saídas** (`account-exit.js`): conta só o que está fora do navegador — cofre aceito por um servidor de memória (`saveRemoteVaultRecord` agora diz quantos aceitaram), `.voxid` com senha baixado ou importado, backup no e-mail mandado ou restaurado. Conta já travada por senha antes do registro conta uma vez como backup anterior.
- **Assistente de backup honesto** (`app/screens-guided.js`): se nenhum servidor guardou o cofre, diz isso e oferece baixar o arquivo cifrado, em vez de "Cofre salvo".
- Testes: `tests/account-exit.test.js`, `tests/account-exit-banner.test.js`; `tests/onboarding-steps.test.js` passa a exigir a entrada **sem** os botões dos provedores. SW `v7.113`.

### Ajuste de ícone de conexão para `🔗🟢` / `🔗❌`
- **Terminologia simplificada**: ícone de conectado atualizado de `🔗✅` para `🔗🟢` (mantendo `🔗❌` para desconectado/offline) nos selos/seções de Pessoas, status do relay, toasts e badge de conta vinculada; `CACHE_NAME` incrementado para `vox-pwa-v7.112-real-network-audio-video-upload`.

### Texto conciso, espaçamentos em Sua rede e emojis `🔗✅` / `🔗❌`
- **Terminologia simplificada**: selo e seção em **Pessoas** (`#/people`) e status do relay/conexões (`client/js/render/oauth-modals.js`, `client/js/i18n-pt-br.js`, `client/js/render/network.js`, `client/js/app/onboarding.js`, `client/js/app/screens-network.js`, `client/js/explode-dispatch.js`) passaram de `"Na malha"` / `"Conectado"` / `"Offline"` para os emojis `🔗✅` (conectado) e `🔗❌` (não conectado).
- **Menos carga cognitiva em `#/settings/network`**: textos encurtados e espaçamento ampliado nos cartões **Sua rede**, **Backup no seu e-mail**, **Seus posts num arquivo**, **Estatísticas / Comprovante**, **Convide amigos** e blocos abaixo (`client/js/render/network.js`, `client/js/app/inbox-backup-ui.js`, `client/js/app/own-posts-ui.js`, `client/js/render/util.js`, `client/css/agora.css`, `client/css/style.css`).
- **Service Worker**: `CACHE_NAME` incrementado para `vox-pwa-v7.111-real-network-audio-video-upload` e metadados de release atualizados.

### ADR-032 aceito: login perene, a conta nasce com saída
- `docs/adr/032-login-perene-a-conta-nasce-com-saida.md`: Google e Meta saem da entrada (limpar o navegador e entrar com Google hoje cria uma conta nova); a conta fica "provisória neste navegador" até ter uma saída soberana — frase de recuperação/cartão no papel, guardiões (Shamir pela malha) ou Senha Soberana; passkey (ADR-031) e segundo aparelho viram atalhos. Índices de ADR, `DECISOES.md` e REV-14 no `ROADMAP.md` apontam para ele. Só documentação.

### Remover modal pós-pacto e usar "Conectado" em Pessoas
- **Sem modal pós-pacto**: removidos `renderPostPactConnectModal` e `closePostPactConnectModal` (`client/js/app/onboarding.js`, `client/js/render/oauth-modals.js`, `client/js/render.js`) e o CSS exclusivo `.post-pact-*` (`client/css/style.css`); ao aceitar o pacto, o usuário segue direto para o feed ou tela de convite.
- **Convide amigos recolocado**: botão **Compartilhar** + chave cidadã + `<details>Ver link técnico</details>` passaram para a tela **Pessoas** (`#/people`) e **Sua rede** (`#/settings/network`) via `renderInviteFriendsCard` (`client/js/render/util.js`).
- **Terminologia**: selo e seção `"Na malha"` renomeados para `"Conectado"` / `"Conectados"` (`client/js/render/oauth-modals.js`, `client/js/i18n-pt-br.js`).
- **Service Worker**: `CACHE_NAME` incrementado para `vox-pwa-v7.110-real-network-audio-video-upload` e metadados de release atualizados.

### Seus posts num arquivo e restauração conferida (PM-72, parte 2)
- **Novo card em Sua rede** (`client/js/app/own-posts-ui.js`): "Baixar meus posts" gera `vox-meus-posts-AAAA-MM-DD.json` com os próprios posts na forma assinada e a mídia de cada um; "Restaurar de um arquivo" traz de volta. Sem senha: o que a pessoa publicou já é público na rede.
- **Volta conferida** (`client/js/own-posts.js`): só entra post desta conta, com assinatura que confere, que não foi superado por edição ou apagamento guardado, e mídia só se bate com o hash assinado. Arquivo de outra conta é recusado com mensagem.
- **Backup no e-mail** (`client/js/inbox-backup.js`): passou a levar os posts na forma assinada (`postEntries`) e a restaurar pelo mesmo caminho. Antes restaurava a forma de tela sem conferir nada. Backups antigos (`posts`) continuam voltando como antes.
- **Regra de "já superado" num só lugar** (`client/js/post-supersede.js`): a malha (`peers.js`) e o arquivo usam a mesma.
- `idb-store.js` não foi plugado: os posts já vivem no IndexedDB e a fila dele grava no Arweave, pausado (REV-07). Testes em `tests/own-posts.test.js`; `tests/inbox-backup.test.js` passa a publicar posts assinados. SW `v7.109`.

### Pausar gravação ativa no Arweave no cliente (`arweaveUpload: false`, REV-07)
- **Kill-switch desligado por padrão**: `"arweaveUpload": false` em `client/config/flags.json` e `FLAG_DEFAULTS.arweaveUpload: false` em `client/js/feature-flags.js` (com mensagem atualizada preservando o estado pausado).
- **Guardas nos fluxos de escrita**: `client/js/topic-permaweb.js`, `client/js/inline-composer.js`, `client/js/app/screens-compose.js`, `client/js/mesh-profile.js`, `client/js/app/screens-community.js` e `client/js/app/screens-profile.js` agora respeitam `featureFlags.isFeatureEnabled("arweaveUpload")` antes de abrir o aviso de permanência, tentar enviar ao Turbo/Arweave ou acusar Permaweb indisponível — mantendo toda circulação na rede de seguidores.
- **Testes e documentação**: `tests/feature-flags.test.js`, `tests/upload.test.js` e `tests/topic-permaweb.test.js` atualizados para o padrão desligado; docs (`DECISOES.md`, `ROADMAP.md`, `FEATURES.md`, `INFRA-CUSTOS.md`, `README.md`, `ARCHITECTURE.md`, `ADR-019`, `briefing-parecer-g1.md` e `piloto-g1-convite.md`) alinhados; `CACHE_NAME` incrementado para `vox-pwa-v7.108-real-network-audio-video-upload`.

### Documentação: zero gravação no Arweave por enquanto e preservação pela rede de seguidores
- Atualizados `README.md`, `ARCHITECTURE.md`, `docs/ARCHITECTURE.md`, `docs/DECISOES.md` (`I-05`, `A-02`, `A-08`), `docs/adr/019-esquecer-por-padrao-e-memoria-civica.md`, `docs/FEATURES.md`, `docs/ROADMAP.md` (`REV-07`, `REV-11`), `docs/INFRA-CUSTOS.md`, `docs/IDENTITY.md`, `docs/product/POSITIONING.md`, `docs/legal/COMPLIANCE-BR.md`, `docs/legal/briefing-parecer-g1.md`, `docs/pilot/piloto-g1-convite.md`, `docs/pilot/piloto-comunidade-go-no-go.md` e `docs/README.md`: formalizada a diretriz de que **por enquanto nada deve ser salvo usando Arweave** (reservado para alguns recursos futuros e leitura pública), operando a circulação e a preservação pela **rede de seguidores** (replicação de quem se segue na malha), com transparência sobre a pendência de desligamento de `arweaveUpload` em `client/config/flags.json` e do `PM-74`.

### Expurgo dos perfis e contas de teste excedentes (`Yuri Kayel`)
- **Identidades de teste (`client/js/data/test-route-ids.js`)**: incluídos os 17 `routeId`s excedentes/pré-gênese de `"Yuri Kayel"` (`128 -> 145` entradas ordenadas), regenerando os guardas de servidor em `relay/genesis_data.py` e `packaging/zero-central-memory-windows/src/GenesisData.cs`.
- **Filtro GraphQL pós-gênese (`client/js/genesis.js`)**: `filterGraphqlData` agora descarta transações cujas tags `Route-Id`, `Author`, `Author-Address` ou `Owner` pertencem a `TEST_ROUTE_IDS`.
- **Limpeza local de posts (`client/js/demo-seed.js`)**: `isOldOrMockPost` também verifica `p.owner` e `p.routeId` (além de `p.author`) durante `purgeMockDemoSeed`.
- **Cache do Service Worker (`client/sw.js`)**: `CACHE_NAME` incrementado para `vox-pwa-v7.107-real-network-audio-video-upload` e metadados de release atualizados.

### TURN para redes móveis: Worker de credenciais e nova tentativa depois de falha (REV-10)
- **Worker novo** em `workers/turn/`: entrega credenciais temporárias (4 h) do Cloudflare Realtime TURN só às origens do app. Para de entregar no teto do mês (`BUDGET_GB`, padrão 800 GB, lido da API de análise do Cloudflare) ou com o uso desconhecido, e limita 30 credenciais por IP por hora (guarda só hash do IP). Deploy manual pelo mantenedor ([README](./workers/turn/README.md)).
- **No app** (`client/js/turn-credentials.js`): quando uma conexão direta falha sem TURN, pede credencial e quem inicia tenta esse par de novo, uma vez por sessão. Conexões novas passam a levar o TURN, mas o ICE continua preferindo o caminho direto. No modo "só TURN", pede ao abrir. As credenciais ficam só em memória e, depois de erro ou recusa, o app espera (`Retry-After`, até 1 h).
- **Desligado até o deploy:** `turnCredentialsUrl` vazio em `signaling.json` mantém o comportamento de antes. O lint passa a cobrir `workers/`. Testes novos em `tests/turn-worker.test.js` e `tests/turn-credentials.test.js`; SW `v7.106`.

### Teste E2E de dois navegadores na malha P2P no CI (PM-99)
- Novos scripts `scripts/mesh-e2e.mjs` e `scripts/nostr-ephemeral-relay.mjs` (zero dependências externas além de `playwright-core` + Chromium): sobem o app estático, o servidor WebSocket (`relay/signaling.py`) e um relay Nostr efêmero (`kind 25050`), abrem dois contextos Chromium isolados, completam a entrada, conectam WebRTC `vox-peer-v0` em duas rodadas separadas (`ws` e `nostr`) e verificam a chegada do post assinado no feed do segundo navegador.
- Correção de corrida WebRTC detectada pelo novo E2E em `client/js/webrtc-peer.js`: rastreamento de `makingOffer` durante `createOffer()` (evita glare enquanto `signalingState` ainda está `"stable"`), fila `pendingIceCandidates` para candidatos que chegam antes de `setRemoteDescription` e guarda de identidade `RTCPeerConnection` após `await` para não fechar a conexão substituta.
- Novo job `e2e-mesh` em `.github/workflows/ci.yml` e testes unitários em `tests/nostr-ephemeral-relay.test.js` e `tests/webrtc.test.js`. SW `v7.105`.

### Medição local de sinalização (WebSocket vs Nostr) em `#/status` (PM-18)
- Novo módulo `client/js/signaling-telemetry.js` ligado a `webrtc-peer.js` e `nostr-transport.js`: conta tentativas, sucessos, falhas e tempo médio de conexão por caminho (`ws` vs `nostr`), além do tempo até o primeiro par abrir `vox-peer-v0` em cada sessão (últimas 30 sessões). Tudo fica apenas no `localStorage` do aparelho, sem envio automático e sem IDs de pares.
- `#/status` (`render/status.js` + `app/screens-status.js`) passa a exibir a tabela comparativa WebSocket × Nostr, última/média/mediana do primeiro par e botões **Copiar relatório** (para a retrospectiva do piloto) e **Zerar**. Testes em `tests/signaling-telemetry.test.js` e `tests/status-render.test.js`. SW `v7.104`.

### Segurança: diretório de perfis sem poluição de protótipo e URL de avatar validada (CodeQL 199/200/201/166)
- `client/js/profile-directory.js` passou a manipular os cartões em `Map` e recusar chaves reservadas (`__proto__`, `constructor`, `prototype`).
- `client/js/shared/html.js` exporta `sanitizeMediaUrl`, aplicada em `client/js/app/screens-community.js` antes de atualizar `img.src` ao vivo pela malha. Testes em `tests/escape-valores-rede.test.js`. SW `v7.103`.

### Configurações de rede: campos de TURN escapados (alerta 112 do CodeQL)
- `client/js/render/network.js` punha o endereço, o usuário e a credencial do servidor TURN direto no atributo `value`, sem escapar. O que a pessoa digitava (ou colava) nesses campos podia virar marcação ao reabrir as configurações. Os três campos e o host do relay no rótulo de estado agora passam por `escapeHtml`.
- Teste em `tests/render.test.js`. SW `v7.102`.

### Armazenamento durável plugado ao ter conta e ajuste de backlog para fundamentais
- `storage-persistence.js` saiu da lista de módulos não plugados e passou a rodar por `client/js/app/storage-durability-flow.js` no boot (`app.js`) e ao aceitar o pacto (`app/onboarding.js`): quem já tem conta pede persistência (`navigator.storage.persist()`) e, em aba comum do Safari/WebKit, vê uma vez a faixa orientando adicionar o Vox à Tela de Início contra a limpeza automática de 7 dias.
- Quem só está lendo não recebe o pedido nem a faixa até concluir a entrada. Testes novos em `tests/storage-durability-flow.test.js`. SW `v7.101`.
- `docs/ROADMAP.md` e `docs/FEATURES.md` atualizados para refletir entregas recentes (`#92`, `#94`+`#115`, `#101`, `#108`, `#118`) e promover os fundamentos (`REV-14`, `PM-72`, `REV-10`) para `Agora (P0)`.

### Link de convite já preenche a entrada
- Quem abre `#/connect/<id>?convite=` sem ter entrado ainda: o aparelho guarda quem chamou (7 dias, só local, `client/js/invite-arrival.js`). A tela de entrada diz "Ana te chamou para o Vox" e avisa que Ana fica nos contatos.
- Depois do pacto (18+), quem chamou vira contato (com o aviso "adicionou você") e a pessoa cai na tela de quem chamou, com o cartão do vínculo para aceitar. O convite de compartilhar o próprio link fica para depois, em vez de mais uma tela.
- O vínculo assinado continua sendo aceito à mão, no cartão. Teste novo em `tests/invite-arrival.test.js`; SW `v7.100`.

### Onboarding só na primeira ação que escreve, em duas telas, e "Já tenho conta" com o QR do outro aparelho
- Quem abre o Vox lê na hora: **Início**, **Pessoas**, link de convite (**Conectar**) e link de sincronização entraram na leitura antes de entrar (PM-54). A entrada aparece na primeira curtida, resposta, post ou voto, ou no botão **Entrar no Vox**. A faixa de baixo ficou com uma frase só.
- Saiu a tela de portão "Entrar — sou humano" (e a arte da cantina saiu do precache, -79 KB). Quem chega por uma tela de escrita (compor, mensagem, carteira, votar) vai direto para a entrada.
- Os botões de login dizem o que fazem: **Nome e foto do Google / da Meta / do GitHub**. Eles não levam a conta para outro aparelho.
- Quem é novo vê duas telas em vez de quatro: **Entrar no Vox** (Google, Meta ou GitHub trazem nome e foto, ou a pessoa escreve o nome) e o pacto (18+). Saíram a tela de boas-vindas com os três cartões de princípios e o menu "Como quer entrar?"; o pacto no onboarding ficou só com a confirmação de 18+ e as ações.
- **Já tenho conta** explica o caminho com o outro aparelho (Perfil → QR para outro aparelho) e, sem ele, entra pelos backups do e-mail (`.txt`, vários de uma vez) com a Senha Soberana, ou só pela Senha. Login com Google ou Meta continua sem levar a conta para outro aparelho (PM-90): o ID do login não é segredo.
- Removidas de `agora.css` as regras das telas que saíram (3,6 KB). Testes de propósito alterados: `tests/onboarding-steps.test.js` (etapas `entry`, `have` e `pact`), `tests/sovereign-agora.test.js` (sem o título antigo e os cartões de princípios), `tests/cantina-gate.test.js` e `tests/read-first.test.js` (Início e Pessoas abrem para leitura; saíram os testes do clique por baixo do portão) e `tests/render.test.js` (saiu o teste do portão). SW `v7.99`.

### Valores de fora escapados antes de entrar na tela
- O formato da foto de um post (`aspectRatio`) vem de quem publicou; agora só valores conhecidos (`original`, `1:1`, `4:5`, `3:4`, `4:3`, `16:9`, `9:16`) entram no HTML, pelo novo `normalizePostAspect` em `render/util.js`. Vale no feed e no tópico.
- Escapados também: os endereços de relay nas configurações de rede, o @handle no formulário de reivindicação, a inicial do avatar no perfil e o nome da comunidade no texto alternativo da foto.
- Achados na triagem dos alertas do CodeQL na `main`. Teste novo em `tests/escape-valores-rede.test.js`; SW `v7.98`.

### Moderador natural: a moderação prevalece e a data do arquivamento é conferida (revisão do #94)
- Atrás da flag `vox.lab.moderador`. Um arquivamento natural sobre o post de outra pessoa tornava visível de novo um post que a moderação tinha escondido; agora o que a moderação escondeu não é substituído nem desfeito pelo arquivamento natural (`client/js/moderation.js`).
- O `ts` do arquivamento, assinado pelo padrinho, só vale entre a data do post e o relógio do aparelho, com 5 minutos de folga (`isPlausibleHideTime` em `client/js/natural-mod.js`). Data no futuro impedia o `unhide` da moderação de desfazer; data retroativa zerava a contagem de reversões.
- Limite que continua: sobre post antigo, anterior às reversões, a data retroativa ainda passa (descrito em `docs/specs/moderador-natural-v0.md`).
- 3 testes novos em `tests/natural-mod.test.js`. SW `v7.97`.

### Moderador natural (PM-83, lotes A a F)
- Lógica de quem responde por quem a partir dos vínculos assinados: padrinho, ou a pessoa mais próxima (vínculo comum mais antigo, membro da comunidade primeiro), nunca a outra parte. Tela **Meus vínculos** no topo de Pessoas. Laboratório `vox.lab.moderador`.
- **Lote E:** "Pedir mediação" vai, por mensagem cifrada, ao moderador natural de cada parte, com o cartão do post e sem arquivar nada; sem vínculo, segue para a moderação da comunidade.
- **Lotes B a D:** a denúncia também vai, por mensagem cifrada, ao moderador natural de cada lado. O aviso a N1 sai do aparelho da moderação, para N1 não saber quem denunciou; o caso guardado não tem quem denunciou; motivo grave não vai. Em Pessoas → Meus vínculos: arquivar para todos (só padrinho, com a prova do vínculo, até 30 afilhados e menos de 3 reversões em 90 dias), mandar para revisão ou não decidir. Os outros aparelhos conferem a prova antes de esconder; a moderação desfaz.
- **Lote F:** trocar de padrinho uma vez (vale 7 dias depois, com as duas assinaturas) e vínculo "só para mediação", que nunca dá poder de arquivar. As opções aparecem no cartão do convite com a flag.
- Precache: os 4 módulos novos entram no `SHELL_ASSETS`; testes de `verifyLink` ajustados para devolver `mediationOnly` e `switchFrom`. SW `v7.96`.

### Sorteio cívico (lote 4)
- Na aba de avisos, a moderação cria um sorteio com a lista de membros congelada. Testemunhas se comprometem com um segredo e revelam depois do fecho; a moderação apura e todo aparelho recalcula o mesmo resultado. Basta uma testemunha honesta; quem não revela fica apontado. Laboratório `vox.lab.aviso`.
- Precache: `logo-mark.png` e `icon-white-192.png` com paleta (−20 KB, visualmente iguais). SW `v7.95`.

### Aviso de contato: limite de alertas e sem consulta extra ao abrir
- No máximo 3 alertas (toast e notificação do sistema) por hora para "adicionou você". Como chave nova não custa nada, alguém poderia encher a tela de alertas; os avisos além do limite entram só na seção **Quem adicionou você**.
- O app não consulta mais a caixa de mensagens do relay ao abrir, em qualquer tela. A consulta segue ao entrar em **Pessoas** e em **Mensagens**.
- Teste novo em `tests/contact-notify.test.js`; SW `v7.94`.

### Precache sem teto de bytes (PM-02)
- Decisão do mantenedor (2026-11-12): o precache deixa de ter teto. O teste `tests/shell-reachability.test.js` continua somando o shell e imprime o total, mas nenhum número reprova o CI; saíram a constante `SHELL_BUDGET_BYTES` e o histórico de medições.
- A disciplina de manter o precache enxuto dentro do razoável passa a ser cobrada na revisão (regra em [docs/HARDENING.md](./docs/HARDENING.md), seção "Peso do precache"). O teste PM-04 (módulo inalcançável fora do precache) não mudou.

### Diretório: domínio do avatar do Google conferido pelo host da URL
- `client/js/people-index.js` decidia se um avatar era do Google ou da Meta procurando o domínio em qualquer parte da URL (alertas do CodeQL). A regra do Google agora lê o host com `new URL`, exige `https:` e aceita só `googleusercontent.com` e subdomínios. A regra da Meta saiu: só valia para URLs idênticas, caso que a comparação anterior já resolve.
- `client/js/app/contact-notify-flow.js` importa `shortId` de `short-id.js`, não mais de `render/util.js`.
- Teste novo em `tests/people-index.test.js`. SW `v7.93`.

### Domínio não importa mais a camada de UI para escapar texto
- Nada muda na tela. `escapeHtml` saiu de `client/js/render/util.js` para `client/js/shared/html.js` (módulo sem imports) e `shortId` para `client/js/short-id.js` (domínio, porque conhece a conta oficial). `render/util.js` reexporta os dois, então os módulos da UI seguem importando de lá.
- Seis módulos do domínio (`civic-credential.js`, `community-unread.js`, `explode-dispatch.js`, `inline-composer.js`, `perma-notary.js`, `people-index.js`) passam a importar da origem. Nenhum módulo de domínio importa mais `render/util.js`; sobra o `render.js`, que é o barril da própria UI.
- As duas funções ganharam JSDoc (eram dívida) e saíram de `scripts/docs-debt.json` pelo `--prune`.
- Peso: +1.454 B de cabeçalho e JSDoc, sem código novo, pagos em parte tirando de `style.css` e `agora.css` 33 seletores de 23 classes que nenhum JS/HTML do cliente gera mais (-970 B). Nenhuma regra inteira saiu: só o seletor órfão dentro da lista, então o estilo de quem aparece na tela não muda. Medido em 2.019.122 bytes após o merge da `main` (teto de 2.019.348 bytes mantido).
- SW `v7.92`.

### Aviso cifrado quando alguém adiciona você aos contatos
- Ao adicionar alguém aos contatos (em **Conectar** ou na lista de membros da comunidade), o aparelho envia um aviso assinado e cifrado E2E pelo canal direto (`kind: "contact_added"`, sem criar mensagem falsa na conversa de DM).
- Quem recebe vê o aviso na seção **Quem adicionou você** no topo de **Pessoas** (`#/people`), com botão **Adicionar de volta** e **Dispensar**, além de toast no app e notificação do sistema se autorizada.
- Seguir autor continua silencioso para preservar o anonimato de leitura.
- Módulos `client/js/contact-notify.js` e `client/js/app/contact-notify-flow.js`; testes em `tests/contact-notify.test.js`; SW `v7.91`.

### Diretório e prévia de conexão usam a foto carregada e não escondem outras contas Google/Meta
- A linha do diretório de cidadãos (`renderPeopleResultRow`) e a prévia de conexão (`renderConnectPreview`) passam `p.avatarUrl` / `profile.avatar` para `renderAvatarHtml`, em vez de depender só do cartão sincronizado em `profileDirectory`.
- Corrigida a deduplicação social em `profile-directory.js` (`hasSameSocialAvatar` considerava iguais quaisquer duas URLs de Google/Meta distintas, apagando o outro cartão em `localStorage`, e `normalizeSocialAvatarBase` perdia `?psid=/asid=` do Facebook) e em `people-index.js` / `local-account.js` (mesmo nome + domínios Google/Meta diferentes deixam de colidir). Duas contas Google/Meta distintas com o mesmo nome agora aparecem separadas no diretório com suas fotos.
- Testes novos em `tests/people-chosen-name.test.js` e `tests/people-index.test.js`.
- SW `v7.90`.

### Política do teto de bytes do precache (PM-02)
- Atualizadas a nota em `tests/shell-reachability.test.js` e a seção **Peso do precache (PM-02)** em [docs/HARDENING.md](./docs/HARDENING.md): o orçamento do precache segue como disciplina para crescer o mínimo e evitar desperdício real, mas deixa de ser limite duro que exija cortes improdutivos quando uma mudança já está enxuta. Limites de código e JSDoc seguem inalterados.

### Backup semanal e mensal no seu e-mail
- Nova seção **Backup no seu e-mail** em Sua rede (`#/settings`): liga com a Senha Soberana uma vez; semanal e mensal podem ser desligados. Ao abrir o app com um backup vencido, um aviso oferece **Enviar para meu e-mail**: o app prepara um `.txt` cifrado e abre o compartilhar do sistema (Gmail, Outlook, Mail); onde o navegador não compartilha arquivo, baixa.
- Sem servidor: o Vox não guarda nem conhece o endereço. O arquivo leva as chaves (com a de DM), perfil, Pix, contatos, texto das DMs e os próprios posts do período; só a Senha abre. O mensal repete de propósito o conteúdo das semanas.
- **Restaurar Backup** (Perfil) aceita vários arquivos `.txt` de uma vez e aplica do mais antigo ao mais novo.
- Depois da revisão: chaves e par de backup num só envelope de 600 mil iterações (antes as chaves iam no `.voxid`, de 210 mil); post editado ou apagado no período entra no backup; o arquivo é montado antes do toque, para o compartilhar não recusar por demora; misturar `.voxid` com backups dá erro claro em vez de ignorar arquivos; o download só libera o endereço temporário depois (`share.downloadBlob`, usado também pelo `.voxid`); as DMs são lidas numa leitura só (`cache-node.getAllDmMessages`).
- Peso: os dois módulos novos e a ligação nas telas (+13,4 KB). Pagos em parte removendo a folha POSSE pós-publicação, que nada abria desde o cockpit Ecoe (2168dae; -9,5 KB com o CSS; decisão do mantenedor; 4 testes que liam o código da folha saíram ou foram ajustados), e recomprimindo `icons/icon-mark-black-128.png` em paleta exata (pixels idênticos, -517 B). O resto, 2.717 B, sobe o teto do precache para 2.004.623 bytes.
- Testes novos em `tests/inbox-backup.test.js`; documentação em [IDENTITY.md](./docs/IDENTITY.md#backup-no-seu-e-mail-clientjsinbox-backupjs-clientjsappinbox-backup-uijs).
- SW `v7.89`.

### Contas sem nome não sujam mais a rede
- Uma conta que nunca escolheu nome (a chave criada na primeira visita, numa aba anônima ou num navegador novo) não manda mais cartão de perfil para a memória central, para a malha nem para o Arweave. Era a origem das centenas de perfis vazios no NodeZero. Assim que a pessoa escolhe um nome, o cartão passa a sair como antes.
- O aparelho para de publicar juntas todas as contas do cofre: só a conta ativa publica o próprio cartão. Publicar todas de uma vez contava a quem lesse que eram da mesma pessoa.
- Quem desligou "aparecer na malha" não tem mais o próprio cartão reenviado pela sincronização com a memória central.
- Cartão sem nome que chega de um app antigo ou da memória central não é guardado nem repassado.
- Peso pago removendo 13 exportações que nada usava (textos e listas soltas em `i18n-pt-br.js`, `bsky-feed.js`, `media-lofi.js`, `gossip-retract-ui.js`, `peers.js`, `app/photo-tag-persist.js`) e a regra CSS `.gossip-edited-pill`, que nada gerava.
- Teste novo em `tests/profile-card-share.test.js`; emenda no [ADR-003](./docs/adr/003-profile-card-gossip.md).
- SW `v7.88`.

### Diretório: homônimo de outra chave não some mais dentro de "Você"
- Quando outra conta tinha exatamente o seu nome, o diretório a tratava como você e a escondia dentro da linha "Você". Duas pessoas reais com o mesmo nome (duas "Maria Silva") não se viam. Achado com duas contas "Yuri Kayel" do mantenedor, uma em cada navegador: cada uma só via a si mesma.
- Agora o nome igual só une contas que moram no mesmo aparelho (a sua e as do seu cofre), como antes. Uma chave de fora com o mesmo nome aparece como outra pessoa. A união por foto (mesma foto do Google ou da Meta) não mudou.
- Teste novo em `tests/people-index.test.js`; o teste que une as contas do cofre com o mesmo nome segue igual.
- SW `v7.87`.

### Selo "Malha ativa" nas configurações
- O selo **Malha ativa / Offline / Só leitura** saiu da barra do topo (pedido do mantenedor) e passou para o cabeçalho da tela **Sua rede** (`#/settings`), antes dos outros estados. Continua levando à Saúde do nó, com o detalhe (ex.: "2 aparelhos") ao passar o mouse. O estado da rede segue também no rodapé da barra lateral e na gaveta de identidade, como antes.
- `render/shell.js` era do Lote A do Antigravity, mas não havia trabalho dele em aberto no arquivo; a mudança foi feita a pedido direto do mantenedor e registrada no `lobby.md`.
- SW `v7.86` (era v7.83; a main chegou a v7.85 com o #102 e o #104).

### Nomes de usuário no amarelo da Ágora Soberana
- O nome de quem publica aparece no amarelo do design system (`--sa-secondary`, o mesmo da faixa "Bem-vindo ao Vox"), em post, resposta, legenda de foto, cabeçalho do perfil e lista de membros da comunidade. Antes era o branco do texto. No modo claro o token já troca para o ocre escuro, que mantém contraste AA sobre o fundo claro.
- Sobre a foto, o nome usa o amarelo claro fixo (`--sa-secondary-fixed-dim`, novo token em `client/css/agora.css`) nos dois modos, porque ali o fundo é a imagem, não o tema.
- SW `v7.85`.

### Roadmap e backlog de 2027 (documentação)
- **Calendário 2027 no [ROADMAP](./docs/ROADMAP.md#calendário-2027):** dezembro e os quatro trimestres, com tema, marco (G1, G2, G3), itens por ID e uma data de desistência em cada trimestre. Todo ID aberto ganhou um trimestre ou entrou na lista "fora de 2027".
- **Brainstorm do ano** em [docs/brainstorms/brainstorm-roadmap-2027.md](./docs/brainstorms/brainstorm-roadmap-2027.md): norte de dez/2027 com piso e meta, datas fixas (NLnet, assinatura v2, assembleias, semestres, eleição municipal de 2028), ideias por eixo, triagem, riscos e decisões pendentes do mantenedor.
- **Backlog:** 11 linhas novas (PM-99…PM-109: teste de dois navegadores no CI, modo ensaio, lápide de conta, fim da convivência v1, relatório trimestral, garantia da praça, caminho de volta do POSSE, árvore do repasse, turma de extensão, editais brasileiros, preparo de 2028) e 4 promovidas do brainstorm de melhorias (PM-01, PM-13, PM-18, PM-23). Sem mudança de código nem de SW.

### Corte da gênese nos servidores e na malha P2P; gênese em 12/11 00:00
- **Gênese passa para 2026-11-12 00:00 (Brasília)** (era 11/11 20:55), a pedido do mantenedor: "nada anterior a hoje". As contas e os posts criados entre 20:55 e a meia-noite também ficam de fora.
- **Memória central recusa o que o cliente já recusa** (relay Python em [`relay/genesis_guard.py`](./relay/genesis_guard.py), nó em C# em `packaging/zero-central-memory-windows/src/GenesisGuard.cs`): cartão de conta de teste, post de autor de teste e post criado antes da gênese não entram. O que já está no disco sai ao carregar o estado. Motivo: um aparelho ainda na versão antiga reenviava tudo na primeira sincronização, e o NodeZero, limpo à mão duas vezes, voltava a ter 134 perfis de teste segundos depois.
- **Malha P2P:** quem recebe um GOSSIP (ou GOSSIP_UPDATE) de conta de teste ou de post anterior à gênese não guarda nem repassa (`client/js/peers.js`). Antes só a purga da abertura seguinte limpava.
- **Fonte única:** a lista e a data continuam em `client/js`; `node scripts/gen-genesis-guard.mjs` gera `relay/genesis_data.py` e `GenesisData.cs`, e `tests/genesis-guard-sync.test.js` falha se divergirem. O CI do Windows compila o nó e roda `GenesisGuardCheck.cs`.
- Testes: `tests/gossip-retract.test.js` usava datas de 1970 (`ts: 1000`), que agora são anteriores à gênese; as datas passaram a ser relativas a `GENESIS_MS`, com os mesmos intervalos.
- O NodeZero só passa a recusar depois de recompilado e reinstalado (`packaging/zero-central-memory-windows/build.ps1`). SW `v7.84` (v7.83 está no #101).

### Lote UI 2 das telas sem layout do Stitch: compositores e entrada
- **Compositor que não pode abrir agora explica e dá saída.** Aviso para quem não é da moderação: "Avisos são da moderação", com "Abrir um tópico" e "← Voltar à comunidade" (antes era uma frase solta). Oferta em comunidade sem feira: "Feira comunitária não ativada", com "Propor a abertura da feira" (abre o compositor de proposta da comunidade) e volta (antes era uma caixa vermelha de erro). A aba Feira da comunidade usa o mesmo bloco e ganhou o atalho para propor.
- **Etapas do compositor sem vão:** saiu a altura mínima de 180px do corpo da etapa, que deixava um buraco entre o campo e os botões Voltar/Continuar nas etapas curtas.
- **Onboarding, "pular":** o botão dizia "Pular — continuar só com vx_" (a chave crua como identidade). Agora diz "Pular por agora — escolho o nome depois", com a nota de que sem nome a conta não aparece no diretório de pessoas e que dá para escolher em Perfil.
- SW `v7.82`.

### Lote UI 1 das telas sem layout do Stitch
- **Diretório de Cidadãos:** só aparece quem escolheu um nome (mais você e o perfil Vox). Contas só com a chave `vx_…` — da malha, do cofre deste aparelho ou dos contatos — saem da lista; continuam achadas pela chave completa na busca. A linha mostra nome e @, sem a chave (que fica no perfil). Sua própria conta ainda sem nome aparece como "Você", com o botão "Escolher nome". Linhas separadas por fio, ações compactas; "Mensagem P2P" virou "Mensagem".
- **`#/compose`** abre o compositor (antes caía em "Página não encontrada").
- **Saúde do nó:** a leitura do Arweave aparece como Normal / Instável / Leitura reserva, não o código interno (`all_ok`).
- **Voxpedia:** o título abre a página; antes, no celular, ela começava pelo índice.
- **Guias da rede e da carteira:** a escolha da primeira etapa virou cartões de opção (como o "O que você vai publicar?"), com a explicação de cada opção à vista.
- Precache: +4,8 KB pagos recomprimindo `icons/icon-white-192.png` em paleta (pixels idênticos, −10,1 KB); teto baixado para 0,2% acima do medido.
- SW `v7.81` (v7.79 reservado ao #94, v7.80 ao #98).

### Data de corte da rede viva (gênese) e purga dos dados de teste
- **Gênese em 2026-11-11 20:55 (Brasília):** o que foi publicado antes é tratado como teste. A leitura do Arweave (GraphQL) e a memória central deixam esses itens de fora.
- **Purga no aparelho, a cada abertura do app (decisão do mantenedor):** apaga do aparelho, sem volta, posts e cartões de perfil anteriores à gênese, as comunidades `demo-*` e a conta de teste `vx_WAqxgW` dos contatos. Isso inclui posts antigos da própria pessoa. Nada é apagado no Arweave; só a cópia local.
- **Contas de teste fora do diretório (pedido do mantenedor):** as 128 contas criadas nos testes (sem nome escolhido, a Ana Lúcia de teste e as seis contas "Yuri Kayel" do mantenedor, inclusive a que ele usava) estão em [`client/js/data/test-route-ids.js`](./client/js/data/test-route-ids.js). O aparelho apaga cartão, contato e posts delas e recusa cartão novo delas vindo da malha ou da memória central: cada aparelho regravava o cartão com a data do recebimento, então o corte por data sozinho não as tirava. Fica só o perfil oficial Vox; nos aparelhos do mantenedor, a chave da conta antiga sai pelo botão "Apagar conta local" do perfil.
- Corrige a definição circular de `--sa-error` (o vermelho de erro do tema escuro ficava indefinido).
- SW `v7.80` (v7.79 está reservado ao #94).

### Norma de documentação e revisão das últimas 24 h (PM-98)
- **Norma nova** em [docs/process/documentacao.md](./docs/process/documentacao.md): cabeçalho em todo módulo, JSDoc completo em todo export (`@param`, `@returns`, `@throws`, `@type` com unidade), o porquê nos comentários e a tabela do que atualizar em cada tipo de mudança (spec, FEATURES, ROADMAP, ADR, THREAT-MODEL, CHANGELOG).
- **`npm run audit:docs`** ([scripts/docs-audit.mjs](./scripts/docs-audit.mjs)) lê a árvore sintática e reprova export sem JSDoc, parâmetro sem `@param`, retorno sem `@returns`, link relativo quebrado e doc fora do índice. Entra no `npm run validate` e no CI. A dívida antiga (2.296 itens, medida na `main`) fica em [scripts/docs-debt.json](./scripts/docs-debt.json) como catraca: só diminui.
- **Código das últimas 24 h documentado por completo** (−252 itens de dívida): aviso assinado, página leve de conferência, chamada de ação, competências, termo de convivência, denúncia e mediação, assinatura (`signed-verify.js`), armazenamento por modo e Guardião, DM. Só comentários mudaram; os tokens do código foram comparados antes e depois.
- Documentação técnica alinhada: a spec do aviso dizia "proposta, não implementada" e agora diz o que está no ar e em qual PR; o FEATURES ganhou as linhas do aviso, da chamada de ação, das competências, do termo e da mediação; o ROADMAP ganhou o **PM-97**. Um comentário solto em `report.js` voltou para a função certa e o cabeçalho de `screens-community.js` voltou para o topo.
- Precache: os comentários vão para o celular (o app não tem build). Foram pagos trocando `cantina-gate.jpg` por WebP (−40,5 KB, visualmente igual; a mesma troca do PR #94). Teto do orçamento baixado para 0,2% acima do medido. SW `v7.78` (era v7.75; subiu no merge com a main, que já estava em v7.77).
### Telas 6–8 do Stitch: tópico, página da comunidade e pauta
- **Tópico:** trilha "Comunidades / comunidade / Tópico", post original como estela com friso, título serifado, divisor "◆ Respostas (N)" em bronze, linhas-guia por nível de resposta (até 4) e doca "Escreva sua resposta…" presa acima da barra inferior no celular (some em tópico encerrado).
- **Página da comunidade:** números reais (membros conhecidos, tópicos carregados, pautas em votação), pauta aberta em destaque na aba Posts e coluna lateral com "Sustentada por vizinhos" e a semeadura em telas largas (≥1100px). A coluna lateral volta de propósito (antes tinha sido tirada); o teste de render que proibia a coluna foi ajustado.
- **Pauta:** trilha até "Governança / Pauta", proponente em destaque, apuração por opção com porcentagem e, em telas largas, apuração e cédula numa coluna ao lado. Botões da cédula com `aria-pressed`.
- Precache: a camada nova foi paga tirando 18,9 KB de regras CSS que nenhuma tela usa mais (barra de apuração antiga, cartões e abas antigos de comunidade e feed, restos da camada anterior); conferido com estilo computado idêntico em todas as rotas, antes e depois da poda. A tela da pauta saiu de `render/community.js` para `render/proposal.js`. Teto do orçamento mantido (o medido ficou abaixo dele). Dois testes que exigiam o CSS do título de post de foto e do wordmark V/O/X antigo (que nenhuma tela desenha mais) foram ajustados. SW `v7.77`.

### Correções de tela achadas no tour Playwright (P0)
- **Botões ativos sem texto:** `--primary` nunca foi definido no CSS, então a ordenação ativa da comunidade ("Atividade Recente"), a tag cívica ativa e a pílula de tag ficavam com texto branco em fundo transparente. Agora usam `--accent` / `--on-accent`, que acompanham o tema claro e escuro.
- **Comunidade rolava de lado no celular:** as abas Posts / Membros / Classificados / Governança alargavam a página para 462px numa tela de 412px. Agora rolam dentro da própria barra.
- **Palavras quebradas no meio** ("e/stimativa", "0.0 M/B"): `.card .meta` usava `word-break: break-all`; passou a `overflow-wrap: anywhere`, que só quebra o que não cabe (endereços longos).
- **Erro vermelho no primeiro passo do onboarding** ("Google/Meta requerem oauth.json…"): sai o erro; os botões de Google e Meta só aparecem quando o `config/oauth.json` traz o id do cliente.
- **Rota inexistente caía na Ágora sem aviso:** nova tela "Página não encontrada" com o endereço pedido e links de volta; `#/@arroba` passa a abrir o perfil do handle.
- SW `v7.76`.

### ADR-023, emenda 1 (aceita): moderador natural
- Mediação vai para o padrinho (ou o mais próximo) das duas partes, sem arquivar nada. "Mais próximo" só por vínculo assinado, sem sinais de interação. Teto de 30 afilhados com poder firme; perda do papel por 3 reversões em 90 dias, por comunidade; recusar sem custo; "Meus vínculos"; trocar de padrinho uma vez; vínculo só para mediação. Ordem dos lotes do PM-83.

### Termo de convivência e pedido de mediação (lote 3)
- A moderação pode publicar um **termo de convivência**; quem entra assina o hash do termo junto com a entrada. Se o termo mudar, quem já entrou é avisado e pode assinar de novo. Laboratório `vox.lab.aviso`.
- **Pedir mediação** no menu ⋯ do post: abre a conversa cifrada com a moderação com o cartão do post, sem ocultar nem arquivar nada.
- Precache: a imagem dentro do `icon.svg` passou a PNG com paleta (−12,7 KB, visualmente igual). SW `v7.73`.

### Competências só no aparelho (lote 2)
- Na aba de avisos, **Minhas competências** fica só no aparelho (não vai para o perfil nem para a rede) e serve para sugerir um papel quando chega uma chamada de ação com vaga. Sem diretório público. Laboratório `vox.lab.aviso`. SW `v7.72`.

### Chamada de ação no aviso (lote 1)
- A convocação ganha **papéis com vagas e quórum mínimo** ("Jurídico 2, comunicação 3"). Quem assume um papel manda a resposta assinada **por DM cifrada a quem convocou**; o público vê só a contagem por papel que a coordenação publica, e o estado (aberta, quórum atingido, sem quórum). Nomes só no aparelho da coordenação. Laboratório `vox.lab.aviso`.
- Precache: saiu o `profile-vox-official-512.png` (cópia exata do `icon-512.png`); o perfil oficial usa o `icon-white-192.png`. Teto do orçamento baixado para 0,2% acima do medido. Teste do avatar do perfil oficial ajustado ao arquivo novo. SW `v7.71`.

### Armazenamento por modo, banda proporcional e camadas de mídia só para economia
- **Nó leve: 100 MB fixos** (era 25). **Apoiador: de 512 MB a 1 GB** (era 250 MB; começa em 1 GB). **Modo Guardião: 2 GB fixos** (era a escolha entre 50 e 500 MB). O campo de disco fica travado em 100 no nó leve e aceita de 512 a 1024 no apoiador.
- **Banda proporcional ao disco**: até o dobro por dia. Nó leve de 50 para **200 MB/dia**, apoiador de 500 MB para **1 a 2 GB/dia**, Guardião até 4 GB/dia. A pessoa pode baixar o teto diário, nunca passar do dobro. O 4G segue com teto próprio (5 MB/dia). O assistente guiado oferece 50, 100, 150 ou 200 MB/dia.
- Na spec da replicação por grau, o teto único de 750 MB vira a tabela por modo.
- Os próprios posts **contam no teto**: a Full é o original publicado e o backup local. **Apagar aqui apaga para todo mundo**, pela retração assinada, e a tela avisa que não há volta.
- ADR-029: Half e Full **só economizam banda e espaço**, não controlam acesso. Quem segue pede a Full, e ninguém confere; saiu o comprovante de seguir.
- Testes que fixam os padrões e limites (`peers`, `seeder-guardian`, `supporter-mode`) atualizados para os valores novos; testes novos para o disco por modo e a banda proporcional. SW `v7.70`.

### ADR-030 (aceito): trazer do Bluesky (PESOS)
- A pessoa continua postando no Bluesky e traz os próprios posts para o Vox: fila com confirmação ao abrir o app, sem servidor, assinados pela chave dela, com o original (`origin`) dentro da assinatura. Destino padrão no perfil; comunidade só por escolha em cada item.
- Só posts de raiz da conta vinculada por login. Sem eco com a replicação Vox→Bluesky. Imagens pelo PDS da pessoa (o CDN do Bluesky não libera CORS); vídeo como link. Apagar no Bluesky segue a preferência da pessoa nas configurações: perguntar (padrão), apagar no Vox também ou manter.
- A preservação vem das cópias de quem segue (replicação e backup orgânico, idealmente em caixa preta, sem manuseio); o Arweave segue só como cartório.
- Recusados: nó assinando sem o aparelho, extensão que captura texto no X ou no Threads, webhook, e X/Threads/Instagram como fonte. Detalhes no [ADR](./docs/adr/030-trazer-do-bluesky-pesos.md).

### ADR-029 (aceito): mídia em duas camadas, 360p e 720p
- Decisões do mantenedor (11/11/2026):
  - **sem teto de 100 KB por item**: os pedaços ficam só como unidade de transporte;
  - **duas camadas**: quem **segue** o autor recebe a Full (720p, q80, Opus 96 kbps) sem fazer nada, e a guarda e serve a outros seguidores; quem não segue recebe só a Half (360p, q60, 48 kbps); nas configurações, dá para preferir a Half;
  - **30 fps** em todo vídeo.
- O Arweave fica como cartório (texto e hash).
- A [spec da mídia v2](./docs/specs/midia-v2.md), a [replicação por grau](./docs/specs/replicacao-por-grau-v0.md) e o PM-71 foram atualizados. A ferramenta de medição passou a 30 fps.
- Tamanhos das camadas novas ainda não medidos. Não há codificador no app ainda, então nada muda na tela.

### ADR-028 (aceito): ponte com o Fediverso via Bluesky
- Sem servidor ActivityPub próprio. Quem quiser ser seguido no Mastodon ou no Threads liga o Bridgy Fed na própria conta do Bluesky, para onde o Vox já publica. Aviso de núcleo não atravessa automaticamente. Gatilho para rever registrado no [ADR](./docs/adr/028-ponte-activitypub-via-bluesky.md).

### Aviso assinado: lote D (no app, atrás da flag de laboratório)
- Aba `#/c/<id>/avisos` e compositor `#/compose/aviso?c=<id>` em três etapas (tipo, texto, quando e onde), só para dono e moderação. Cartão com selo, código, respostas assinadas (membros e de fora separados) e contagem colada.
- Depois de publicar, a folha de envio mostra o texto do WhatsApp; o link de conferência só aparece quando a coordenação pede. "Colar respostas do WhatsApp" publica só os números; "Cancelar ou corrigir" publica um cancelamento assinado.
- Com `localStorage["vox.lab.aviso"] = "1"`, a comunidade mostra o aviso ativo no topo e o caminho para a aba. Sem a flag, nada aparece.
- Precache: os módulos do aviso (~31 KB) foram pagos tirando do precache o `icon-white-512.png` (41 KB), que dentro do app só aparecia em 48 px e agora usa o de 192 px, já cacheado. O arquivo de 512 px continua no ar para o manifesto do PWA e o OAuth. O teto desce pela catraca (2.062.350). SW `v7.69`. 6 testes.
- Corrigido antes do merge: o link de conferência gerado no app agora leva a forma assinada do aviso (`getPostRecord`); o registro local normalizado tem campos a mais e abria como "Não confie".

### Aviso assinado: lote C (página leve de conferência)
- `client/aviso.html` + `client/aviso/aviso-page.js`: abre o link de conferência sem conta e sem carregar o app, confere a assinatura no aparelho e mostra verde (chave já conhecida), amarelo (primeira vez: guarda a chave), vermelho (alterado) ou vermelho de chave nova para grupo **ou nome** já conhecido, com botão "A coordenação confirmou este código". Respostas prontas para colar no grupo (`wa.me`). CSP própria, sem rede (`connect-src 'none'`), fora do precache.
- A conferência de assinatura saiu de `local-account.js` para `client/js/signed-verify.js` (sem mudar comportamento) e a lógica de link/códigos para `client/aviso/aviso-link.js`, sem dependências (a página é entrada à parte, como `embed/`: fora do app e do precache). SW `v7.68`. 6 testes.

### Aviso assinado: link de conferência sob demanda
- O teste no WhatsApp mostrou que o link funciona, mas o paredão de texto é hostil. O aviso agora vai limpo; o link vai numa segunda mensagem, só quando a coordenação pede (`buildAvisoLinkMessage`). Dilemas e saídas futuras (link curto pelo Arweave, formato compacto) registrados na [spec](./docs/specs/aviso-assinado-v0.md#dilemas-registrados-em-11112026).

### Aviso assinado: lote B (contar respostas coladas, ainda não plugado)
- `client/js/aviso-replies.js`: lê os dois formatos de exportação do WhatsApp e linhas soltas, reconhece ciente, vou, talvez e não vou (palavras e emojis), fica com a última resposta de cada nome, ignora resposta com código de outro aviso e devolve só números. Em `UNPLUGGED_MODULES`: precache e `CACHE_NAME` sem mudança. 4 testes.

### Aviso assinado: lote A (lógica pura, ainda não plugada)
- `client/js/aviso.js`: montar e validar o aviso (`cobranca` recusado), selo só de dono ou moderação, topo, vencimento e cancelamento, respostas e contagem colada, códigos, texto do WhatsApp e link de conferência ([spec](./docs/specs/aviso-assinado-v0.md)). Fica em `UNPLUGGED_MODULES`: precache e `CACHE_NAME` sem mudança. 9 testes em `tests/aviso.test.js`.

### Docs: spec do aviso assinado (proposta)
- [Aviso assinado v0](./docs/specs/aviso-assinado-v0.md), primeira peça da [síntese](./docs/brainstorms/brainstorm-sintese-praca-de-colunas-2026-11-10.md):
  - o aviso é um tópico com campos de aviso, e só tem selo quando vem de dono ou moderação;
  - o texto vai pronto para o WhatsApp;
  - uma página leve, sem conta, confere a assinatura no celular de quem abre;
  - respostas assinadas no Vox e contagem das respostas coladas do WhatsApp, só com números.
- Proposta, **não implementada**: nada de código neste PR.
- As três perguntas abertas da spec respondidas: tipo desconhecido é guardado e repassado sem aparecer no feed; código de 4 caracteres basta; limite do link no WhatsApp fica para teste no piloto.

### Docs: a síntese troca a analogia "WeChat" pela ágora
- A [síntese — a praça de colunas](./docs/brainstorms/brainstorm-sintese-praca-de-colunas-2026-11-10.md) ganha a seção "A imagem: a ágora": mapa entre os edifícios da ágora de Atenas e as peças do Vox, o **sorteio** como peça candidata depois das seis, e onde a palavra não entra (marca pública, tela, romantização). O [doc dos nichos](./docs/brainstorms/brainstorm-nichos-colunas-wechat-democratico-2026-11-10.md) aponta a troca.

### Docs: brainstorms da captação, do refino e dos nichos, e a síntese dos seis
- [Dez estratégias de captação](./docs/brainstorms/brainstorm-captacao-por-perfil-2026-11-10.md), [refino: da praça-cartório à rede de ação](./docs/brainstorms/brainstorm-refino-rede-de-acao-e-soberania-2026-11-10.md) e [nichos como colunas de um "WeChat democrático"](./docs/brainstorms/brainstorm-nichos-colunas-wechat-democratico-2026-11-10.md), ligados ao [índice](./docs/README.md) e à [estratégia de 90 dias](./docs/strategy/estrategia-5-pontos-fracos-90-dias-2026-11.md). Só ideias; nada de código.
- [Síntese — a praça de colunas](./docs/brainstorms/brainstorm-sintese-praca-de-colunas-2026-11-10.md) consolida os seis brainstorms de 10/11 (vale a síntese quando divergirem), com pesquisa nova sobre o PL 5.746/2026 e o campo pró-democrático de centro e de direita. As seis peças comuns entram no ROADMAP como **candidatas**, sem caixa.

### Docs: brainstorms do terceiro lugar e do público
- [O Vox como "terceiro lugar"](./docs/brainstorms/brainstorm-terceiro-lugar-2026-11-10.md) e [para quem e com que gestos](./docs/brainstorms/brainstorm-publico-e-gestos-conhecidos-2026-11-10.md), ligados à [estratégia de 90 dias](./docs/strategy/estrategia-5-pontos-fracos-90-dias-2026-11.md) e ao índice. Ações candidatas; nada vira caixa no ROADMAP sem o mantenedor.

### Correção: o texto dizia Ed25519, a conta usa P-256 (SW v7.67)
- Três textos do app afirmavam que a chave da conta é **Ed25519**; a conta assina com **ECDSA P-256** (`key-lock.js`, `local-account.js`). Ed25519 só existe em `vox-identity.js`, ainda não plugado. O compositor e a criação de identidade deixam de citar algoritmo; a tela de status mostra "P-256 (ECDSA)".
- Mesma correção nas páginas de download e da revolução e em dois docs ([POSITIONING](./docs/product/POSITIONING.md), [infra participativa](./docs/strategy/infra-participativa-blindagem-crescimento.md)). Teste novo (`tests/rotulos-algoritmo-assinatura.test.js`) impede a volta do texto errado.

### Docs: rascunhos para o piloto G1 (estratégia de 90 dias)
- [Estratégia por ponto fraco](./docs/strategy/estrategia-5-pontos-fracos-90-dias-2026-11.md) registrada, com as decisões de 10/11: cunha do piloto é o modo assembleia para grupos de WhatsApp; segunda pessoa ainda não escolhida.
- Rascunhos prontos, **nada enviado e nenhuma issue criada**: [briefing do parecer do G1](./docs/legal/briefing-parecer-g1.md) (5 perguntas fechadas, REV-12/LAN-01), [roteiro da conversa](./docs/pilot/piloto-g1-roteiro-conversa.md) e [convite](./docs/pilot/piloto-g1-convite.md) do piloto (PIL-01), [10 primeiras tarefas e guia](./docs/process/primeiras-tarefas-contribuidor.md) (PM-41) e [segunda pessoa em etapas](./docs/process/segunda-pessoa-acesso-gradual.md) (LAN-30).

### Segurança: assinatura cobre campos aninhados (PM-85, SW v7.66)
- **Forma `sigv: 2`** (`client/js/sig-format.js`, [ADR-021 §2.6](./docs/adr/021-integridade-na-entrada-forma-assinada.md)): o texto assinado leva todas as chaves, ordenadas, em qualquer profundidade, então `photoTags` e `mediaRef` passam a ser cobertos. O `sigv` vai dentro do que é assinado; versão desconhecida não verifica.
- **Convivência:** o aparelho confere v1 e v2 desde já e passa a assinar v2 em **24/11/2026**, para quem ainda não atualizou não descartar os posts novos.
- **Marca de foto em post alheio v1** aparece como "não verificada".
- **Peso:** `sig-format.js` entrou no precache pago com a remoção de três funções que nada chamava (`renderPhotoTitleHtml`, `renderIgLikesLine`, `formatBlobSize`); o teto do PM-02 não mudou.

### Segurança: pipeline (PM-95)
- **CodeQL** (`.github/workflows/codeql.yml`): análise estática de actions, JS, Python e C# em todo PR, no `main` e toda segunda-feira (`security-extended`).
- **Dependabot** (`.github/dependabot.yml`): npm, imagem Docker do relay e GitHub Actions. O relay usa só a stdlib, então não há pip.
- **Actions fixadas por SHA de commit**, com a versão em comentário; o teste de inventário ([DEPENDENCIAS §5](./docs/DEPENDENCIAS.md)) quebra se aparecer action por tag.
- **Token do CI só lê** (`permissions: contents: read` no `ci.yml`).
- **Auditoria de segredos** (`scripts/secrets-audit.mjs`, com teste): pega chave PEM privada de qualquer tipo e JWK privada (o formato das chaves do Vox), em vez do grep de duas frases.
- **`.github/CODEOWNERS`** e ruleset do `main` com branch atualizada antes do merge (`strict`). Aprovação obrigatória fica para quando houver segunda pessoa revisora.

### Segurança: autorização no relay e no nó local (PM-94, SW v7.65)
- **Cofre com dono** ([ADR-027](./docs/adr/027-autorizacao-no-relay-dono-e-origem.md)): ao salvar, o aparelho manda uma prova derivada da Senha Soberana (`vault-crypto.deriveVaultOwnerToken`, outro sal, mesmo custo). O relay e o nó Windows guardam só o hash e passam a exigir a mesma prova para regravar ou revogar.
- **Caixa de DMs:** cada envelope leva uma chave de apagar cifrada para o destinatário (`del`). O relay só remove o envelope com ela (`X-Vox-Delete-Token`). Envelope de cliente antigo segue apagável até expirar.
- **Política de pedido** (`relay/request_guard.py`, `NodeRequestGuard` no nó Windows): `Host` de loopback (ou túnel liberado), escrita só das origens do app, `POST` só em `application/json` e limite de escritas por IP no relay Python. Novas variáveis: `VOX_RELAY_ALLOWED_HOSTS`, `VOX_RELAY_ALLOWED_ORIGINS`, `VOX_RELAY_WRITE_LIMIT_PER_MIN` ([kit do steward](./docs/operations/steward-relay-kit.md)).
- **Peso:** `server.py` não cresceu (731 → 722 linhas): o registro de seed saiu para `p2p_seeder.register_seed_request`; os cofres do nó Windows saíram para `VaultOwnerGuard.cs`.
- **Falta:** dono para memória central e relay cego (o conteúdo já é conferido por assinatura no aparelho).

### Segurança: trava das chaves depois do backup (PM-93 etapa 2, SW v7.64)
- **Depois do backup com a Senha Soberana** (cofre ou `.voxid` cifrado, senha de 12+ caracteres), assinatura e DM usam chaves **não exportáveis** no IndexedDB (`key-lock.js`, [ADR-026](./docs/adr/026-chaves-em-repouso-trava-depois-do-backup.md)). A cópia cifrada pelo aparelho sai do `localStorage`; a única cópia exportável é a cifrada pela senha.
- **Backup novo** pede a mesma senha. Restaurar pelo cofre ou pelo `.voxid` cifrado já volta travado.
- **Ordem segura:** a chave só troca depois de gravada e testada no IndexedDB e da cópia por senha salva. Se a chave travada some do aparelho, o app avisa e a conta volta pelo cofre com a senha.
- **Arquivo `.voxid`:** exportar e restaurar saíram de `local-account.js` (714 → 575 linhas) para `account-backup.js`.
- **Precache:** os 2 módulos novos foram pagos com a remoção do texto, das fotos e das respostas de demonstração por UF que ninguém lia (−20,6 KB); o teto do PM-02 desceu para 2.068.300 bytes.
- **Falta:** trocar a senha de uma conta travada; a carteira continua só cifrada pelo aparelho; sessão do Bluesky no PM-96.

### Segurança: chaves privadas cifradas no aparelho (PM-93 etapa 1, SW v7.63)
- **Chave do aparelho** ([ADR-026](./docs/adr/026-chaves-em-repouso-trava-depois-do-backup.md), `keystore.js`): uma chave AES-GCM-256 não exportável, guardada no IndexedDB, cifra as chaves privadas da conta, das contas extras, da DM e da carteira no `localStorage`. Elas só abrem na hora de assinar, abrir DM, publicar ou exportar backup.
- **Migração na abertura** (`key-at-rest.js`): o que estava em claro é cifrado; se o armazenamento mudar no meio, o item fica para a próxima abertura.
- **Sem troca de identidade:** se a chave do aparelho não abre, o app mostra erro em vez de gerar chave nova por cima. Navegador sem IndexedDB segue como antes.
- **Armazenamento persistente:** o app pede ao navegador para não apagar os dados sob pressão.
- **Falta (etapa 2):** assinatura com chave não exportável e trava depois do backup com a Senha Soberana.

### Segurança: cofre de recuperação v2 — só a Senha Soberana abre (PM-90, SW v7.62)
- **Cofre novo** ([ADR-025](./docs/adr/025-cofre-v2-so-a-senha-abre.md), `vault-crypto.js`): a chave sai só da Senha Soberana, por PBKDF2-SHA256 com 600 mil iterações e um sal aleatório por cofre, guardado no envelope. O endereço no servidor também sai da senha, pelo mesmo custo.
- **Login com Google ou Meta não abre mais o cofre.** Ele só enriquece o perfil e reencontra contas que já estão no aparelho. Em outro aparelho, a conta volta com a Senha Soberana, com o link ou QR de sincronização, ou com o arquivo de backup.
- **Cofres antigos** (`vault-legacy.js`):
  - **Na abertura:** o app revoga os cofres antigos que conhece e avisa uma vez para criar a Senha Soberana de novo.
  - **Cofre antigo de senha:** é cifrado de novo no formato v2 assim que abre.
  - **Servidores atualizados** (`relay/vault_store.py` e o nó Windows) só aceitam e servem o formato v2 ou a marca de revogado.
- **Link de sincronização:** leva o sal e as iterações do cofre v2; iterações fora da faixa são recusadas.
- **Relay:** o cofre saiu de `central_memory.py` para `relay/vault_store.py` (551 → 523 linhas).

### Segurança: servidor de memória por escolha e sincronização sem senha no link (PM-91, PM-92, SW v7.61)
- **O servidor de memória central só muda quando a pessoa aceita** (`memory-server-choice.js`).
  - **O que mudou:** link com `?memory=`, aviso de um aparelho conectado e endereço de túnel informado pelo servidor viram **sugestão**. Ao abrir, o app pergunta mostrando o domínio e explicando o que vai para lá.
  - **Recusa:** a sugestão recusada não volta.
  - **Endereço antigo:** o que uma versão anterior gravou sem perguntar vira sugestão, e o relay das DMs gravado junto com ele sai.
  - **Antes:** cada uma dessas fontes trocava o servidor sozinha, e tudo o que o aparelho gravava, inclusive o cofre, passava a ir para lá.
- **O link e o QR de sincronização não levam mais a Senha Soberana.**
  - **Na tela nova `#/sync`:** a senha é digitada no outro aparelho, e o cofre sai da barra de endereço e do histórico.
  - **Link antigo:** quem abre um link da versão anterior recebe o aviso para criar uma senha nova.
  - **Senha:** a Senha Soberana passa a exigir 12 caracteres.
- **Peso:** `images/cantina-gate.jpg` foi recomprimida (JPEG q85 progressivo, PSNR 39,6 dB, 143 → 119 KB) e pagou os dois módulos novos sem subir o teto do PM-02.

### Revisão de estado, arquitetura e DevSecOps (10/11, sem mudança no app)
- **[Revisão DevSecOps](./docs/audits/revisao-devsecops-2026-11-10.md):** a integridade do conteúdo na malha ficou sólida depois de #49 e PM-84…89, mas a custódia e a recuperação da identidade e a confiança no servidor de memória central têm **3 achados críticos e 3 altos**. Estão sob divulgação responsável e entram no ROADMAP como PM-90…PM-94; o PM-95 endurece o pipeline (CodeQL, Dependabot, actions por SHA, aprovação em arquivos de cripto).
- **Promessas corrigidas:** `SECURITY.md`, `IDENTITY.md` e ADR-014 diziam que o cofre era de "conhecimento zero" e que as chaves nunca ficavam em claro. Agora dizem o que o código faz hoje.
- THREAT-MODEL ganhou T20–T23.

### Correção: cartão de perfil não circula mais sem fim (PM-84, SW v7.60)
- **O aparelho só repassa o cartão de perfil que é novo para ele.** Antes, todo `PROFILE_CARD` que chegava pelo gossip era reaplicado e repassado, porque o "já visto" só olhava o banco de posts. Com duas abas da mesma origem ligadas aos mesmos pares, o cartão circulava sem fim: medimos 358 cartões/s e cerca de 1.100 requisições/s à memória central.
- **Como sabe que já viu:** guarda a versão de cada cartão (`editedAt` e assinatura), na memória da sessão e junto do cartão no diretório (`gossipCardAt`, `gossipCardSig`). Cartão de mesma versão ou mais velho não é reaplicado nem repassado. Mesma data com outra assinatura conta como outro cartão. O próprio cartão publicado já nasce marcado (`peers-gossip-profile.js`, `mesh-profile.js`).

### Correção: foto do composer volta a ir ao Arweave (PM-89, SW v7.59)
- **A mídia do post agora sobe:** com carteira conectada, o post com foto feito pelo composer ia ao Arweave sem a imagem e sem a tag `Media-Tx`. O código procurava a imagem num campo (`dataUrl`) que o blob separado do post não tem (ele usa `data`). O envio saiu do `inline-composer.js` para `topic-permaweb.js`, que lê o campo certo e tem teste.
- **Tipo da mídia certo:** `buildTags` punha sempre `Content-Type: application/json` e, para a mídia, acrescentava `image/webp` como segunda tag. Agora um `Content-Type` passado substitui o padrão; a foto vai com uma só tag, a do arquivo.
- **Peso do precache:** o módulo novo foi pago com a remoção de `buildUfDemoTopics` e das funções e textos que só ele usava (nada o chamava).

### Correção: foto chega também pela sincronização ao conectar (PM-88, SW v7.58)
- **A sincronização ao conectar (PM-80) leva a foto ao lado do post**, como a fofoca ao vivo (PM-87). Antes, quem recebia um post com foto por ela via o marcador "Mídia P2P". O blob sai do que está em memória ou, depois de recarregar, da mídia guardada no registro (`_media`); quem recebe só aceita o blob cujo conteúdo bate com `mediaHash`.
- **Teto de bytes:** até 128 KiB por foto e 2 MiB de fotos por conexão, gastos nos posts mais novos. Passou do teto, o post vai sem a foto (como antes). Aparelhos já sincronizados continuam trocando só o inventário.
- **Peso do precache:** pago com a remoção de código que nada chamava (`fetchIdentityLinkOnChain` e suas 2 consultas em `graphql.js`, `isInlineComposerActive`, `stripSignatureFields`, `buildSandboxedFrameSrc`, `JANONES_DEFAULT_TAGS`); saldo de +120 bytes, dentro do teto.

### Correção: foto enviada ao vivo chega a quem recebe (PM-87, SW v7.57)
- **Post com foto volta a bater com a assinatura:** o composer assinava o post com a imagem e mandava ao vivo a versão sem ela (`image: null` + `mediaRef`); quem recebia descartava. Agora a imagem sai **antes** da assinatura: o post assinado leva `mediaRef` e `mediaHash`, e a imagem fica no aparelho em `_media`, fora da forma assinada.
- **A imagem viaja ao lado do post:** a mensagem `GOSSIP` leva o blob junto (`blob`). Quem recebe só guarda, mostra e repassa o blob cujo conteúdo bate com `mediaHash`; sem blob, usa o que já tem guardado. `mediaHash` fica no primeiro nível porque a assinatura ainda não cobre chaves aninhadas (PM-85): trocar `mediaRef.hash` no caminho não troca a imagem.
- **Ainda sem imagem:** a sincronização ao conectar (PM-80) manda o post sem o blob; quem recebe por ela vê o marcador "Mídia P2P" até a imagem chegar pela memória central ou ao vivo. Resolvido no PM-88.
- **Peso do precache:** pago com a remoção de código que nada chamava (`readComposerImageFromFile` e `measureDataUrlImage` em `composer-media.js`; `formatGatewayHealthPill` e `exportGatewayDiagnostic` em `gateway-telemetry.js`); o precache ficou 370 bytes menor.

### Correção: memória central confere o que recebe (PM-86, SW v7.56)
- **O que volta da memória central passa pelas regras da malha** (`central-memory-hydrate.js`). Antes, posts e remoções do servidor eram gravados sem conferir nada; quem controlasse o servidor punha post em nome de outra pessoa, edição de comunidade, vínculo ou arquivamento falsos. Agora entra só o que tem assinatura válida de quem diz ser o autor e cujo autor não está bloqueado. Edição de comunidade segue a regra do PM-09. Post existente só é trocado pelo mesmo autor, e remoção só vale se for do autor do post.
- **Mídia fora da assinatura:** a imagem, o vídeo ou o áudio de um `mediaRef` que chega com o post fica no registro, fora da forma assinada (`_media`). Antes, era colada no post, que deixava de bater com a assinatura ao ser repassado. Blob cujo conteúdo não bate com o hash é descartado.
- **Peso do precache:** o módulo novo foi pago com a remoção de duas funções que nada chamava (`buildUfDemoListings` e `myInviteToken`) e com o corte de `attachMedia`, que ficou sem uso.
- **Defeito novo registrado (PM-87):** o post com foto publicado pelo app é assinado com a imagem e enviado ao vivo sem ela (`detachMedia` troca `image` por `mediaRef`), então quem recebe ao vivo descarta. A sincronização ao conectar e a memória central levam a forma assinada, com a imagem.

### Revisão de 10/11 (SW v7.55)
- **Aviso de privacidade corrigido:** o cartão do convite e a documentação diziam que o vínculo (PM-82) e o arquivamento por denúncia (PM-69) circulam "só na malha". Na verdade, todo item gravado no aparelho também vai à **memória central** (servidor de steward), embora nunca ao Arweave. O texto agora diz isso.
- **Defeitos registrados, ainda abertos:** memória central sem conferência de assinatura (PM-86), campos aninhados fora da assinatura (PM-85) e eco de cartão de perfil (PM-84). Estão no ROADMAP e no [modelo de ameaças](./docs/THREAT-MODEL.md) (T16–T19).

### Vínculo assinado (PM-82, SW v7.54)
- **Convite que vira vínculo:** o seu link "Convide amigos" (e o QR do seu perfil) leva um token. Quem abre vê "Fulano te convidou" e aceita. O app de quem convidou confirma sozinho ao receber o aceite, e o vínculo passa a ter a assinatura das duas pessoas. Para uma conta nova, quem convidou vira **padrinho**; é a base do moderador natural (PM-83, [spec](./docs/specs/moderador-natural-v0.md)).
- Cada convite aceita até 10 pessoas em 30 dias; depois, o link troca sozinho. O vínculo circula entre os aparelhos e pela memória central (servidor de steward), não vai ao Arweave, e o aceite avisa isso antes do botão.
- **Precache mais enxuto:** o `favicon.png` de 64 px saiu do que o app guarda no aparelho (a página só usa os de 16 e 32 px).

### Canal: comunidade em que só a moderação publica (PM-81, SW v7.53)
- **Mural de avisos sem objeto novo:** dono ou moderação transforma a comunidade em **canal** com um botão na página dela. A partir daí, só a moderação publica posts e todo mundo continua comentando. "Abrir para todos publicarem" desfaz.
- **A regra vale em cada aparelho:** post de quem não modera some da lista e o link direto mostra "Publicação fora do canal". O autor e a moderação ainda veem o post, com o selo "📣 Fora do canal". Quem não modera recebe um aviso ao tentar publicar, e o botão "Novo post" some. Não há exceção para posts antigos, porque a data é escrita por quem publica; voltar a "aberta" mostra tudo de novo ([spec](./docs/specs/canal-comunidade-v0.md)).
- **Logo mais leve:** a marca do topo (exibida em 28 px) era um PNG de 256 px; agora tem 128 px, 17 KB a menos no precache.

### Correção: post guardado volta a bater com a assinatura (SW v7.51)
- **Sincronização entre aparelhos destravada:** ao gravar um post, o app misturava cerca de 35 campos padrão no registro. O post guardado deixava de bater com a assinatura e quem recebia descartava. Na prática, só o que circulava ao vivo chegava a outro aparelho; o que vinha da sincronização ao conectar (PM-80), do envio completo e da memória central era jogado fora. O defeito existia desde o primeiro commit P2P.
- Agora o aparelho guarda o post exatamente como foi assinado, e os padrões só entram na hora de mostrar. Posts gravados antes da correção são recuperados no melhor esforço. Remoções guardam todos os campos assinados.

### Sincronização por inventário ao conectar (PM-80, SW v7.48)
- **Menos dados a cada conexão:** em vez de mandar às cegas até 128 posts, 64 remoções e 256 cartões de perfil, cada aparelho manda primeiro um inventário curto (hash do id e versão) e só pede o que falta. Com dois aparelhos já sincronizados, cai de ≈ 157 KB para ≈ 7 KB por sentido, o que poupa o teto de 5 MB do 4G. Aparelho com versão antiga do app recebe o envio completo depois de 8 s.
- A sincronização saiu do `peers.js` para `peer-sync.js` ([spec](./docs/specs/sync-inventario-v0.md)); é ali que a mochila de DMs (PM-79) vai entrar.
- **Ícone mais leve:** o `icon.svg` embutia a mesma imagem duas vezes (`href` e `xlink:href`); ficou só a primeira, 18 KB a menos no que o app guarda no aparelho. O teto de peso do precache desceu junto.

### Caixa de saída das DMs (PM-78, SW v7.47)
- **Mensagem que não saiu não se perde mais:** sem conexão direta e sem relay, a DM (e a denúncia do PM-69) fica na caixa de saída do aparelho. Com o Vox aberto, o app tenta de novo sozinho: a cada 20 s, ao voltar a internet e ao abrir, e no relay com espera crescente (1 a 30 min). Antes, nada reenviava, embora o aviso dissesse que a mensagem seria entregue.
- **No fio:** "⏳ Aguardando" enquanto espera; depois de 7 dias, ou se a caixa encher (100 mensagens ou 2 MB), "⚠ Não entregue". O aviso e a tela da denúncia dizem que o reenvio só acontece com o app aberto.
- **Spec da mochila de DMs** ([mochila-dm-v0.md](./docs/specs/mochila-dm-v0.md)): o próximo passo (PM-79) é outros aparelhos conectados levarem envelopes cegos até quem não estava online.

### Uma denúncia arquiva até a revisão (PM-69, SW v7.46)
- **Denúncia chega à moderação sozinha:** ao denunciar um post de comunidade, o app manda à moderação, por mensagem cifrada, a denúncia **assinada pela conta** de quem denunciou (a identidade não vai para a malha). Se não der para entregar, o app diz isso e oferece mandar pela conversa.
- **O aparelho de quem modera arquiva para todos** ao receber, se quem denunciou é membro, tem menos de 3 denúncias pendentes e não teve as 3 últimas rejeitadas, e se o post não é de alguém da moderação. Senão, a denúncia fica para decisão manual, com o motivo. O arquivamento circula pela malha e pela memória central (servidor de steward); não vai ao Arweave.
- **Autor e moderação veem "⏳ Em revisão"** com o prazo de 48 h; os outros não veem o post, e o link direto mostra "Publicação arquivada". Quem modera decide no tópico: **Volta para todos** ou **Mantém arquivado**.

### Mídia v2 retrô e medição (PM-70, sem mudança no app)
- **Carrossel na spec:** até 4 fotos, 4 áudios (4 min, cada um com imagem opcional) ou 4 clipes de vídeo (40 s), do mesmo tipo, com playback sem emenda (PM-77).
- **Spec revista para estética retrô** ([mídia v2](./docs/specs/midia-v2.md)): imagem AVIF **q70 em 960×540/540×960**, áudio **Opus 32 kbps**, vídeo **até 480p a 24 fps** (H.264 Q28), sempre em pedaços de até 99.999 bytes.
- Bancada `tools/media-bench/` (só desenvolvimento) e [medição no desktop](./docs/research/medicao-midia-v2-pm70-2026-11.md) com 29 imagens e 2 vídeos reais: AVIF 540p q70 coube em todas sem degrau (mediana de 43 KiB) e teve qualidade maior que o WebP 0,78 em todas; vídeo 480p de 10 s entre 0,5 e 1,0 MiB; Opus 32 kbps = 237 KiB/min. Achados para o PM-71: codificador AVIF de 3,4 MB, CSP com `'wasm-unsafe-eval'` e `wasm-feature-detect` quebrado no Chrome 152. `@jsquash/avif` 2.1.1 entra só como dependência de desenvolvimento.

### Piloto G1: decisões e primeiras peças (SW v7.45)
- **Piloto só 18+ (PM-67, [ADR-020](./docs/adr/020-postura-de-operacao-do-piloto-g1.md)):** o pacto de entrada tem a caixa "tenho 18 anos ou mais"; sem ela, os botões ficam desativados. A confirmação é autodeclarada e fica só no aparelho. Quem aceitou o pacto antes vê o pacto uma vez mais.
- **"Algo errado aqui?" (PM-68):** link no rodapé de todas as telas para apontar, sobre o app, "não funcionou", "não entendi" ou "não faz o que diz". Guarda só o nome da tela, o tipo, a versão e uma nota opcional, no aparelho; "Compartilhar apontamentos" manda o resumo para o grupo do piloto.
- **Escrever exige o pacto completo:** curtir, responder, postar e votar ficam bloqueados até concluir o pacto com a confirmação de 18+ (as guardas do "ler antes de entrar" passam a valer desde a abertura do app); o próprio fluxo de entrada e o apontamento não são bloqueados.
- **"Apagar conta local"** também apaga o pacto, a confirmação de 18+ e os apontamentos guardados.
- **Compartilhar** (tópico, comunidade, convite, oferta e apontamentos) passa por um helper só (`shareOrCopy` em `share.js`).
- **Rodapé visível no celular:** a barra de abas fixa cobria o rodapé inteiro (inclusive "Teste aberto"); agora ele tem espaço embaixo.
- **Decisões registradas:** [ADR-019](./docs/adr/019-esquecer-por-padrao-e-memoria-civica.md) (esquecer por padrão; memória cívica por regra, moderador ou votação), [ADR-020](./docs/adr/020-postura-de-operacao-do-piloto-g1.md) (mantenedor como operador, voluntários só em baixo risco, 18+, uma denúncia arquiva), [mídia v2](./docs/specs/midia-v2.md), [replicação por grau](./docs/specs/replicacao-por-grau-v0.md) e [três trabalhos voluntários](./docs/product/voluntariado-tres-trabalhos.md). Itens PM-67…PM-76 no ROADMAP.

### Segurança e financiamento (SW v7.43)
- **PM-11 `arweave` vendorizado:** a biblioteca deixa de vir do `esm.sh` em tempo de execução. O bundle autocontido 1.15.7 (o mesmo arquivo, com o mesmo sha384 já anotado no inventário) fica em `client/vendor/` e é carregado por `client/js/arweave-lib.js`, usado por `upload.js` e `wallet.js`. `https://esm.sh` saiu do `script-src` da CSP; `tests/arweave-vendor.test.js` confere o hash, que o bundle não importa nada de fora e que ele assina e verifica uma transação sem rede. Fecha o LAN-20.
- **PM-42 rascunho da proposta ao NLnet Restack** (prazo 03/01/2027): proposta de financiamento, mantida fora do repositório, com os riscos que decidem a proposta (dimensão europeia eliminatória, política de IA generativa), checklist de submissão, respostas em inglês dentro dos limites do formulário e orçamento por marcos.

### Qualidade (Perfil Canônico v3.2)
- **`max-params` zerado e promovido a erro:** as 17 funções com mais de 5 parâmetros passaram a receber um objeto de opções com nomes (`f({ a, b })`), sem mudar comportamento; o 5º parâmetro de `renderProfile` (`_dmPubStr`) não era usado e saiu das 17 chamadas. **PM-62 completo:** `.nvmrc` (22), `engines.node >=22` e `.python-version` (3.12).
- **Limites que quebram o CI:** no `client/`, função com mais de 30 linhas, aninhamento > 4, complexidade > 15, `==` e variável sem uso são erro de ESLint (antes, só aviso e passo com `continue-on-error`). No Python, Ruff `F` (pyflakes) e `C901` (complexidade > 15) em `relay/`, `scripts/` e `packaging/`, com versão fixa (0.17.4); antes o ruff era opcional.
- **Dívida medida e informada:** 18 funções JS com mais de 5 parâmetros, 27 arquivos com mais de 350 linhas, 25 testes com mais de 45 linhas (`npm run lint:all`), 7 funções Python com mais de 30 comandos. `docs/HARDENING.md` mostra, regra a regra, o que bloqueia de fato, a dívida e o alvo; complexidade cognitiva e CBO/LCOM aparecem como **não medidos**.
- **Bug achado pelo pyflakes:** `save_vault()` da memória central chamava `_atomic_write`, que não existe; salvar cofre no relay estourava `NameError`. Corrigido, com teste que falha no código antigo. O `ruff --fix` também apagava o import que verifica o WebKit no cliente Linux; restaurado com `noqa`.
- **Evidência e auditoria:** [docs/process/qualidade-e-evidencia.md](./docs/process/qualidade-e-evidencia.md) (PASS / FAIL / NOT RUN / BLOCKED, falso verde, determinismo, papéis sem modelo fixo), auditor só-leitura em `.agents/agents/vox-auditor.md`, template de PR com tabela de evidência, `CLAUDE.md` e `npm run validate`.

### Distribuição (PR #33)
- **PM-45 binários pelo CI:** `Vox.exe`, `VoxPopuli.exe`, `vox.apk` e `vox-populi.apk` saem do workflow `release-binarios.yml` (runner do GitHub, a cada tag `v*`), com `SHA256SUMS` e atestação de origem (`gh attestation verify <arquivo> --repo yurikayel/vox`). A página de download e o README apontam para `releases/latest/download/…`, e os binários saíram do git (eram compilados numa máquina pessoal). PR que mexe em `android/` ou `packaging/` compila os quatro para provar que o build funciona. `android/build.ps1` aceita `VOX_JAVA_HOME` e `ANDROID_HOME`.

### Planejamento (09/11, tarde)
- [Backlog de próximas melhorias](./docs/brainstorms/brainstorm-backlog-proximas-melhorias-2026-11.md) §4: adendo com PM-47…PM-64. As 7 recomendações da pesquisa de ancoragem e churn viram itens; achados novos: `ar-io.dev` não indexa o Vox mas está no catálogo de gateways, e links diretos abrem atrás do portão de boas-vindas.

### Comunidades (SW v7.40, PR #32)
- **PM-09 foto e título só do dono:** um `community_update` só vale quando quem assina é o dono da comunidade ou um moderador listado, e só muda foto, título, descrição e categoria. Antes, qualquer chave trocava a foto e o título de qualquer comunidade, e o update inteiro (com `id` e `author`) era espalhado sobre o registro. O gossip não grava nem repassa update de quem não pode. Corrigidos junto: a atualização **mais antiga** vencia (a lista vem do mais novo para o mais velho), e um segundo post `community` com o mesmo `communityId` e `ts` antigo tomava a comunidade. Agora só o post `c_<communityId>` define o dono (`community-updates.js`).
- O botão "Alterar foto" segue a mesma regra, com a chave local (`vx_…`) que assina o update. Em comunidade publicada só no Arweave, cujo dono é um endereço de carteira, o botão some: não há como provar que a chave local é dessa carteira.

### Rede, peso e operação (SW v7.42)
- **PM-54 ler antes de entrar:** link direto para post, comunidade, perfil, tag ou proposta abre o conteúdo na hora, com uma faixa "Entrar no Vox". O portão de boas-vindas e o pacto só aparecem na primeira ação que escreve (curtir, responder, votar, entrar na comunidade). Antes, quem recebia um link no WhatsApp via o portão em tela cheia antes do conteúdo.
- **PM-52 4G só por opção:** no 4G, o aparelho só repassa dados se a pessoa desligar "apenas no Wi-Fi", e até um teto próprio (padrão 5 MB/dia, 1–50). O Wi-Fi continua com 50 MB/dia. O painel mostra quanto foi no 4G.
- **PM-04 órfãos fora do cache:** os 22 módulos que nenhuma tela carrega saíram do precache (~116 KB a menos na instalação) e ficam listados em `UNPLUGGED_MODULES`. Um teste segue os imports a partir dos pontos de entrada e quebra se um módulo morto voltar ao precache.
- **PM-02 orçamento de peso:** teste que soma o precache (2.038.578 bytes em 182 arquivos) com teto de 2.080.000 bytes.
- **PM-61 alerta vira issue:** falha do keepalive do Render, do teste de fumaça Nostr, da rotina mensal de dependências ou do deploy do shell B abre uma issue `alerta-automatico` (uma por tipo enquanto estiver aberta). O keepalive passou a contar falhas: antes terminava verde mesmo com o Render fora.

### Rede (SW v7.41)
- **PM-50 gateways:** o `ar-io.dev` saiu das testemunhas GraphQL (devolve 0 itens `vox-brasil`, medido em 08 e 09/11) e ficou só para leitura `raw`. `graphqlGateways()` filtra o catálogo, então um gateway que não indexa o Vox não conta mais como "omissão" na corroboração. Testemunhas GraphQL: turbo-gateway, arweave.net e ardrive.net.
- **Testes de binário olham só o que o git rastreia:** o LAN-20 e o PM-45 varriam o disco e falhavam em qualquer máquina com build local ignorado (ex.: APK em `android/build/`); agora usam `git ls-files`, com varredura do disco só sem git.
- **PM-17 reconexão Nostr:** relay que cai volta sozinho com espera crescente (1 s, 2 s, 4 s… até 60 s); depois de 3 tentativas sem abrir, a vaga troca para outro relay do pool. Antes, cada relay abria uma vez e, se caísse, o caminho paralelo morria em silêncio. Sockets fechados saem da lista.

### Documentação (PR #31)
- **Revisão de estado de 09/11 e backlog de próximas melhorias:** [brainstorm PM-01…PM-46](./docs/brainstorms/brainstorm-backlog-proximas-melhorias-2026-11.md) com o estado medido (peso da instalação, módulos órfãos, telas sem teste, chave em `localStorage`, `community_update` sem conferência de autor) e a ordem sugerida das próximas 10.
- **LAN-20, binários:** [DEPENDENCIAS.md §6](./docs/DEPENDENCIAS.md#6-binários-no-repositório) lista os `.exe`, `.apk` e DLLs do repositório com SHA-256, e o teste de inventário quebra se um binário mudar sem atualizar a tabela. O `android/README.md` publicava um hash e um tamanho de outro build (corrigidos).
- **NET-01 fechado com evidência:** o shell B (`vox-9df.pages.dev`) serve a v7.39, igual ao A; a tabela de espelhos estava em v7.16 e o runbook dizia que push não aciona o B (aciona).

### Rede e anti-spam (SW v7.39, PR #30)
- **LAN-21 sinalização caída:** quando o servidor WebSocket desistiu de todos os nós e nenhum relay Nostr está aberto por mais de 5 s, o app avisa que a troca com outros aparelhos parou e que ler e escrever continuam; avisa também quando volta. Em `#/settings/network`, "Conectando a aparelhos próximos…" deixa de aparecer para sempre (`honest-errors.js` → `createSignalingHealth`, `nostr-transport.js` conta relays abertos).
- **LAN-14 quarentena de chave nova e PoW leve:** ao criar uma comunidade, dá para pedir quarentena; posts de chave vista há menos de 24 h ficam recolhidos ("Ver mesmo assim"), a menos que tragam prova de trabalho de 14 bits, que o app calcula sozinho ao publicar (~1 s). Moderação vê tudo, com selo "Chave nova" (`new-key-guard.js`).

### Segurança
- **LAN-20 inventário de dependências:** [docs/DEPENDENCIAS.md](./docs/DEPENDENCIAS.md) lista o código de terceiros (CDN, SDKs, npm, contêineres, Actions); `tests/dependencias-inventory.test.js` quebra o CI se algo novo entrar sem linha; `deps-mensal.yml` roda `npm audit` e confere o hash do bundle do `arweave` todo mês. Achado: a entrada `esm.sh/arweave@1.15.7` puxa dependências com `^` e varia por User-Agent; vendorizar o bundle fica pendente.

### Documentação
- Revisão de estado de 08/11/2026: README, ROADMAP, FEATURES, INFRA-CUSTOS, THREAT-MODEL, TESTES, índice de `docs/` e DEV §27 alinhados ao `main` depois dos PRs #17–#28. ROADMAP com linhas de tabela consertadas, itens fechados movidos para *Concluído* e parciais marcados com 🚧. README sem a afirmação "PWA < 50 KB" (o `client/js` tem ~1,9 MB). Release line regenerada.

### Qualidade
- `npm test` travava localmente: o teste "dois pares" do `nostr-transport` esperava tempos fixos, falhava com a suíte inteira no mesmo processo e deixava o `setInterval` do hello vivo. Agora espera a condição e para os transportes no `finally`; a suíte roda em segundos.
### Correção: limpeza periódica de expirados e teto padrão em `/tx` (lacunas 5 e 7)
- `relay/purge_schedule.py`: thread daemon varre inbox (72 h) e canal cego (7 d) a cada `VOX_RELAY_PURGE_INTERVAL_SECONDS` (900; `0` desliga), pasta a pasta, parando no desligamento. `VOX_RELAY_MAX_CACHE_MB` passa a ter padrão 512 (`0` = sem teto) e `/tx` recusa com `413` resposta acima de `VOX_RELAY_MAX_TX_MB` (32) sem lê-la inteira. Testes: `relay/test_purge_schedule.py` (6). Sem bump de SW.

## SW v7.33 → v7.38 — 2026-11-08 (PRs #13–#28)

### Rede, privacidade e resiliência
- **Nó leve por padrão, modo Apoiador por opção** (PR #21): todo aparelho ajuda a malha com 50 MB/dia e 25 MB em disco; o botão "Seja um apoiador da rede" sobe para 500 MB/dia e 250 MB, só no Wi-Fi (`supporter-mode.js`).
- **REV-24 modo eleitoral** (PR #24): de 16/08 a 31/10 de ano par, ou com `electoralMode` em `flags.json`, some a linha "Sugestões cívicas" (`electoral-period.js`).
- **LAN-19 privacidade de IP** (PR #25): aviso de que outros aparelhos veem o IP e opção "Esconder meu IP" (`iceTransportPolicy: relay`). Só funciona quando houver TURN (REV-10).
- **LAN-27 leitura resiliente e LAN-21 erros honestos** (PR #26): 4 gateways com tempo limite de 8 s; `honest-errors.js` explica cota, 402, 429, offline, timeout, gateways fora e DM sem relay.
- **LAN-14 limite de taxa** (PR #27): 20 posts por chave a cada 10 min no gossip; o excesso é descartado e não é repassado (`rate-limit.js`).

### Marca e diretório
- **Logo do megafone** como marca do topo, favicon, ícones do app e avatar oficial (PR #20); avatares em squircle sem contorno.
- Diretório: pares só com a chave `vx_…` (sem nome escolhido) saem da lista; a busca pela chave ainda os acha (PR #20).

### Qualidade
- **REV-03** `tests/release-metadata-drift.test.js`; **REV-06** os 35 hotlinks do Unsplash viraram imagens locais; **LAN-20 (parcial)** `npm audit --audit-level=high` no CI (PR #22).
- Teste T11 do `gossip-retract` sem corrida de milissegundo no `editedAt` (PR #28).

### Operação
- [Runbook de incidentes](./docs/operations/runbook-incidentes.md) (LAN-24) e [plano de lançamento em ondas](./docs/strategy/plano-lancamento-ondas.md) (LAN-34), ambos rascunho (PR #28).
- ROADMAP: itens já entregues no PR #17 marcados como feitos (PR #23).

### Organização do repositório
- Pacote de mockups `stitch_vox_civic_network_interface/` removido (já aplicado; ADR-016). A especificação foi para [docs/design/sovereign-agora.md](./docs/design/sovereign-agora.md).
- Raiz enxuta: `COMPLIANCE-BR.md` → `docs/legal/`, `IDENTITY.md` → `docs/`, `POSITIONING.md` → `docs/product/`, `LESSONS.md` → `docs/process/`; `Dockerfile` duplicado e `glitch.json` removidos; `railway.json`/`zbpack.json` → `relay/deploy/`; `.editorconfig` novo.
- `tools/` dividido: manutenção do repo em `scripts/`, instaladores em `packaging/`, ferramentas de uso em `tools/` (cada pasta com README).
- `docs/` organizado em pastas por tipo (`specs/`, `operations/`, `strategy/`, `pilot/`, `research/`, `brainstorms/`, `audits/`, `product/`, `process/`, `legal/`, `archive/`). Links internos e caminhos em código, testes e workflows reescritos; links do download apontavam para a branch inexistente `develop` e agora vão para `main`.

### Rumo à rede pública — G1 (PR #17)
- **LAN-10 demonstração isolada:** os 27 perfis fictícios (e suas chaves Pix) só aparecem com o modo demonstração ligado, com faixa fixa; o aviso de falha de rede deixou de dizer "conteúdo de exemplo".
- **REV-13 Pix:** quem cadastra a chave é avisado de que o nome civil (DICT) aparece com qualquer chave; quem paga é lembrado de conferir o nome no banco.
- **REV-19 teste de fumaça Nostr:** `scripts/nostr-smoke.mjs` + workflow semanal; `eden.nostr.land` (pago) saiu do pool, `offchain.pub` entrou.
- **REV-09 sinalização por Nostr:** `nostr-transport.js` roda em paralelo ao Render; só um peerId aleatório vai em claro, o resto é cifrado (ECDH secp256k1 + AES-GCM). Assinatura BIP-340 em JS puro (`nostr-event.js`, vetores oficiais nos testes).
- **LAN-08 kill-switch:** `config/flags.json` + `feature-flags.js` (sem cache do SW).
- **LAN-11 aviso de permanência:** antes de gravar no Arweave, a pessoa escolhe "permanente" ou "só na malha".
- **LAN-12 denunciar:** o botão deixou de ser de mentira; motivos, canais oficiais (SaferNet, Disque 100, Ligue 180, 190) e DM cifrada ao moderador.
- **LAN-16 CSP:** meta CSP sem script inline + `client/_headers` (frame-ancestors, nosniff, Referrer/Permissions-Policy); handlers inline viraram delegação (`dom-delegates.js`).
- **Docs:** [THREAT-MODEL.md](./docs/THREAT-MODEL.md) (LAN-15, rascunho) e critério de go do beta no go/no-go (LAN-28).

### Planejamento
- [docs/strategy/backlog-lancamento-publico-2026-11.md](./docs/strategy/backlog-lancamento-publico-2026-11.md): brainstorm + backlog completo até a rede pública (critérios, portões G1 piloto → G2 beta → G3 público, LAN-01 a LAN-36). ROADMAP ganhou a seção "Rumo à rede pública".

### Pesquisa
- [docs/research/pesquisa-complementar-2026-11.md](./docs/research/pesquisa-complementar-2026-11.md): Prompt 4 respondido por busca direta e pelo Gemini (avaliado na §5) + brainstorm B1–B12. Corrige a síntese: a tese do STF trata de marketplaces (item 7), a chave Pix aleatória não esconde o nome do DICT e o IPv6 já passa de 80% nas grandes operadoras móveis. Novos REV-18 a REV-24; REV-12 e REV-13 revistos; REV-17 concluído.
- [docs/research/pesquisa-deep-research-2026-11.md](./docs/research/pesquisa-deep-research-2026-11.md): síntese verificada dos 3 relatórios do Gemini Deep Research. Confirmados: cota do Turbo vitalícia por carteira/sub-rede, Credit Sharing, Durable Objects no Workers Free, TURN da Cloudflare com 1.000 GB grátis, Docker Spaces do HF pagos, Briar em manutenção. Novos itens REV-09 a REV-16 no ROADMAP (F1 vira P0, F6 redesenhada, jurídico pós-STF, aviso nos Pix Zaps, proteção de chave no iOS).

### Decisões
- [ADR-018](./docs/adr/018-selo-govbr-via-parceiro-publico.md) (proposed): o gov.br não será login (credencial de produção exige domínio oficial de governo; o CPF é o `sub`). A proposta é um selo opcional de nível prata/ouro emitido por parceiro público, com pseudônimo HMAC e sem o CPF chegar ao Vox. Rastreado como REV-08 no ROADMAP.

### Documentação
- Revisão de estado de nov/2026: novos [CONTRIBUTING.md](./CONTRIBUTING.md), [docs/FEATURES.md](./docs/FEATURES.md), [docs/INFRA-CUSTOS.md](./docs/INFRA-CUSTOS.md), [docs/specs/relay-api.md](./docs/specs/relay-api.md), [docs/TESTES.md](./docs/TESTES.md), [docs/ROADMAP.md](./docs/ROADMAP.md), [índice de ADRs](./docs/adr/README.md) e [ADR-017](./docs/adr/017-consolidacao-roadmap-unico.md) (ROADMAP único substitui o dossiê N=25 como checklist vivo).
- Números de testes e `CACHE_NAME` passam a viver só no README e no `release-metadata.json`.
- Corrigida a premissa de "upload grátis para sempre": o Turbo expõe uma cota grátis (~10 MiB por carteira/IP) em `upload.ardrive.io/info`. INFRA-CUSTOS, FEATURES, ROADMAP (REV-07) e a feature F5 foram revisados.
- Brainstorm de 10 features de autossustento a custo ~zero + 3 prompts de pesquisa: [docs/brainstorms/brainstorm-autossustento-10-features-2026-11.md](./docs/brainstorms/brainstorm-autossustento-10-features-2026-11.md).

## SW v7.32 — 2026-11-07

### Marca
- Favicon e avatar oficial com o logo **VOX tricolor**; avatares em squircle em toda a UI.

## SW v7.24 → v7.31 — 2026-11-07 (PRs #1–#11)

### Adicionado
- **Design system Sovereign Agora** (PR #1, [ADR-016](./docs/adr/016-design-system-sovereign-agora-e-democracia-direta.md)): paleta `--sa-*`, Domine + Work Sans, variante clara, wordmark "VOX · Ágora Soberana", círculos territoriais sem contagem fictícia.
- **Feed Social e Cívico** (PR #2): `#/` e `#/?feed=civic`; classificador `civic-post.js`; posicionamento/enquete com voto assinado `civic-vote` (1 por pessoa).
- **Mensagens:** contador de não lidas no menu e no topo (PR #3).
- **Compositor em 5 etapas** (PR #6) e **onboarding em etapas** com pacto como etapa final (PR #7).
- **Proposta, comunidade e oferta da Feira em etapas**; **enquete** com construtor de 2–6 opções; **voto com confirmação**; assistentes de **rede**, **Senha Soberana** e **carteira** (PR #8).
- **Contas vinculadas por login** (PRs #9, #10): Bluesky OAuth no navegador, Facebook (identidade), X/Threads/GitHub/TikTok/Instagram via `/oauth/exchange`; tela simplificada com uma linha por rede; importar nome e foto no onboarding.
- **Postar estilo Instagram** (PR #11): escolha Social ou Cívico, mídias completas em Social, painel do anexo organizado.

### Alterado
- Feed sem cartões, sem fundo e sem letterbox; hover só com filete dourado (PR #5).

### Corrigido
- Contas vinculadas: sem handle inventado e sem verificação falsa (PR #9).
- Pattern do slug de comunidade inválido no modo `v` do Chrome.

### Infra
- **Deno Deploy pausado** (organização suspensa): removido de `client/config/signaling.json` e do keepalive; sinalização pública = Render + local (PR #4).

## SW v7.16 → v7.20 — 2026-11-05/06

### Adicionado
- **Cofre zero-knowledge** e recuperação cross-device via Google `sub`, Meta e Senha Soberana; sync por QR `#/sync` ([ADR-014](./docs/adr/014-zero-knowledge-vault-recuperacao-soberana.md)).
- **Memória central Modo 3** (`central_memory.py`, `VoxPopuli-ZeroMemory.exe`) com túnel Cloudflare e beacon de descoberta.
- Diretório unificado de pessoas (`#/people`) e entrada direta de nome no onboarding.
- Moderação de fórum: fixar, trancar, busca e ordenação de tópicos.
- **AGPL-3.0-or-later** ([ADR-015](./docs/adr/015-licenciamento-agplv3-e-governanca-de-bem-comum.md)); seeder P2P e descoberta `VOX-PEER-v1`.
- Cockpit POSSE ("Postar e Ecoar"), canal `#/revolucao`, Voxels no perfil ([ADR-013](./docs/adr/013-sistema-voxels-e-conquistas-civicas.md)).
- Runtime Webxdc em sandbox, relay cego e cintura fina `vox-identity` ([ADR-012](./docs/adr/012-soberania-digital-cintura-fina-cartuchos-webxdc.md)).
- Página de downloads e executáveis nativos (Windows 967 KiB, Android micro-APK, Linux, macOS).

## Out/2026 — fundação (SW v5.x → v7.15)

- Fases 1–5: leitura GraphQL multi-gateway, autoria ANS-104 via Turbo, malha WebRTC com gossip, DMs E2E com inbox TTL, handles `@`.
- Comunidades estilo Orkut, governança com diff e voto assinado, Feira, Pix Zaps (BR Code offline), Open Frames, POSSE.
- Hardening: zero violações de complexidade ([ADR-007](./docs/adr/007-zero-complexity-monolith-decomposition.md)), paridade de precache do SW.
- Vox Populi (nó dedicado: Linux/Pi, Android, Windows) — [ADR-008](./docs/adr/008-vox-populi-community-node-architecture.md), [ADR-011](./docs/adr/011-taxonomia-tripartite-produtos-vox.md).

Histórico detalhado sprint a sprint: [client/DEV.md](./client/DEV.md).
