#!/usr/bin/env node
/**
 * @file Gate de orçamento do boot crítico em Slow 3G e integridade do shell PWA (LAN-23 + PM-02).
 *
 * Analisa `SHELL_ASSETS` em `client/sw.js` e os recursos críticos referenciados em
 * `client/index.html` sem usar `eval`, medindo bytes brutos e comprimidos via `zlib.gzipSync`.
 * O precache não tem teto de bytes por padrão (`docs/HARDENING.md`, PM-02): só assets faltantes,
 * o tempo de boot crítico em Slow 3G e o número de módulos do grafo estático de `js/app.js` (PM-01,
 * catraca "não piora": o medido tem de ser menor ou igual ao teto), a profundidade da cascata de `import` e o boot a frio estimado
 * (boot crítico + grafo) reprovam o gate; os bytes do grafo só entram no boot a frio, sem teto próprio.
 *
 * Modelo Slow 3G (`750 kbps` downlink, `400 ms` RTT):
 * - Boot crítico: `2` RTTs (`1` RTT HTML + `1` RTT paralelo de CSS/JS = `800 ms`) + `(gzipBytes * 8 / 750_000) * 1000` ms.
 * - Precache completo: `1` RTT de lote (`400 ms`) + `(gzipBytes * 8 / 750_000) * 1000` ms (informativo).
 *
 * Uso:
 *   node scripts/shell-budget-check.mjs
 *   node scripts/shell-budget-check.mjs --json
 *   node scripts/shell-budget-check.mjs --max-boot-ms 3000
 *   node scripts/shell-budget-check.mjs --max-graph-modules 368
 *   node scripts/shell-budget-check.mjs --max-graph-depth 6 --max-cold-boot-ms 13830
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";
import { evaluateGraphBudgets, measureStaticGraph } from "./shell-graph.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

/** Orçamento padrão: só o boot crítico Slow 3G bloqueia; o precache não tem teto de bytes (PM-02). */
export const DEFAULT_BUDGETS = Object.freeze({
  maxRawBytes: null,
  maxGzipBytes: null,
  maxBootMs: 3_000,
  // Grafo estático de `js/app.js` (PM-01): catraca "não piora" (o medido tem de ser <= o teto, não igual). Um PR que tira módulos
  // do boot passa sem mexer no teto; apertá-lo para o número medido é um passo periódico. Passar do teto é o sinal de que um
  // módulo novo entrou no boot: o normal é carregá-lo por `import()`; se ele precisa estar no boot, suba o teto no mesmo PR,
  // com o motivo. Os bytes do grafo são informativos (relatório, sem teto).
  // 366 → 368: a DM v2 assinada traz `dm-envelope-v2.js` (importado por `crypto-dm.js`, que o boot já alcança) e `identity/dm-signer.js`
  // (reexportado pela porta `identity/index.js`, que o boot importa por inteiro); os dois são pequenos e sem alternativa por `import()`.
  // 368 → 370: a Frase do dia da Praça (`render/frase-do-dia.js`, importado por `render/feed-chrome.js`, e o acervo `data/frases-dominio-publico.js`)
  // precisa estar no primeiro desenho do feed e funcionar offline; por `import()` o cartão piscaria depois do feed e o acervo igual entraria no precache.
  // 370 → 371: `deliberation-tally.js`, o núcleo puro da apuração do voto, é importado por `governance.js` (já no boot); é a regra única da spec
  // de deliberação e não tem alternativa por `import()`: o painel de votação precisa contar já no primeiro desenho.
  // 371 → 369: a convocação da assembleia (`assembly-convocacao.js`) saiu de `assembly-minutes.js`; o painel da aba Governança deixou de
  // puxar `aviso.js` e `aviso/aviso-link.js`, que só o `app/assembly-ui.js` (por `import()`) usa ao publicar.
  // 369 → 366: as telas de compor (`app/screens-compose.js` e o que só ela puxa, 7 módulos) saíram do boot; o medido é 362. Os 4 de folga
  // são o máximo que `tests/explode-sob-demanda.test.js` aceita e ficam para as peças da interface nova.
  // 366 → 356: a tela de Perfil (`app/screens-profile.js` e o que só ela puxa, 10 módulos) saiu do boot; o medido é 353, já com `shared/mesa-tab-lock.js` (v7.180).
  // 356 → 351: a votação (`app/screens-vote.js`, `render/proposal.js` e o que só elas puxam, 5 módulos) saiu do boot; o medido é 348. O teto já conta com a
  // saída de `render/ig-toolbar.js` no próximo corte (347), quando a folga chega aos 4 que `tests/explode-sob-demanda.test.js` aceita.
  // 351 → 340: o desenho do Perfil, da carteira e das telas de compor (`render/profile*.js`, 10 módulos) e a tela de responder
  // (`app/compose-reply.js`) saíram do boot; o medido é 337, e 336 depois do corte.
  // 340 → 336: o desenho da tela Rede (`render/network*.js`, 5 módulos) saiu do boot; o medido é 332.
  // 336 → 332: o painel da assembleia (`render/assembly-panel.js`, `assembly-minutes.js`, `assembly-presence.js`) saiu do boot, e
  // `render/ig-toolbar.js` deixou de existir (v7.181); o medido é 328.
  // 332 → 322: o desenho das Redes Vinculadas (`render/linked-accounts-ui.js`) saiu do agregador `render.js`, levando
  // `linked-accounts*.js` e `bsky-oauth.js` (10 módulos) para fora do boot; o medido é 318 (4 de folga, o máximo de `explode-sob-demanda.test.js`).
  // 322 → 320: a Frase do dia da Praça (`render/frase-do-dia.js` e `data/frases-dominio-publico.js`, 2 módulos) saiu de `render/feed-chrome.js`
  // e passou a carregar sob demanda em `app/screens-home.js`; o medido é 316 (4 de folga, o máximo de `explode-sob-demanda.test.js`).
  // 320 → 317: `render/dm.js` saiu do agregador `render.js` (carregado sob demanda em `app/screens-dm-list.js` e `app/screens-dm-thread.js`)
  // e `render/status.js` saiu de `render.js` levando `shared/table-scroll.js` (3 módulos no total); o medido é 313 (4 de folga).
  // 317 → 313: `qr-url.js` e seus 3 módulos de codificação (`qr-url-codec.js`, `qr-url-gf.js`, `qr-url-layout.js`) saíram do boot
  // (carregados sob demanda via `app/lazy-module.js` em `app.js` e `app/post-more-menu.js`); o medido é 309 (4 de folga).
  // 313 → 310: o fluxo de denúncia e revisão (`app/report-flow.js`, `app/report-dm.js`, `app/report-review-flow.js`) saiu do boot
  // (carregado sob demanda via `app/lazy-module.js` em `app.js`); o medido é 306 (4 de folga).
  // 310 → 307: o fio de conversa de DM (`app/screens-dm-thread.js`, `app/screens-dm-draft.js`, `app/dm-thread-view.js`) saiu do boot
  // (carregado sob demanda via `app/lazy-module.js` em `app/screens-dm.js`); o medido é 303 (4 de folga).
  // 307 → 304: a publicação do compositor inline (`app/inline-composer-publish.js`, `shared/schedule-commit.js`, `topic-permaweb.js`)
  // saiu do boot (carregada sob demanda via `app/lazy-module.js` em `app/inline-composer.js`); o medido é 300 (4 de folga).
  // 304 → 302: o transporte Nostr (`nostr-transport.js`, `nostr-event.js`) saiu do boot (carregado sob demanda via `import()`
  // em `webrtc-signaling-ws.js`); o medido é 298 (4 de folga).
  // 302 → 301: o fluxo de e-mail e cofre da entrada (`app/onboarding-email.js`) saiu do boot (carregado sob demanda via
  // `app/lazy-module.js` em `app/onboarding.js`); o medido é 297 (4 de folga).
  // 301 → 295: a página da comunidade (`app/screens-community.js` e os 5 módulos que só ela puxa) saiu do boot (carregada sob
  // demanda via `app/lazy-module.js` em `app/route.js`, com `app/screens-home.js` importando metadados direto de `app/community-metadata.js`);
  // o medido é 291 (4 de folga).
  // 295 → 291: o compositor inline (`app/inline-composer.js`, `inline-composer-media.js`, `inline-composer-tags.js`,
  // `inline-composer-voice.js`) saiu do boot (carregado sob demanda via `app/lazy-module.js` em `app/screens-home.js`,
  // mantendo `app/inline-composer-state.js` no boot); o medido é 287 (4 de folga).
  // 291 → 281: o agregador `render.js` deixou de reexportar `render/community.js` (`app/screens-home.js` importa
  // `renderHome` direto de `render/community-home.js`, e as telas sob demanda importam `render/community.js` /
  // `render/community-governance.js` direto), tirando 10 módulos do boot; o medido é 277 (4 de folga).
  // 281 → 279: `render/feed-composer.js` deixou de importar `composerPreviewImageAltAttr` de `composer-media.js`
  // (trocado pelo literal `alt=""`), tirando `composer-media.js` e `media-lofi.js` do boot; o medido é 275 (4 de folga).
  // 279 → 278: `render/diff-html.js` deixou de importar `parseUnifiedDiff` de `governance.js` (classifica cada linha
  // localmente), tirando `governance.js` do boot e baixando a profundidade de 6 para 5; o medido é 274 (4 de folga).
  // 278 → 275: `app.js` e `app/onboarding.js` passaram a carregar `app/storage-durability-flow.js` sob demanda via
  // `import()`, tirando também `storage-persistence.js` e `shared/mesa-tab-lock.js` do boot; o medido é 271 (4 de folga).
  // 275 → 272: `app.js`, `app/route.js` e `app/screens-home.js` deixaram de importar `app/post-more-menu.js`
  // estaticamente (carregado sob demanda via `import()` no primeiro clique em `.btn-post-more-menu`), tirando também
  // `app/post-more-actions.js` e `shared/post-speech.js` do boot; o medido é 268 (4 de folga).
  // 272 → 269: `app.js` deixou de importar `app/photo-tag-ui.js` estaticamente (carregado sob demanda via `import()`
  // no primeiro clique em `.btn-photo-tag-vis`/`.btn-photo-tag` ou toque longo em `.post-media-hero`), tirando também
  // `app/photo-tag-persist.js` e `app/photo-tag-picker.js` do boot; o medido é 265 (4 de folga).
  // 269 → 267: `app.js` e `app/screens-people.js` deixaram de importar `app/vox-link-flow.js` estaticamente (carregado
  // sob demanda via `import()`), tirando também `render/vox-link.js` do boot; o medido é 263 (4 de folga).
  // 267 → 263: `app/init.js` deixou de importar `app/dm-badge-live.js` e `app/sidebar-circles-live.js` estaticamente
  // (carregados sob demanda via `import()`), tirando também `shared/persisted-signal.js` e `shared/keyed-list.js` do
  // boot; o medido é 259 (4 de folga).
  // 263 → 259: `app/compose-inline-replies.js` deixou de importar `app/compose-shared.js` estaticamente e
  // `app/init-social-actions.js` deixou de importar `app/repost-ui.js` estaticamente (ambos carregados sob demanda via
  // `import()`), tirando também `app/compose-stepper.js` e `repost.js` do boot; o medido é 255 (4 de folga).
  // 259 → 257: `render.js` deixou de reexportar `render/vote.js` (importado direto em `app/screens-vote.js`) e
  // `app/route.js` passou a carregar `app/community-topic-screen.js` sob demanda via `lazyModule`; o medido é 253 (4 de folga).
  // 257 → 254: `app/init.js` e `app/init-social-actions.js` passaram a carregar `app/init-frame-actions.js`,
  // `app/init-post-mutation.js` e `app/zap-modal.js` sob demanda via `import()`; o medido é 250 (4 de folga).
  // 254 → 252: `app/init-social-actions.js` passou a carregar `app/action-runner.js` sob demanda via `import()` no
  // clique em `.btn-repost`, tirando também `shared/action-runner.js` do boot; o medido é 248 (4 de folga).
  // 252 → 250: `community-updates.js` passou a importar `acceptCommunityAvatarDataUrl` direto de `shared/html.js`,
  // tirando `shared/community-avatar-image.js` e `shared/raster-file-to-jpeg.js` do boot; o medido é 246 (4 de folga).
  // 250 → 248: `app/dm-wire.js` passou a carregar `aviso-roles.js` e `natural-mod.js` sob demanda via `import()` só quando
  // o `kind` da DM v2 corresponde, tirando 2 módulos do boot; o medido é 244 (4 de folga).
  // 248 → 246: `renderZapModal` e `closeZapModal` saíram de `render/oauth-modals.js` (e de `render.js`) para
  // `app/zap-modal.js`, tirando `brcode.js` e `render/modal-host.js` do boot; o medido é 242 (4 de folga).
  // 246 → 242: `render/topic.js` saiu do barril `render.js` (importado direto em `app/community-topic-screen.js`) e
  // passou a carregar sob demanda via `import()` em `app/compose-inline-replies.js`, tirando também `perma-notary.js`,
  // `render/review-banner.js` e `render/channel-bar.js` do boot (`render.js` reexporta `render/feed-*.js` direto para
  // manter a profundidade em 5); o medido é 238 (4 de folga).
  // 242 → 240: `app.js` passou a carregar `app/community-channel-flow.js` sob demanda via `import()` no primeiro clique
  // em `.btn-channel-mode`, tirando também `community-channel.js` do boot; o medido é 236 (4 de folga).
  // 240 → 237: `app/dm-wire.js` passou a carregar `app/guardians-flow.js` e `app/mesh-vault-flow.js` sob demanda via
  // `import()` só quando o `kind` da DM v2 corresponde, e `app.js` passou a carregar `app/mesh-vault-ui.js` via `import()`
  // após `route()`, tirando 3 módulos do boot; o medido é 233 (4 de folga).
  maxGraphModules: 237,
  // Cascata do grafo estático (PM-01): profundidade máxima de `import` a partir de `js/app.js` (a entrada é 0). Cada nível é uma ida e
  // volta a mais em Slow 3G, porque o navegador só descobre o módulo filho depois de baixar e ler o pai. Catraca "não piora", calibrada
  // no valor medido (5, após `governance.js` sair com `render/diff-html.js`; era 6 com `governance.js` e `media-lofi.js`, e era 8 até a convocação da
  // assembleia sair do boot; `nostr-event.js` saiu com `nostr-transport.js`, `data/frases-dominio-publico.js` saiu com `render/frase-do-dia.js`,
  // `bsky-oauth.js`, `linked-accounts-scope.js` e `linked-accounts-secrets.js` saíram com `render/linked-accounts-ui.js`). Para baixar: troque
  // um import estático da ponta por `import()` ou achate a cadeia, rode o gate e aperte o teto para o novo valor medido, no mesmo PR.
  maxGraphDepth: 5,
  // Boot a frio estimado em Slow 3G (PM-01): `coldBoot` = (RTTs do boot crítico + profundidade do grafo) * RTT + transferência gzip do
  // boot crítico somado ao grafo estático. É um modelo (sem DNS, TLS nem CPU). Medido em 14/12/2026: 13.858 ms (eram 14.736 ms antes de a convocação da assembleia sair do boot: 2 níveis de cascata e 7 KiB gzip a menos); catraca "não piora" com folga de cerca de 1,4% (192 ms, ~17 KiB gzip) para a variação do zlib entre versões do Node e o crescimento de um PR de texto ou CSS.
  // 14.175 → 13.830: com o Perfil fora do boot o medido é 13.635 ms (24/12/2026); a folga segue em cerca de 1,4%.
  // 13.830 → 13.570: com o desenho do Perfil também fora, o medido é 13.183 ms. A folga (387 ms) é quase a máxima que o teste aceita (3%),
  // para as frentes já prontas caberem.
  // 13.570 → 13.540: o CSS dos selos saiu com eles do Perfil (medido 13.177 ms); a folga volta a caber nos 3% com margem.
  // 13.540 → 13.560: correções de denúncia/bloqueio levaram o boot a frio + 8 KiB a 13.543 ms (3 ms acima da folga).
  // 13.560 → 13.630: após mesclar #1183 e #1190 em develop, o boot a frio medido é 13.537 ms (+ 8 KiB = 13.625 ms).
  // 13.630 → 13.680: entrada e convite de mesa (#1192) levaram o boot a frio medido a 13.561 ms (+ 8 KiB = 13.649 ms); folga de ~31 ms para variação de zlib.
  // 13.680 → 13.530: sem `render/linked-accounts-ui.js` no agregador `render.js` (−22,5 KiB gzip), o medido é 13.337 ms (+ 8 KiB = 13.424 ms); folga ~1,4%.
  // 13.530 → 13.410: sem `render/frase-do-dia.js` e `data/frases-dominio-publico.js` em `render/feed-chrome.js` (−10,6 KiB gzip), o medido é 13.221 ms (+ 8 KiB = 13.309 ms); folga ~1,4%.
  // 13.410 → 13.290: sem `render/dm.js`, `render/status.js` e `shared/table-scroll.js` no agregador `render.js` (−11,0 KiB gzip), o medido é 13.101 ms (+ 8 KiB = 13.188 ms); folga ~1,4%.
  // 13.290 → 13.180: sem `qr-url.js` e seus 3 módulos de codificação no boot (−9,4 KiB gzip), o medido é 12.998 ms (+ 8 KiB = 13.085 ms); folga ~1,4%.
  // 13.180 → 13.050: sem `app/report-flow.js`, `app/report-dm.js` e `app/report-review-flow.js` no boot (−11,3 KiB gzip), o medido é 12.874 ms (+ 8 KiB = 12.961 ms); folga ~1,4%.
  // 13.050 → 12.960: sem `app/screens-dm-thread.js`, `app/screens-dm-draft.js` e `app/dm-thread-view.js` no boot (−8,6 KiB gzip), o medido é 12.780 ms (+ 8 KiB = 12.868 ms); folga ~1,4%.
  // 12.960 → 12.880: sem `app/inline-composer-publish.js`, `shared/schedule-commit.js` e `topic-permaweb.js` no boot (−7,7 KiB gzip), o medido é 12.697 ms (+ 8 KiB = 12.784 ms); folga ~1,4%.
  // 12.880 → 12.770: sem `nostr-transport.js` e `nostr-event.js` no boot (−9,6 KiB gzip), o medido é 12.592 ms (+ 8 KiB = 12.679 ms); folga ~1,4%.
  // 12.770 → 12.700: sem `app/onboarding-email.js` no boot (−5,9 KiB gzip líquidos), o medido é 12.528 ms (+ 8 KiB = 12.615 ms); folga ~1,4%.
  // 12.700 → 12.440: sem `app/screens-community.js` e os 5 módulos que só ela puxa no boot (−23,5 KiB gzip), o medido é 12.271 ms (+ 8 KiB = 12.358 ms); folga ~1,4%.
  // 12.440 → 12.320: sem `app/inline-composer.js` e os 3 módulos que só ele puxa no boot (−10,5 KiB gzip líquidos), o medido é 12.157 ms (+ 8 KiB = 12.244 ms); folga ~1,3%.
  // 12.320 → 12.040: sem `render/community.js` no agregador `render.js` (10 módulos fora do boot, −25,9 KiB gzip), o medido é 11.874 ms (+ 8 KiB = 11.961 ms); folga ~1,4%.
  // 12.040 → 11.960: sem `composer-media.js` e `media-lofi.js` via `render/feed-composer.js` (−6,9 KiB gzip), o medido é 11.799 ms (+ 8 KiB = 11.886 ms); folga ~1,4%.
  // 11.960 → 11.510: sem `governance.js` via `render/diff-html.js` (−4,4 KiB gzip e −1 nível de cascata: 6 → 5, −400 ms RTT), o medido é 11.350 ms (+ 8 KiB = 11.438 ms); folga ~1,4%.
  // 11.510 → 11.470: sem `app/storage-durability-flow.js`, `storage-persistence.js` e `shared/mesa-tab-lock.js` no boot (−4,3 KiB gzip líquidos), o medido é 11.304 ms (+ 8 KiB = 11.391 ms); folga ~1,5%.
  // 11.470 → 11.350: sem `app/post-more-menu.js`, `app/post-more-actions.js` e `shared/post-speech.js` no boot (−10,6 KiB gzip líquidos), o medido é 11.188 ms (+ 8 KiB = 11.275 ms); folga ~1,4%.
  // 11.350 → 11.300: sem `app/photo-tag-ui.js`, `app/photo-tag-persist.js` e `app/photo-tag-picker.js` no boot (−4,1 KiB gzip líquidos), o medido é 11.143 ms (+ 8 KiB = 11.230 ms); folga ~1,4%.
  // 11.300 → 11.260: sem `app/vox-link-flow.js` e `render/vox-link.js` no boot (−3,5 KiB gzip líquidos), o medido é 11.105 ms (+ 8 KiB = 11.192 ms); folga ~1,4%.
  // 11.260 → 11.200: sem `app/dm-badge-live.js`, `shared/persisted-signal.js`, `app/sidebar-circles-live.js` e `shared/keyed-list.js` no boot (−5,5 KiB gzip líquidos), o medido é 11.045 ms (+ 8 KiB = 11.133 ms); folga ~1,4%.
  // 11.200 → 11.120: sem `app/compose-shared.js`, `app/compose-stepper.js`, `app/repost-ui.js` e `repost.js` no boot (−7,3 KiB gzip líquidos), o medido é 10.965 ms (+ 8 KiB = 11.052 ms); folga ~1,4%.
  // 11.120 → 11.020: sem `render/vote.js` e `app/community-topic-screen.js` no boot (−8,6 KiB gzip líquidos), o medido é 10.871 ms (+ 8 KiB = 10.958 ms); folga ~1,4%.
  // 11.020 → 10.980: sem `app/init-frame-actions.js`, `app/init-post-mutation.js` e `app/zap-modal.js` no boot (−3,7 KiB gzip líquidos), o medido é 10.830 ms (+ 8 KiB = 10.917 ms); folga ~1,4%.
  // 10.980 → 10.950: sem `app/action-runner.js` e `shared/action-runner.js` no boot (−2,4 KiB gzip líquidos), o medido é 10.804 ms (+ 8 KiB = 10.892 ms); folga ~1,4%.
  // 10.950 → 10.930: sem `shared/community-avatar-image.js` e `shared/raster-file-to-jpeg.js` no boot (−2,0 KiB gzip líquidos), o medido é 10.782 ms (+ 8 KiB = 10.869 ms); folga ~1,4%.
  // 10.930 → 10.830: sem `aviso-roles.js` e `natural-mod.js` estáticos em `app/dm-wire.js` (−9,3 KiB gzip líquidos), o medido é 10.681 ms (+ 8 KiB = 10.768 ms); folga ~1,4%.
  // 10.830 → 10.760: sem `brcode.js` e `render/modal-host.js` no boot via `render/oauth-modals.js` (−5,9 KiB gzip líquidos), o medido é 10.616 ms (+ 8 KiB = 10.703 ms); folga ~1,4%.
  // 10.760 → 10.610: sem `render/topic.js`, `perma-notary.js`, `render/review-banner.js` e `render/channel-bar.js` no boot (−13,7 KiB gzip líquidos, profundidade 5 mantida), o medido é 10.466 ms (+ 8 KiB = 10.554 ms); folga ~1,4%.
  // 10.610 → 10.570: sem `app/community-channel-flow.js` e `community-channel.js` no boot via `import()` em `app.js` (−3,9 KiB gzip líquidos, profundidade 5 mantida), o medido é 10.424 ms (+ 8 KiB = 10.511 ms); folga ~1,4%.
  // 10.570 → 10.450: sem `app/guardians-flow.js`, `app/mesh-vault-flow.js` e `app/mesh-vault-ui.js` no boot via `import()` em `app/dm-wire.js` e `app.js` (−11,2 KiB gzip líquidos, profundidade 5 mantida), o medido é 10.302 ms (+ 8 KiB = 10.389 ms); folga ~1,4%.
  maxColdBootMs: 10_450,
});

