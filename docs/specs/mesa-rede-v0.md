# Mesa entre aparelhos pela rede (v0)

> **Status:** aceita (v0; decisões da §8 registradas em 2026-11-25; código liberado) · **Owner:** mantenedor · **Revisado:** 2026-12-14
> **Relacionados:** [subversus-vtt-v0.md](./subversus-vtt-v0.md) · [relay-api.md](./relay-api.md) · [ADR-040](../adr/040-fairplay-rolagem-verificavel-na-mesa.md) · [ADR-024](../adr/024-divulgacao-responsavel-e-honestidade-de-seguranca.md) · ROADMAP `SUB-08`

Item `SUB-08` do [ROADMAP](../ROADMAP.md): hoje a entrada na mesa só funciona entre abas da mesma origem; falta ligar a mesa a um canal que cruze aparelhos. Esta spec descreve o que existe (com arquivo e linha), o que falta, as opções e o que depende do mantenedor. **Convenção:** o que está no código ou nos docs vai como fato, com a fonte; o que não está vai marcado **(proposta)**. O teste com pessoas é o `SUB-14` e fica fora.

## 1. O que existe hoje

### 1.1 Protocolo e transporte da mesa

- **Contrato do transporte:** `createVttSyncPeer` (`client/js/dungeon/vtt-sync.js:445`) recebe um `transport` com `peerId`, `send(toPeerId, msg)`, `onMessage(fn)` e `close()`. Nada no protocolo depende de como a mensagem viaja.
- **Hub em memória:** `createInMemorySyncHub` (`vtt-sync.js:24`), só para testes sem rede.
- **BroadcastChannel:** `createBroadcastChannelTransport(roomId, peerId)` (`vtt-sync.js:61`), canal `vox-vtt-room-<tableId>`; só alcança abas do mesmo navegador e da mesma origem. É o único transporte ligado à tela: o jogador entra por `wirePlayerSyncPeer` (`client/js/dungeon/dungeon-vtt-join.js:29`), que recusa sem `BroadcastChannel` (`dungeon-vtt-join.js:66`).
- **Estrela com o Mestre como hub:** o jogador manda `ACTION_OP`, o Mestre aplica, filtra por jogador (`filterOpForPlayer`, `vtt-sync.js:158`) e reenvia `COMMIT_OP` (ADR-040 §1.1). Mensagens: `HELLO_SYNC` (`vtt-sync.js:273`), `SNAPSHOT_FILTERED` (`:172`), `COMMIT_OP` (`:182`), `WANT_BLOB` e pedaços de blob (`BLOB_CHUNK_BYTES` 16 KiB, `vtt-sync-codec.js:10`), `OP_REJECTED` (`:251`).
- **Convite:** `buildRoomInviteHref` (`vtt-sync-codec.js:48`) monta `#/dungeon/entrar/<tableId>?gm=<routeId>#k=<roomKey>`; a `roomKey` fica no fragmento, fora da query (`vtt-sync-codec.js:39,57`).
- **Reenvio do `HELLO_SYNC` (#575):** o jogador envia e repete até 4 vezes com espera dobrando (400, 800, 1600, 3200 ms, mais 6400 ms de espera final; ~12,4 s no total), depois chama `onHelloGaveUp` (`vtt-sync.js:369-373`). O aviso ao jogador na interface é do `SUB-03`. Isso já serve de base para canal com perda e atraso.

### 1.2 Peças de rede que o app já tem (fora da mesa)

- **Sinalização WebSocket** (`relay/signaling.py`, [relay-api.md §1](./relay-api.md), L22): `register`, `offer`, `answer`, `ice`, `ping`; responde `registered`, `peer-joined`, `peer-left` (`signaling.py:507-545`). Só troca SDP e ICE, não guarda conteúdo; quadro máximo de 1 MB; limite de conexões e de mensagens por IP (`signal`: 30/min; `signal_msg`: 600/min; [relay-api.md §6](./relay-api.md)).
- **WebRTC:** `client/js/webrtc-connection.js` (`createPeerConnection` L224, oferta/resposta/ICE L317-L352, `closePeerConnection` L393), com sinalização em `webrtc-signaling-ws.js` e `webrtc-signaling-send.js`, e canais de dados usados pela malha de fofoca (`client/js/webrtc-messaging.js`, `peers-channel.js`). A malha só entrega tipos conhecidos (`VOX_MESSAGE_HANDLERS`, `peers-channel.js:60-70`); mensagens da mesa não têm tipo ali.
- **STUN/TURN:** `client/js/turn-credentials.js` busca credenciais e descarta qualquer entrada que não seja `turn:`, `turns:` ou `stun:` (L22, L62). **Hoje não há TURN em operação:** a operação de TURN e o 2º nó (`INF-01…04`) estão adiados até passar de 50 usuários ativos (decisão de 19/11/2026, [ROADMAP](../ROADMAP.md) L16 e L57).
- **Relay cego:** `relay/blind_relay.py` ([relay-api.md](./relay-api.md), L57): `POST /relay/envelope/<canal>` com envelope opaco de até 64 KB e retenção de 7 dias, `GET` por `serial`, e snapshot de até 512 KB por canal. Limite `mailbox`: 120 por minuto, rajada 60 ([relay-api.md §6](./relay-api.md)).
- **Nostr:** `client/js/nostr-signaling.js` lista relays candidatos, mas o transporte de sinalização **não está integrado** ([ROADMAP](../ROADMAP.md), `REV-09`, L71); a integração à mesa não existe.

## 2. O que falta para ligar a mesa a esses canais

1. **Um transporte de rede** que cumpra o contrato do §1.1 (`peerId`, `send`, `onMessage`, `close`) sobre WebRTC e/ou relay. Não existe hoje.
2. **Descoberta e convite entre aparelhos:** o convite hoje carrega só `tableId`, `gm` (routeId) e `roomKey`; nada diz onde o Mestre está na rede. **(proposta)** o `routeId` do Mestre serve de endereço na sinalização, a confirmar na D2.
3. **Entrada do jogador sem `BroadcastChannel`:** `attachVttPlayerJoin` hoje devolve `broadcast_channel_unavailable` (`dungeon-vtt-join.js:66`); precisa escolher o transporte.
4. **Estado de conexão honesto na tela** (conectando, perdeu o Mestre, reconectando), que depende do `SUB-03`.
5. **Tamanho de mensagem:** `SNAPSHOT_FILTERED` e os pedaços de blob precisam caber no limite do canal (quadro de 1 MB na sinalização; 64 KB por envelope e 512 KB por snapshot no relay cego). Hoje nenhum limite de tamanho é aplicado pelo transporte da mesa.
6. **Reconexão:** o protocolo não tem retomada de sessão; depois da queda o jogador volta pelo `HELLO_SYNC`.

## 3. Segurança: o que existe

- **Assinatura:** toda operação é assinada com ECDSA P-256 pela chave de quem a criou (`signVttOp`), e o Mestre confere assinatura e autorização antes de aplicar (`vtt-sync.js`, ADR-040 §1.1). O Fairplay verifica a assinatura de novo no jogador (`verifiedFairplayOps`).
- **A `roomKey` não cifra mensagens.** Ela viaja em cada mensagem como identificador de sala e é conferida na chegada (`vtt-sync.js:449`); o app usa o fragmento `#k=` só para não mandá-la ao servidor. Não existe hoje cifra de mensagem da mesa; no `BroadcastChannel` isso não importa, porque tudo fica no navegador.
- **Cifra existente:** só as partes de backup do Fairplay (ECDH P-256 + HKDF-SHA-256 + AES-256-GCM, `client/js/dungeon/vtt-fairplay-cipher.js`).
- **Canais:** o relay cego guarda envelope opaco e não o inspeciona ([relay-api.md](./relay-api.md), L57). **(proposta, ainda não verificada para a mesa)** o canal de dados WebRTC é cifrado pelo protocolo WebRTC (DTLS) entre as duas pontas; o código abre canais de dados em `webrtc-connection.js:142` (`vox-peer-v0`) e `:144` (`vox-dm-v0`), mas a mesa não usa nenhum deles hoje e nenhum teste do repositório prova a cifra de transporte. Um relay que repassa a mensagem da mesa em claro veria o conteúdo e os metadados (quem fala com quem, quando, tamanho); isso é consequência de a mensagem não ser cifrada, não de falha do relay.
- **Fairplay (ADR-040):** o desenho não depende de o canal ser confiável: cada fase é uma operação assinada no log da campanha, o Mestre é hub mas não pode forjar rolagem, e o estado do Fairplay do snapshot é refeito das operações reverificadas (`applySnapshot`, `vtt-sync.js`). Trocar o transporte não muda isso; muda o que um observador da rede enxerga e o que se perde com atraso (prazos das fases do Fairplay são em tempo).

## 4. Opções

| Opção | O que é | Custo | Risco |
| :--- | :--- | :--- | :--- |
| **A. WebRTC direto** (via `signaling.py`) | Cada jogador abre um canal de dados com o Mestre; `send` e `onMessage` sobre esse canal. **(proposta)** | Adaptador de transporte novo sobre `webrtc-connection.js`; reconexão e estado de conexão; testes com RTC falso. Sem servidor novo. | NAT: sem TURN, não conecta em NAT simétrico e em parte das redes móveis com CGNAT; com TURN há custo de servidor de terceiros. A sinalização é um nó público único hoje ([ROADMAP](../ROADMAP.md) cita o risco de depender de 1 nó). |
| **B. Relay cego** (store-and-forward) | Mensagens da mesa como envelopes no relay, com o canal derivado da sala. **(proposta)** | Adaptador novo com consulta periódica ou espera longa; paginação por `serial`; limites de tamanho (64 KB). | Latência pior (rolagens com prazo); limite `mailbox` de 120/min pode estrangular uma mesa ativa; mensagem não cifrada hoje, então exigiria cifra de mensagem (D3); o relay vê metadados. |
| **C. Os dois, com queda de A para B** | Tenta WebRTC; se não conectar em N segundos, usa o relay. **(proposta)** | A + B + política de queda e de volta. | Maior superfície e mais casos de teste; o jogador pode ver comportamentos diferentes conforme a rede. |

**Limitações de rede (A):** conexão direta depende de NAT permitir; NAT simétrico e CGNAT costumam exigir TURN. O app já sabe buscar credenciais TURN (`turn-credentials.js`), mas **hoje não há TURN em operação**: a operação de TURN está adiada até passar de 50 usuários ativos (decisão de 19/11/2026, [ROADMAP](../ROADMAP.md) L16 e L57). Até lá, a opção A só conecta onde STUN basta.

## 5. Recomendação

**(proposta)** Começar pela **opção A** como v1 (estrela com o Mestre, sem servidor novo, usando a sinalização e o STUN que já existem), com o transporte atrás do contrato do §1.1, e deixar a **B** para uma segunda etapa só se a medição de campo (`SUB-14`) mostrar que a parcela de jogadores sem conexão direta é grande. Motivo: reaproveita o que existe e não exige servidor novo. **Ressalva:** a cifra do canal de dados WebRTC é propriedade do protocolo, ainda não verificada para a mesa; se a D3 exigir cifra de mensagem própria, ela vale para as duas opções.

## 6. Mudanças previstas por arquivo **(proposta)**

- `client/js/dungeon/vtt-rtc-transport.js` (novo, sob demanda): transporte WebRTC que cumpre o contrato do §1.1, com `HELLO_SYNC` reenviado pelo próprio protocolo.
- `dungeon-vtt-join.js`: escolher o transporte (BroadcastChannel quando a origem é a mesma; rede quando não).
- `dungeon-scene-actions.js` (convite): incluir o que falta para achar o Mestre (D2).
- Não mexe no protocolo nem nos arquivos do Fairplay.
- Módulo carregado por `import()` dinâmico; nenhum byte em `SHELL_ASSETS`.

## 7. Testes previstos e o que falharia na base

| # | Teste | Falha na base? |
| :-- | :--- | :--- |
| 1 | O transporte de rede cumpre o contrato (`send`, `onMessage`, `close`, `peerId`) com dois pares sobre RTC falso | Sim: o módulo não existe |
| 2 | Jogador e Mestre em origens diferentes completam `HELLO_SYNC` → `SNAPSHOT_FILTERED` pelo transporte de rede | Sim: hoje só `BroadcastChannel` |
| 3 | `HELLO_SYNC` perdido é reenviado e a entrada conclui com o canal descartando as primeiras mensagens | Parcial: o reenvio existe (#575), o transporte não |
| 4 | Mensagem com `roomKey` diferente é descartada | Não: já existe (`vtt-sync.js:449`); entra como regressão |
| 5 | Mensagem acima do limite do canal é recusada ou fragmentada sem travar a mesa | Sim: nenhum limite no transporte hoje |
| 6 | Queda do canal mostra o estado "perdeu o Mestre" e reconecta pelo `HELLO_SYNC` | Sim |
| 7 | Rolagem Fairplay completa entre dois transportes de rede (fases assinadas, estado refeito) | Sim: depende do transporte; protocolo sem alteração |
| 8a | Depois de criar o módulo de rede, ele não está em `SHELL_ASSETS` | Não: passa trivialmente sem o módulo; entra como regressão |
| 8b | O módulo de rede só carrega ao entrar por rede (`import()` dinâmico) | Sim |
| 9 | Sem WebRTC no navegador, a entrada mostra o motivo em português e não quebra | Parcial: hoje devolve `broadcast_channel_unavailable` |

O teste com pessoas e redes reais é o `SUB-14` e fica fora.

## 8. Decisões abertas para o mantenedor

- **D1. Opção:** A (recomendada), B ou C?
  - Decidido em 25/11/2026: opção A (WebRTC) (opção recomendada; autorização geral do mantenedor).
- **D2. Endereço do Mestre:** o `routeId` do Mestre como identidade na sinalização, ou o convite passa a levar outro dado?
  - Decidido em 25/11/2026: o `routeId` do Mestre é a identidade na sinalização e o convite não muda (opção recomendada; autorização geral do mantenedor).
  - **Emenda (26/11/2026):** a identidade vale com prova de posse no canal, não no nó: ao abrir o canal, Mestre e jogador assinam com a chave da mesa quem são, com quem falam e as impressões DTLS das duas pontas, e cada lado confere que a chave deriva o `routeId` do elo. Sem a prova, nada da mesa passa e o elo cai (`auth_failed`).
- **D3. Cifra de mensagem da mesa:** exigir cifra de mensagem da mesa (derivada da `roomKey` ou outra) já no v1, ou só se a opção B entrar?
  - Decidido em 25/11/2026: sem cifra própria de mensagem no v1; as ops seguem assinadas. **Condição:** o código prova, por teste, que a mesa usa só `RTCDataChannel`; se a opção B entrar, a cifra volta a ser exigida (opção recomendada; autorização geral do mantenedor).
  - **Emenda (26/11/2026):** a D3 deixa de se apoiar em "o DTLS autentica o par": a autenticação é a prova de posse no canal descrita na D2.
- **D4. TURN:** não há TURN hoje; a operação de TURN e o 2º nó (`INF-01…04`) ficam adiados até passar de 50 usuários ativos (decisão de 19/11/2026). Confirmar que a mesa em rede aceita, no v1, só conectar onde STUN basta, e que o TURN entra depois do gatilho.
  - Decidido em 25/11/2026: confirmado: só STUN no v1 e TURN depois do gatilho (opção recomendada; autorização geral do mantenedor).
- **D5. Sinalização:** a mesa usa o nó de sinalização público atual ou espera o caminho Nostr (REV-09)?
  - Decidido em 25/11/2026: o nó de sinalização público atual; o caminho Nostr fica para depois do REV-09 (opção recomendada; autorização geral do mantenedor).
- **D6. Metadados:** a sinalização e o relay veem quem fala com quem, quando e o tamanho; aceitável no v1?
  - Decidido em 25/11/2026: aceitável no v1, com o aviso documentado nesta spec (opção recomendada; autorização geral do mantenedor).
- **D7. Fora do v1:** mais de um Mestre, e jogador que reentra depois de dias.
  - Decidido em 25/11/2026: confirmado fora do v1 (opção recomendada; autorização geral do mantenedor).

## Estado da implementação (SUB-08, fatia 2c)

- **Flag de laboratório:** `vox.lab.mesa-rede` = `"1"` no `localStorage` liga a Mesa pela rede neste aparelho; o endereço do nó fica em `vox.lab.mesa-rede.url` (o convite não muda, D2). O endereço é validado e normalizado: `wss:` sempre; `ws:` só para localhost, 127.0.0.1 e [::1]; recusa usuário, senha, consulta (`?`) e fragmento (`#`), host vazio, barra invertida e caracteres de controle. Sem a flag, ou sem endereço válido, a Mesa usa `BroadcastChannel` (mesma origem).
- **Teste de queda de nó:** o botão que simula a queda de um nó do grupo (e o aviso dele) no Acampamento só aparece com essa mesma flag; sem ela a tela não o mostra.
- **Queda:** se a rede não montar (módulo, WebSocket ou endereço), usa `BroadcastChannel` e a tela diz que a rede ficou indisponível. Depois de montada, um nó que não responde mostra o estado de erro ("Sem conexão com o nó de sinalização"); a troca de transporte ao vivo não existe.
- **Estado na tela:** `connecting`, `waiting_peer`, `open` e `error`, em região `aria-live="polite"` (`renderVttConnection`).
- **Liveness:** esgotadas as 4 ofertas por elo, um Mestre que reinicia só é reofertado quando o app cria um elo novo para ele.
- **STUN:** sem configuração o padrão do produto segue o decidido (STUN público). `vox.lab.mesa-rede.ice` aceita até 4 entradas `stun:host[:porta]`; texto vazio = só candidatos locais (nenhum tráfego externo, o que os testes usam); entrada inválida também vira lista vazia.
- **Prova de posse no canal:** com `auth` (par de chaves da mesa), o transporte manda um `VTT_AUTH` ao abrir o canal e só libera a mesa depois de conferir o do outro lado; prazo de 10 s. O `chooseVttTransport` sempre passa o par de chaves; sem ele a rede não abre e a Mesa usa `BroadcastChannel`. Estado novo na tela do jogador: `auth_failed` ("Não foi possível confirmar que este é o Mestre da Mesa.").

## Convite que liga a rede (cada jogador no próprio celular)

Código: `vtt-sync-codec.js` (`buildRoomInviteHref`, `parseRoomInviteHref`), `vtt-rede-escolha.js` (`chooseVttTransport`), `vtt-signaling-client.js` (`VTT_WAKE_TIMEOUT_MS`), `vtt-host-wire.js`, `dungeon-vtt-join.js`, `mesa-convite-rede.js` e `screen-dm.js`. Testes: `tests/mesa-convite-liga-rede.test.js`, `tests/mesa-convite-rede-desistencia.test.js`, `tests/mesa-convite-rede-laco.test.js`, `tests/mesa-convite-rede-ping.test.js` e `tests/mesa-rede-lab-como-antes.test.js` (cliente de sinalização e transporte reais sobre o nó falso `tests/helpers/fake-signaling-node.js`).

- **Marcação do Mestre:** no painel do convite, "Jogadores em outros celulares" liga a mesa em rede sem console. A escolha fica gravada por mesa no aparelho (`vox.mesa-rede.convite:<mesa>` = `"1"` no `localStorage`; não sai do aparelho) e volta com a sessão do anfitrião depois de recarregar. Marcar ou desmarcar com o convite já gerado refaz o link e religa o Mestre; quem entrou pelo link antigo precisa do novo.
- **Marca no link:** o convite ganha `&r=1` no fim do fragmento, depois de `#k=` (`#/dungeon/entrar/<mesa>?gm=<routeId>#k=<roomKey>&r=1`). Não leva dado pessoal nem chave além da `roomKey` que o convite já levava, e o fragmento não vai ao servidor. Link sem a marca continua valendo e entra pela mesma origem (`BroadcastChannel`), como antes.
- **Jogador:** quem abre um link com a marca entra pela rede, sem a flag de laboratório. A marca liga a rede só para aquela mesa.
- **Endereço do nó:** vem de `getSignalingCandidates()` sobre o `config/signaling.json` publicado (o mesmo da Praça), carregado por `import()`; o endereço próprio que a pessoa configurou na Rede tem prioridade. A flag `vox.lab.mesa-rede` e o endereço em `vox.lab.mesa-rede.url` seguem valendo como antes; com a marca, o `.url` salvo também vale, para teste.
- **Acordar o nó:** antes do socket, um `GET /health` (`no-cors`, resposta não lida) acorda o servidor gratuito, que dorme quando fica parado. Um prazo só, de 60 s (`VTT_WAKE_TIMEOUT_MS`), cobre acordar e receber o `registered`; no lugar da desistência em 10 s. Enquanto isso a tela diz "Conectando à mesa pela rede… Na primeira vez do dia pode levar até 1 minuto."; passados os 60 s, o estado vira `error`. Dentro do prazo, um socket que cai antes do `registered` (o nó ainda subindo, ou o 3G oscilando) é aberto de novo a cada 3 s (`VTT_WAKE_RETRY_MS`). A flag de laboratório sem a marca mantém o prazo de 10 s, o socket na hora, o erro final na primeira queda e o texto de antes ("Conectando à Mesa pela rede…").
- **HELLO do jogador (só na mesa do convite):** enquanto a rede ainda tenta sozinha (`connecting`, `waiting_peer` dentro do prazo ou `in_use`), o fim do reenvio do `HELLO_SYNC` (~12 s) fica guardado e não vira "Mestre inacessível". Se a rede sai disso sem abrir, a desistência guardada vale na hora: ninguém fica em "Conectando…" para sempre.
- **Reapresentação a cada abertura (só na mesa do convite):** toda vez que o elo com o Mestre (re)abre, o jogador manda o `HELLO_SYNC` de novo, qualquer que seja o `syncStatus` (menos `recusado`). O Mestre que toca "Tentar de novo" ou recarrega nasce com a lista de jogadores vazia, e o `HOST_BACK` dele sai para `"*"` antes de algum elo reabrir e se perde; o HELLO na reabertura põe o jogador de volta na lista, e o Mestre responde com o estado (HELLO repetido só reenvia o snapshot).
- **Elo que não abre:** para quem inicia, quando todo elo esgotou o prazo de abrir (`timeout`), caiu sem nunca ter aberto (`failed`: o ICE que falha antes dos 30 s, o caso de 4G sem TURN; o transporte não reoferta elo que nunca abriu) ou não teve vaga (`link_limit`), o resumo é `unreachable`, que é final, e a tela diz "Não deu para ligar ao celular do Mestre. Confiram se estão no mesmo Wi-Fi e tentem de novo."
- **Mestre fora do nó:** o jogador registrado que espera o Mestre (`waiting_peer`) tem prazo de 90 s (`VTT_WAITING_PEER_TIMEOUT_MS`), contado desde que o resumo vira `waiting_peer`. Vencido, o estado é `gm_absent`: "O Mestre não está na mesa agora. Peça para ele abrir a Mesa e toque em Tentar de novo.", com o botão. O Mestre que chega depois (`peer-joined`) recebe a oferta sozinho e o estado volta a `connecting`.
- **Ping:** o nó fecha o socket depois de 600 s sem nenhum quadro do cliente (`relay/signaling.py`, `DEFAULT_IDLE_TIMEOUT`), e depois do encontro o jogo passa só pelo canal de dados. Sem ping, a sinalização de todos caía uns 10 min depois da última entrada, mesmo com a mesa em jogo, e quem chegasse ou recarregasse ficava esperando um Mestre que já não estava no nó. Na mesa do convite (`wake`), depois do `registered`, o cliente manda `{type: "ping"}` a cada 4 min (`VTT_PING_INTERVAL_MS`); o nó responde `pong` e renova o prazo. O ping sai direto no socket e leva só o tipo; a lista fechada do que o transporte pode mandar (`offer`, `answer`, `ice`) não muda.
- **Sinalização que cai com a mesa ligada:** com o ping, o nó não derruba mais por silêncio; a sinalização ainda pode cair por outro motivo (o nó reinicia, o celular troca de rede). Com um elo aberto (o do jogador com o Mestre, ou qualquer elo do Mestre), o `closed` da sinalização vira `signaling_lost`, não `error`: "Mesa ligada. O servidor de encontro caiu: quem chegar agora não consegue entrar.", sem o botão, que refaria a ligação e derrubaria quem já está jogando. Sem elo aberto, segue `error` com o botão.
- **Conexão anterior presa no nó:** quem recarrega (ou troca de Wi-Fi para 4G) enquanto o socket antigo ainda vive no nó recebe `{type: "error", error: "peer_id_in_use"}`. Com `wake`, o cliente emite `busy`, fecha o socket recusado e registra de novo a cada 10 s (`VTT_IN_USE_RETRY_MS`) dentro do prazo único de 60 s; a tela diz "Sua conexão anterior ainda está no servidor; tentando de novo…" (`in_use`). Vencido o prazo, `in_use_error`: "Sua conexão anterior ainda está no servidor. Espere alguns minutos e toque em Tentar de novo.", com o botão. Sem `wake` (flag de laboratório), nada muda: o prazo de 10 s decide.
- **Tentar de novo (só na mesa do convite):** com a rede em `error`, `unreachable`, `gm_absent` ou `in_use_error`, a tela mostra "Tentar de novo" (`data-hud-op="mesa-rede-retry"`, em `mesa-convite-rede.js`). Ele refaz a ligação inteira, com sinalização nova: o jogador refaz a entrada pelo mesmo convite, e o Mestre religa o par com a mesma chave e o mesmo link; os jogadores que já estavam voltam sozinhos pela reapresentação.
- **Textos da mesa do convite:** sem o nó, "Não deu para ligar à mesa pela internet. Confira a conexão e toque em Tentar de novo."; com `navigator.onLine === false`, "Você está sem internet. A mesa em outros celulares precisa de internet para começar.". Sem `config/signaling.json` (offline sem cache), a tela diz que a rede não ligou, nunca "usando a mesma origem (outra aba)". Ligando, a mesa do convite diz "Conectando à mesa pela rede… Na primeira vez do dia pode levar até 1 minuto.".
- **Flag de laboratório sem a marca, como antes:** tudo o que esta seção acrescenta vale só na mesa do convite (`rede`/`convite`). Com `vox.lab.mesa-rede` e um link sem `&r=1`, o resumo da conexão é o de antes (`connecting`, `waiting_peer`, `open`, `error`, `auth_failed`; sem `unreachable`, `gm_absent`, `signaling_lost`, `in_use` nem `in_use_error`), os textos são os de antes, não há prazo de 90 s pelo Mestre nem botão "Tentar de novo" da rede, o fim do reenvio do HELLO (~12 s) põe a tela em `mestre_inacessivel` na hora com o "Tentar de novo" do Fairplay, o elo que reabre não reapresenta o jogador sozinho e a sinalização não manda ping.
- **Limites:** sem reconexão da sinalização e sem `resumeToken` (fila do caminho A, PR 3): depois de `signaling_lost` ninguém novo entra até o Mestre recarregar a página, e a conexão presa no nó pode durar até 600 s; com a tela do celular apagada, o navegador pode congelar a aba e o ping; sem tela acesa (PR 4); sem TURN, cada um no próprio 4G pode não ligar (D4).

## Sessão do anfitrião (recarregar a página do Mestre)

Código: `client/js/dungeon/vtt-host-wire.js` e `VttStore.saveHostSession` / `loadHostSession` (`vtt-store.js`). Testes: `tests/mesa-anfitriao-sessao-duravel.test.js`, `tests/mesa-chave-mestre-endurecimento.test.js` e `e2e/test_mesa_f5_mestre_e2e.py`.

- **O que é guardado:** ao gerar o convite, o par de chaves da mesa e a `roomKey` vão para a linha de meta da campanha (a mesma que guarda a conta dona), no IndexedDB do aparelho. Não entram no documento da campanha nem no backup exportado. `VTT_DB_VERSION` não muda.
- **Chave em repouso e em uso:** o par do Mestre nasce com a chave privada **não extraível** (`generateVttKeypair({ extractable: false })`); a aba assina com ela, mas o JavaScript não lê o material, nem na sessão viva nem no disco. A chave privada nunca fica na linha da campanha: vai para o cofre de chaves da conta (`tableHostKeys` em `identity/key-lock.js`, banco `vox-keystore`), sob o identificador `mesa:<conta>:<mesa>`. O cofre recusa chave extraível e pedido sem conta. Apagar a campanha apaga a chave; remover a conta do aparelho (`forgetLockedAccount`) apaga as chaves de Mestre dela. A `roomKey` fica em claro na linha, como já fica no link do convite.
- **De quem é a sessão:** a linha leva o carimbo `account` da conta que gravou. `loadHostSession` só entrega a sessão quando a conta ativa é a dona da campanha **e** a do carimbo. Ler a sessão não reivindica campanha sem dono, quem reivindica uma campanha não herda a chave do Mestre anterior, e store sem conta só lê sessão gravada sem conta. `listCampaigns` e `listUnclaimedCampaigns` não devolvem `hostSession`. O isolamento segue lógico (mesma origem, mesmo perfil do navegador): impede a interface e a API de uma conta de assumirem a mesa de outra, não protege de quem controla o aparelho ou o perfil. Sessão gravada antes do carimbo não é retomada; o Mestre gera um convite novo.
- **Sem cofre, nada é gravado:** se não há cofre de chaves (store embutido sem `hostKeyVaultFn`) ou o cofre não consegue gravar (IndexedDB indisponível, conta ausente), `saveHostSession` devolve `false` e não grava a sessão; uma chave privada que esteja na linha nunca é lida. A mesa funciona na aba aberta e o aviso do convite diz que o aparelho não conseguiu guardar a chave do Mestre. Depois de recarregar, a campanha aponta um `gmRouteId` sem chave no aparelho: a sessão não é retomada e a tela avisa "A chave do Mestre desta mesa não está neste aparelho"; o Mestre gera um convite novo. O mesmo aviso vale para sessão gravada antes do carimbo e para conta restaurada em outro aparelho.
- **Conferência da chave:** antes de retomar, a chave guardada assina uma operação de prova e a assinatura é verificada pela chave pública, que tem de derivar o `routeId` da mesa. Se não conferir (linha corrompida ou trocada), a sessão não é retomada e a tela avisa: "A chave do Mestre guardada neste aparelho não confere com esta mesa". Gerar um convite novo cria outro par, e os convites antigos deixam de valer.
- **Perda da chave:** a sessão do anfitrião não entra no backup nem vai para outro aparelho. Restaurar a conta em outro lugar, ou removê-la deste, perde a autoridade de Mestre daquela mesa; a campanha continua, e um convite novo cria outra chave.
- **Retomada:** ao abrir uma campanha da conta ativa cuja chave guardada é a que o documento aponta em `gmRouteId`, a sessão recebe de volta o par, a `roomKey` e o link do convite, e o par do Mestre é religado sem clique (`resumeHostSession`). Convite emitido antes do recarregamento continua válido. Quem retoma começa na Visão Mestre, a não ser que tenha escolhido "Prévia Jogador" antes.
- **Jogador já conectado:** o Mestre que volta manda `HOST_BACK` a todos na sala; o jogador reenvia o `HELLO_SYNC` e volta a receber, sem recarregar. Vale para o transporte de mesma origem; no transporte de rede o reenvio depende do elo ser refeito (ver "Liveness" acima).
- **Um anfitrião por mesa e perfil:** o par do Mestre só abre com a trava `vox-vtt-host-<mesa>` (Web Locks). Outra aba do mesmo perfil que abrir a mesma campanha como dona não vira anfitriã: mostra "Esta mesa já está aberta como Mestre em outra aba deste aparelho" e não gera convite (gerar outro par mataria os convites da primeira). A espera pela trava é de 1,5 s, para cobrir a aba antiga ainda fechando durante o recarregamento. Sem a API de travas o app segue sem trava.
- **Aba do jogador no mesmo perfil:** `stampPlayerJoinState` grava a conta ativa na sessão do jogador. Antes, a primeira rota da mesa sem o link do convite (as abas "Mapa" e "Grimório", ou a rota espelhada de outra aba) era lida como troca de conta e derrubava o jogador.
- **Rota e carregamento:** a campanha aberta é a da rota ou nenhuma. `bootstrapDungeonPersistence` recebe o id da rota; se ele não existe neste aparelho (ou é de outra conta), nada é aberto e a tela mostra "Mesa não encontrada" com o caminho de volta (`tableRouteStatus`, em `dungeon-restore.js`). Só a rota sem id, ou com o id padrão `vila-nova`, abre a campanha mais recente. O Acampamento diz "Carregando campanhas…" até a leitura do disco, em vez de "0 campanha(s)". Testes: `tests/mesa-rota-e-carregamento-honestos.test.js`.
- **Jogador antes do primeiro estado do Mestre:** a sessão do jogador nasce sem a cena, a crônica e a iniciativa de demonstração, com `syncStatus` em `conectando`; passa a `ao_vivo` no primeiro estado recebido e a `mestre_inacessivel` quando o reenvio do `HELLO_SYNC` desiste. Em `conectando` a tela mostra "Conectando à mesa do Mestre…" (`renderVttConnection`).
- **Limites conhecidos:** campanha cujo dono nunca gerou convite não tem sessão guardada, e a Mesa sem preferência de papel ainda abre como jogador. O par de chaves do jogador continua só na memória da aba: jogador que recarrega entra com outro `routeId`. A expulsão segue com o limite descrito em `docs/specs/mesa-kit-seguranca-mvp29.md`.
