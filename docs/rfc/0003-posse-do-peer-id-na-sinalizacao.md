# RFC 0003 — Posse do `peerId` na sinalização WebRTC

**Status:** proposed — contrato com `resumeToken` implementado nos três relays; desafio assinado **pendente (decisão do mantenedor)** · **Data:** 2026-12-03 · **Relacionados:** P0-7, [THREAT-MODEL T35](../THREAT-MODEL.md), `relay/signaling.py`, `rust/vox-node/src/registry.rs` e `session.rs`, `relay/deno-signaling.js`, `client/js/webrtc-signaling-ws.js`

## 1. Problema

Na sinalização, `register` com um `peerId` já ativo sobrescrevia o registro: qualquer conexão tomava a sessão de um par vivo e passava a receber as ofertas, respostas e candidatos dirigidos a ele. Além disso, o `peer-joined` retransmitia o `address` e o `dmPub` que o cliente declarou, sem checar.

## 2. Contrato implementado

| Ponto | Regra |
|---|---|
| `registered` | traz `resumeToken` (128 bits hex, aleatório, só para a conexão que registrou). Roda a cada registro; o anterior morre. |
| `register` | campo opcional `resumeToken`. Se o `peerId` está vivo em **outra** conexão, só vale com o token vigente (comparação em tempo constante). Sem ele: `{"type":"error","error":"peer_id_in_use","peerId":…}`, o registro não muda e a conexão recusada não fica dona de nada. A mesma conexão pode registrar de novo. |
| Erro interno | o Rust responde `internal_error` (não `peer_id_in_use`) se o travamento do registro estiver envenenado. |
| `peer-joined` | `address`/`dmPub` vêm do que o relay guardou. Endereço que outro dono vivo segura sai vazio e chave nula. |
| Saída | a conexão substituída, ao fechar, não derruba a nova (Python/Rust por `handler`/`conn_id`; Deno por `socket`). |
| Cliente | guarda em memória o token do `registered` do **próprio** `peerId`, reenvia ao reconectar, esquece ao trocar de `peerId` e, ao receber `peer_id_in_use`, fecha o socket (a reconexão com espera tenta de novo). |

## 3. O que isto não resolve (P0-7 não está fechado)

1. **Ocupação por ordem de chegada.** O token do dono morre com a conexão dele. O relay avisa `peer-left` com o id a todos; quem registrar esse `peerId` antes do dono voltar passa a ocupá-lo e o dono recebe `peer_id_in_use` até o ocupante sair. Antes valia "o último registra, ganha", que deixava o dono retomar mas também permitia o sequestro.
2. **Travamento do dono sem token.** Recarregar a página, abrir segunda aba ou segundo aparelho com o mesmo `peerId` enquanto a conexão antiga está viva recebe `peer_id_in_use` e reconecta com espera. A conexão antiga cai na hora se o socket fechar limpo. Se ficar meio aberta (queda de rede sem FIN), **não há limite no relay**: Python e Rust esperam o próximo quadro sem prazo (`signaling.py` só tem prazo de handshake e de quadro iniciado; `session.rs` usa `set_read_timeout(None)`), o cliente não manda `ping`, e o Deno depende do runtime. Só o sistema operacional (keepalive de TCP) ou o proxy à frente derruba.
3. **"Aceito" não é "verificado".** O relay não prova que o `address` (Arweave) corresponde ao `dmPub` nem que o par é dono deles.
4. O token viaja em claro em `ws://` (LAN, localhost) e não expira nem é amarrado a IP.
5. Deno com mais de um isolate: `peers` e `resumeTokens` são locais; a recusa vale por isolate.

**Correção definitiva (não implementada):** desafio assinado. O relay envia um nonce e o par prova a posse da chave de identidade (a mesma de `address`/`dmPub`) assinando-o; o `peerId` passa a ser reservado a essa chave e a ocupação por chegada deixa de existir. É mudança de protocolo e de cliente, e depende de decisão do mantenedor.

## 4. Ordem de implantação (clientes antigos)

A PWA em cache só muda no corte de release (`client/sw.js`/`CACHE_NAME`). Um cliente antigo não envia nem guarda `resumeToken` e não conhece `peer_id_in_use`: ao reconectar com a conexão antiga ainda viva, fica com o socket aberto e não registrado, sem tentar de novo.

Ordem recomendada: **cliente primeiro, relay depois.** Cortar a release com o cliente novo (que envia o token e trata o erro) e só então publicar os relays com a recusa. Enquanto houver cliente antigo em cache, o relay novo causa essa janela de não registro para quem reconecta com socket antigo vivo. Alternativa não implementada (exigiria código novo no relay): aceitar `register` sem token por um período, por variável de ambiente, e desligá-la depois do corte. Decisão do mantenedor.

## 5. Testes

`relay/test_signaling_posse_peerid.py`, `rust/vox-node/tests/posse_peer_id.rs`, `tests/relay-deno-registro-conexao-viva.test.js` (Deno simulado), `tests/webrtc-signaling-resume-token.test.js` (cliente com `WebSocket` falso), guarda de classe `tests/relay-contrato-posse-peer-id.test.js`.