/** Parâmetros do perfil simulado Slow 3G (LAN-23). */
export const SLOW_3G_PROFILE = Object.freeze({
  name: "Slow 3G",
  downlinkBps: 750_000,
  rttMs: 400,
});

const CATEGORY_ORDER = ["js", "css", "html", "vendor", "icons/media", "other"];
const MEDIA_EXTENSIONS = new Set([
  ".png", ".svg", ".jpg", ".jpeg", ".webp", ".avif", ".gif", ".ico",
  ".woff", ".woff2", ".ttf", ".otf", ".mp3", ".ogg", ".wav", ".mp4", ".webm",
]);

/**
 * Localiza o índice do `]` que fecha o literal de array iniciado em `openIdx`.
 * Ignora conteúdo dentro de strings e comentários JS para evitar `eval`.
 * @param {string} src Código-fonte JavaScript.
 * @param {number} openIdx Índice do `[` de abertura.
 * @returns {number} Índice do `]` de fechamento, ou `-1` se não encontrado.
 */
function findArrayEnd(src, openIdx) {
  let quote = "";
  for (let i = openIdx + 1; i < src.length; i++) {
    const ch = src[i];
    if (quote) {
      if (ch === "\\") i++;
      else if (ch === quote) quote = "";
      continue;
    }
    if (ch === "'" || ch === '"' || ch === "`") quote = ch;
    else if (ch === "/" && src[i + 1] === "/") i = jumpLineComment(src, i);
    else if (ch === "/" && src[i + 1] === "*") i = jumpBlockComment(src, i);
    else if (ch === "]") return i;
  }
  return -1;
}

/** Avança até o fim de um comentário de linha. */
function jumpLineComment(src, start) {
  const nl = src.indexOf("\n", start + 2);
  return nl === -1 ? src.length : nl;
}

/** Avança até o fim de um comentário em bloco. */
function jumpBlockComment(src, start) {
  const end = src.indexOf("*/", start + 2);
  return end === -1 ? src.length : end + 1;
}

/** Remove comentários fora de literais de string dentro do corpo de um array. */
function stripComments(body) {
  return body.replace(
    /(['"])(?:\\.|(?!\1)[^\\])*\1|\/\/[^\n]*|\/\*[\s\S]*?\*\//g,
    (match, quote) => (quote ? match : ""),
  );
}

/**
 * Extrai com segurança os caminhos literais de `SHELL_ASSETS` de `sw.js` (sem `eval`).
 * @param {string} swSource Conteúdo textual do Service Worker.
 * @returns {string[]} Lista bruta de entradas declaradas em `SHELL_ASSETS`.
 */
export function extractShellAssets(swSource) {
  const cleanSrc = stripComments(swSource);
  const match = /\b(?:const|let|var)\s+SHELL_ASSETS\s*=\s*\[/.exec(cleanSrc);
  if (!match) throw new Error("SHELL_ASSETS array not found in Service Worker");
  const openIdx = match.index + match[0].length - 1;
  const closeIdx = findArrayEnd(cleanSrc, openIdx);
  if (closeIdx === -1) throw new Error("Unterminated SHELL_ASSETS array in Service Worker");
  const arrayBody = cleanSrc.slice(openIdx + 1, closeIdx);
  const items = [];
  for (const m of arrayBody.matchAll(/(['"])((?:\\.|(?!\1)[^\\])*)\1/g)) {
    items.push(m[2]);
  }
  return items;
}

/**
 * Normaliza uma referência de asset relativo ao diretório `client/`.
 * @param {string} rawEntry Entrada vinda do `sw.js` ou `index.html`.
 * @returns {string} Caminho relativo normalizado com `/` (ex.: `"index.html"`).
 */
export function normalizeAssetPath(rawEntry) {
  const posix = rawEntry.trim().replaceAll("\\", "/").split(/[?#]/)[0];
  if (posix === "" || posix === "./" || posix === "/") return "index.html";
  return posix.replace(/^\.\//, "").replace(/^\/+/, "") || "index.html";
}

/**
 * Classifica um asset nas categorias de orçamento do shell PWA.
 * @param {string} relPath Caminho relativo ao diretório do cliente.
 * @returns {"js" | "css" | "html" | "vendor" | "icons/media" | "other"} Categoria do asset.
 */
export function classifyAssetCategory(relPath) {
  if (/(?:^|\/)vendor(?:\/|$)/i.test(relPath)) return "vendor";
  const ext = path.extname(relPath).toLowerCase();
  if (ext === ".js" || ext === ".mjs") return "js";
  if (ext === ".css") return "css";
  if (ext === ".html" || ext === ".htm") return "html";
  if (MEDIA_EXTENSIONS.has(ext)) return "icons/media";
  return "other";
}

/** Extrai o valor de um atributo HTML de uma tag. */
function readHtmlAttr(tag, attrName) {
  const re = new RegExp(`\\b${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i");
  const match = re.exec(tag);
  return match ? (match[1] ?? match[2] ?? "") : "";
}

/** Verifica se uma URL de tag HTML é externa ou inline (não local). */
function isExternalRef(ref) {
  return /^(?:https?:|\/\/|data:|blob:)/i.test(ref.trim());
}

/** Remove comentários HTML de forma iterativa sem regex multi-caractere. */
function stripHtmlComments(html) {
  let out = html;
  let start = out.indexOf("<!--");
  while (start !== -1) {
    const end = out.indexOf("-->", start + 4);
    out = end === -1 ? out.slice(0, start) : out.slice(0, start) + out.slice(end + 3);
    start = out.indexOf("<!--");
  }
  return out;
}

/**
 * Extrai os assets críticos do boot inicial a partir de `index.html`:
 * `index.html`, `<link rel="stylesheet">` e `<script src="...">` locais.
 * @param {string} indexHtml Conteúdo de `client/index.html`.
 * @returns {string[]} Lista única e ordenada de caminhos relativos ao cliente.
 */
export function extractCriticalBootPaths(indexHtml) {
  const html = stripHtmlComments(indexHtml);
  const refs = ["index.html"];
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
    const rel = readHtmlAttr(m[0], "rel").toLowerCase().split(/\s+/);
    const href = readHtmlAttr(m[0], "href");
    if (rel.includes("stylesheet") && href && !isExternalRef(href)) {
      refs.push(normalizeAssetPath(href));
    }
  }
  for (const m of html.matchAll(/<script\b[^>]*>/gi)) {
    const src = readHtmlAttr(m[0], "src");
    if (src && !isExternalRef(src)) refs.push(normalizeAssetPath(src));
  }
  return [...new Set(refs)];
}

/**
 * Mede bytes brutos e comprimidos (gzip) de um arquivo relativo a `clientDir`.
 * @param {string} clientDir Diretório raiz do cliente.
 * @param {string} relPath Caminho relativo normalizado do asset.
 * @returns {{ path: string, category: string, rawBytes: number, gzipBytes: number, missing: boolean }} Métrica do asset.
 */
export function measureAsset(clientDir, relPath) {
  const category = classifyAssetCategory(relPath);
  const rootAbs = path.resolve(clientDir);
  const fullAbs = path.resolve(rootAbs, relPath);
  if (fullAbs !== rootAbs && !fullAbs.startsWith(`${rootAbs}${path.sep}`)) {
    return { path: relPath, category, rawBytes: 0, gzipBytes: 0, missing: true };
  }
  try {
    const buf = fs.readFileSync(fullAbs);
    return {
      path: relPath,
      category,
      rawBytes: buf.length,
      gzipBytes: zlib.gzipSync(buf).length,
      missing: false,
    };
  } catch (err) {
    if (err?.code === "ENOENT" || err?.code === "EISDIR" || err?.code === "ENOTDIR") {
      return { path: relPath, category, rawBytes: 0, gzipBytes: 0, missing: true };
    }
    throw err;
  }
}

/**
 * Estima o tempo de transferência em Slow 3G (`750 kbps`, `400 ms` RTT).
 * Fórmula: `totalMs = rtts * rttMs + round((gzipBytes * 8 / downlinkBps) * 1000)`.
 * @param {number} gzipBytes Total de bytes comprimidos em gzip.
 * @param {{ rtts?: number, downlinkBps?: number, rttMs?: number }} [options] Parâmetros de rede opcionais.
 * @returns {{ profile: string, downlinkBps: number, rttMs: number, rtts: number, latencyMs: number, transferMs: number, totalMs: number }} Estimativa em ms.
 */
export function estimateSlow3gTransfer(gzipBytes, options = {}) {
  const downlinkBps = options.downlinkBps ?? SLOW_3G_PROFILE.downlinkBps;
  const rttMs = options.rttMs ?? SLOW_3G_PROFILE.rttMs;
  const rtts = options.rtts ?? 1;
  const latencyMs = rtts * rttMs;
  const transferMs = Math.round(((gzipBytes * 8) / downlinkBps) * 1000);
  return {
    profile: SLOW_3G_PROFILE.name,
    downlinkBps,
    rttMs,
    rtts,
    latencyMs,
    transferMs,
    totalMs: latencyMs + transferMs,
  };
}

/** Agrupa os assets presentes por categoria de orçamento. */
function summarizeCategories(assets) {
  const categories = Object.fromEntries(
    CATEGORY_ORDER.map((cat) => [cat, { count: 0, rawBytes: 0, gzipBytes: 0 }]),
  );
  for (const asset of assets) {
    if (asset.missing) continue;
    const bucket = categories[asset.category];
    bucket.count += 1;
    bucket.rawBytes += asset.rawBytes;
    bucket.gzipBytes += asset.gzipBytes;
  }
  return categories;
}

/** Soma bytes brutos/gzip e separa caminhos faltantes de uma lista medida. */
function sumMeasured(measured) {
  let rawBytes = 0;
  let gzipBytes = 0;
  const missingAssets = [];
  for (const item of measured) {
    if (item.missing) missingAssets.push(item.path);
    else {
      rawBytes += item.rawBytes;
      gzipBytes += item.gzipBytes;
    }
  }
  return { rawBytes, gzipBytes, missingAssets };
}

/** Avalia todas as regras de orçamento e retorna a lista de violações. */
function evaluateBudgets(state, budgets) {
  const breaches = [];
  if (state.missingAssets.length > 0) {
    breaches.push(`Missing precache assets (${state.missingAssets.length}): ${state.missingAssets.join(", ")}`);
  }
  if (state.criticalBoot.missingAssets.length > 0) {
    breaches.push(`Missing critical boot assets (${state.criticalBoot.missingAssets.length}): ${state.criticalBoot.missingAssets.join(", ")}`);
  }
  if (typeof budgets.maxRawBytes === "number" && state.totals.rawBytes > budgets.maxRawBytes) {
    breaches.push(`Raw precache ${state.totals.rawBytes} B exceeds budget ${budgets.maxRawBytes} B`);
  }
  if (typeof budgets.maxGzipBytes === "number" && state.totals.gzipBytes > budgets.maxGzipBytes) {
    breaches.push(`Gzip precache ${state.totals.gzipBytes} B exceeds budget ${budgets.maxGzipBytes} B`);
  }
  if (state.criticalBoot.slow3g.totalMs > budgets.maxBootMs) {
    breaches.push(`Critical boot Slow 3G ${state.criticalBoot.slow3g.totalMs} ms exceeds budget ${budgets.maxBootMs} ms`);
  }
  breaches.push(...evaluateGraphBudgets(state, budgets));
  return breaches;
}

/** Seleciona os N assets mais pesados (por bytes brutos, desempate alfabético). */
function selectTopAssets(measured, limit = 10) {
  return [...measured]
    .filter((a) => !a.missing)
    .sort((a, b) => b.rawBytes - a.rawBytes || a.path.localeCompare(b.path))
    .slice(0, limit)
    .map(({ path: p, category, rawBytes, gzipBytes }) => ({ path: p, category, rawBytes, gzipBytes }));
}

/** Constrói a seção de boot crítico a partir de `index.html`. */
function buildCriticalBootReport(clientDir, indexPath) {
  const criticalPaths = extractCriticalBootPaths(fs.readFileSync(indexPath, "utf8"));
  const assets = criticalPaths.map((rel) => measureAsset(clientDir, rel));
  const summary = sumMeasured(assets);
  const rtts = assets.length > 1 ? 2 : 1;
  return {
    assetCount: assets.length,
    assets,
    missingAssets: summary.missingAssets,
    rawBytes: summary.rawBytes,
    gzipBytes: summary.gzipBytes,
    slow3g: estimateSlow3gTransfer(summary.gzipBytes, { rtts }),
  };
}

/**
 * Estima o boot a frio em Slow 3G incluindo o grafo estático de `app.js` (o boot crítico sozinho enxerga só o `index.html`).
 * RTTs = os do boot crítico + a profundidade da cascata de `import`; bytes = boot crítico + grafo, sem contar duas vezes o que está nos dois.
 * @param {{ assets: Array<{ path: string, gzipBytes: number, missing: boolean }>, gzipBytes: number, slow3g: { rtts: number } }} critical Boot crítico.
 * @param {{ modules: string[], gzipBytes: number, maxDepth: number }} graph Grafo estático medido.
 * @returns {{ rtts: number, gzipBytes: number, slow3g: object }} Boot a frio estimado.
 */
export function buildColdBootReport(critical, graph) {
  const inGraph = new Set(graph.modules);
  const shared = critical.assets.filter((a) => !a.missing && inGraph.has(a.path)).reduce((n, a) => n + a.gzipBytes, 0);
  const gzipBytes = critical.gzipBytes + graph.gzipBytes - shared;
  const rtts = critical.slow3g.rtts + graph.maxDepth;
  return { rtts, gzipBytes, slow3g: estimateSlow3gTransfer(gzipBytes, { rtts }) };
}

/** Resolve caminhos e limites padrão da análise. */
function resolveAnalysisConfig(options) {
  const clientDir = path.resolve(options.clientDir ?? path.join(ROOT, "client"));
  return {
    clientDir,
    swPath: path.resolve(options.swPath ?? path.join(clientDir, "sw.js")),
    indexPath: path.resolve(options.indexPath ?? path.join(clientDir, "index.html")),
    topN: options.topN ?? 10,
    budgets: {
      maxRawBytes: options.maxRawBytes ?? DEFAULT_BUDGETS.maxRawBytes,
      maxGzipBytes: options.maxGzipBytes ?? DEFAULT_BUDGETS.maxGzipBytes,
      maxBootMs: options.maxBootMs ?? DEFAULT_BUDGETS.maxBootMs,
      maxGraphModules: options.maxGraphModules ?? DEFAULT_BUDGETS.maxGraphModules,
      maxGraphDepth: options.maxGraphDepth ?? DEFAULT_BUDGETS.maxGraphDepth,
      maxColdBootMs: options.maxColdBootMs ?? DEFAULT_BUDGETS.maxColdBootMs,
    },
  };
}

/**
 * Executa a análise completa do orçamento do shell PWA e boot crítico.
 * @param {{ clientDir?: string, swPath?: string, indexPath?: string, maxRawBytes?: number, maxGzipBytes?: number, maxBootMs?: number, maxGraphModules?: number, maxGraphDepth?: number, maxColdBootMs?: number, topN?: number }} [options] Configuração da análise.
 * @returns {object} Relatório completo com métricas, categorias, top assets e veredito `ok`.
 */
export function analyzeShellBudget(options = {}) {
  const { clientDir, swPath, indexPath, topN, budgets } = resolveAnalysisConfig(options);
  const rawEntries = extractShellAssets(fs.readFileSync(swPath, "utf8"));
  const uniquePaths = [...new Set(rawEntries.map(normalizeAssetPath))];
  const measured = uniquePaths.map((rel) => measureAsset(clientDir, rel));
  const totals = sumMeasured(measured);
  const criticalBoot = buildCriticalBootReport(clientDir, indexPath);
  const staticGraph = measureStaticGraph(clientDir);
  const report = {
    ok: true,
    clientDir,
    swPath,
    indexPath,
    entryCount: rawEntries.length,
    assetCount: uniquePaths.length,
    missingAssets: totals.missingAssets,
    totals: { rawBytes: totals.rawBytes, gzipBytes: totals.gzipBytes },
    categories: summarizeCategories(measured),
    topAssets: selectTopAssets(measured, topN),
    criticalBoot,
    staticGraph,
    coldBoot: buildColdBootReport(criticalBoot, staticGraph),
    precacheTransfer: { slow3g: estimateSlow3gTransfer(totals.gzipBytes, { rtts: 1 }) },
    budgets,
    breaches: [],
  };
  report.breaches = evaluateBudgets(report, budgets);
  report.ok = report.breaches.length === 0;
  return report;
}

/** Formata bytes em string legível com KiB/MiB. */
function formatBytes(bytes) {
  if (bytes >= 1024 * 1024) return `${bytes.toLocaleString("en-US")} B (${(bytes / (1024 * 1024)).toFixed(2)} MiB)`;
  return `${bytes.toLocaleString("en-US")} B (${(bytes / 1024).toFixed(1)} KiB)`;
}

/** Formata um limite opcional de bytes (`null` indica medição informativa sem teto). */
function formatBudgetCap(cap) {
  return typeof cap === "number" ? `budget ${formatBytes(cap)}` : "no cap";
}

/**
 * Formata o relatório do orçamento do shell para saída humana em terminal.
 * @param {object} report Resultado retornado por `analyzeShellBudget`.
 * @returns {string} Texto formatado pronto para `console.log`.
 */
export function formatReport(report) {
  const lines = [
    `PWA Shell Budget Gate (LAN-23): ${report.ok ? "PASS" : "FAIL"}`,
    `Precache: ${report.assetCount} unique assets (${report.entryCount} entries) | Raw: ${formatBytes(report.totals.rawBytes)} (${formatBudgetCap(report.budgets.maxRawBytes)}) | Gzip: ${formatBytes(report.totals.gzipBytes)} (${formatBudgetCap(report.budgets.maxGzipBytes)})`,
    `Critical boot: ${report.criticalBoot.assetCount} assets | Raw: ${formatBytes(report.criticalBoot.rawBytes)} | Gzip: ${formatBytes(report.criticalBoot.gzipBytes)}`,
    `Static boot graph (app.js): ${report.staticGraph.moduleCount} modules (ceiling ${report.budgets.maxGraphModules}) | Depth: ${report.staticGraph.maxDepth} (ceiling ${report.budgets.maxGraphDepth}) | Raw: ${formatBytes(report.staticGraph.rawBytes)} | Gzip: ${formatBytes(report.staticGraph.gzipBytes)} (bytes are informational, no ceiling)`,
    `Slow 3G (750 kbps, 400 ms RTT): Critical boot ${report.criticalBoot.slow3g.totalMs} ms (${report.criticalBoot.slow3g.latencyMs} ms RTT + ${report.criticalBoot.slow3g.transferMs} ms xfer, budget ${report.budgets.maxBootMs} ms) | Full precache ${report.precacheTransfer.slow3g.totalMs} ms`,
    `Cold boot Slow 3G (critical boot + static graph, model): ${report.coldBoot.slow3g.totalMs} ms (${report.coldBoot.slow3g.rtts} RTTs = ${report.coldBoot.slow3g.latencyMs} ms + ${report.coldBoot.slow3g.transferMs} ms xfer of ${formatBytes(report.coldBoot.gzipBytes)} gzip, ceiling ${report.budgets.maxColdBootMs} ms)`,
    "Categories:",
    ...CATEGORY_ORDER.map((cat) => {
      const c = report.categories[cat];
      return `  - ${cat.padEnd(11)} ${String(c.count).padStart(3)} files | Raw: ${formatBytes(c.rawBytes)} | Gzip: ${formatBytes(c.gzipBytes)}`;
    }),
    `Top ${report.topAssets.length} heaviest assets:`,
    ...report.topAssets.map(
      (a, idx) => `  ${String(idx + 1).padStart(2)}. ${a.path} [${a.category}] — ${formatBytes(a.rawBytes)} | Gzip: ${formatBytes(a.gzipBytes)}`,
    ),
  ];
  if (report.breaches.length > 0) {
    lines.push("Breaches:", ...report.breaches.map((b) => `  ! ${b}`));
  }
  return lines.join("\n");
}

/** Lê um argumento numérico inteiro positivo da linha de comando. */
function readPositiveIntArg(argv, index, flag) {
  const raw = argv[index + 1];
  const parsed = Number(raw);
  if (!raw || !Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`Flag ${flag} requires a positive integer value`);
  }
  return parsed;
}

/** Lê um argumento textual não vazio da linha de comando. */
function readStringArg(argv, index, flag) {
  const raw = argv[index + 1];
  if (!raw || raw.startsWith("--")) {
    throw new Error(`Flag ${flag} requires a value`);
  }
  return raw;
}

/**
 * Interpreta os argumentos da CLI do verificador de orçamento do shell.
 * @param {string[]} argv Lista de argumentos sem `node` e sem o caminho do script.
 * @returns {{ json: boolean, maxRawBytes?: number, maxGzipBytes?: number, maxBootMs?: number, clientDir?: string, swPath?: string, indexPath?: string }} Opções interpretadas.
 */
export function parseCliArgs(argv) {
  const opts = { json: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--json") opts.json = true;
    else if (arg === "--max-raw-bytes") opts.maxRawBytes = readPositiveIntArg(argv, i++, arg);
    else if (arg === "--max-gzip-bytes") opts.maxGzipBytes = readPositiveIntArg(argv, i++, arg);
    else if (arg === "--max-boot-ms") opts.maxBootMs = readPositiveIntArg(argv, i++, arg);
    else if (arg === "--max-graph-modules") opts.maxGraphModules = readPositiveIntArg(argv, i++, arg);
    else if (arg === "--max-graph-depth") opts.maxGraphDepth = readPositiveIntArg(argv, i++, arg);
    else if (arg === "--max-cold-boot-ms") opts.maxColdBootMs = readPositiveIntArg(argv, i++, arg);
    else if (arg === "--client-dir") opts.clientDir = readStringArg(argv, i++, arg);
    else if (arg === "--sw") opts.swPath = readStringArg(argv, i++, arg);
    else if (arg === "--index") opts.indexPath = readStringArg(argv, i++, arg);
    else throw new Error(`Unknown CLI argument: ${arg}`);
  }
  return opts;
}

/**
 * Ponto de entrada da CLI: executa a análise e imprime JSON ou resumo legível.
 * @param {string[]} [argv] Argumentos da linha de comando.
 * @returns {number} Código de saída (`0` se aprovado, `1` se reprovado).
 */
export function main(argv = process.argv.slice(2)) {
  const opts = parseCliArgs(argv);
  const report = analyzeShellBudget(opts);
  console.log(opts.json ? JSON.stringify(report, null, 2) : formatReport(report));
  return report.ok ? 0 : 1;
}

const isEntry = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isEntry) {
  process.exitCode = main();
}
