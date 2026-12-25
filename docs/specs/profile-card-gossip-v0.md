# PROFILE_CARD gossip v0

> **Status:** implementada (ver ADR-003) · **Owner:** mantenedor · **Revisado:** 2026-10-24

**Tipo:** `profile-card` · **Id:** `pc_${routeId}` · **TTL:** 30 dias desde `editedAt` ou `ts`

## Schema (campos assinados)

| Campo | Obrigatório | Notas |
|-------|-------------|--------|
| `id` | sim | `pc_${routeId}` |
| `type` | sim | `"profile-card"` |
| `routeId` | sim | `vx_*`, igual a `author` |
| `displayName` | não | string ≤ 80 |
| `avatarUrl` | não | URL https ou vazio |
| `bio` | não | string ≤ 280 |
| `discoverable` | sim | boolean |
| `ts` | sim | ms (via signPayload) |
| `editedAt` | recomendado | ms da última publicação |
| `author` | sim | routeId do signatário |
| `pubKey` | sim | JWK público |
| `sig` | sim | ECDSA |

Revogação: `GOSSIP_UPDATE` com mesmo `id`, `discoverable: false`, `editedAt` maior. Opcional `GOSSIP_DELETE` tombstone no mesmo `id`.

`editedAt` é sempre maior que o do último cartão ou retirada da conta, mesmo que o relógio do aparelho tenha sido atrasado. A retirada vai com nome, foto e bio vazios.

## Servidor de memória

A entrada em `profiles` é `{ routeId, editedAt, signedCard, … }`, com `editedAt` igual ao do `signedCard`. Regras de `relay/central_memory.py`, que qualquer outro servidor precisa seguir:

1. Entrada sem `signedCard` válido na forma (mesmo `routeId`, `type`, `sig`, `editedAt`) nunca substitui uma com ele.
2. Entre assinadas, vale o `editedAt` de dentro do `signedCard`; o menor perde. Mesma `sig` não muda nada.
3. Na mesma data, vale a retirada (`discoverable: false`).
4. A retirada só cede a uma entrada cujo `editedAt` do topo é igual ao assinado. Aplicativos até a v7.180 não mandam a data no topo e por isso não repõem o cartão de quem saiu.
5. `editedAt` mais de 366 dias à frente do servidor é recusado. Também é recusada a entrada cujo `routeId` do topo não é o da conta (`author`), porque o aparelho procura a própria entrada por ele. Uma entrada assim que já esteja guardada não segura a nova.
6. O servidor grava `receivedAt` (hora de chegada) e usa o maior entre ele e a data para responder a `since`: retirada assinada sem conexão chega com data antiga.

O servidor confere só a forma. Quem confere a assinatura é o aparelho que lê. Se a resposta traz para a própria conta uma entrada com assinatura inválida, o aparelho assina de novo com data maior (o cartão, ou a retirada de quem saiu) e a envia na sincronização seguinte.

O aparelho guarda as retiradas que conhece (`vox-search-exits-v1`) e manda a da conta ativa em toda sincronização enquanto a conta está fora da busca. Ela conta como entregue quando uma resposta completa do servidor a traz de volta com assinatura válida. A retirada recebida para uma conta do aparelho que não está ativa desliga a opção quando a conta é ativada, antes de qualquer publicação. Ao conectar com um par, quem saiu manda a retirada, e não o cartão.

## Wire

- Novo: `GOSSIP` com item profile-card.
- Atualização: `GOSSIP_UPDATE`.
- Retirada: `GOSSIP_UPDATE` (discoverable false) ou `GOSSIP_DELETE`.

## Testes (T1–T6)

| ID | Cenário | Esperado |
|----|---------|----------|
| T1 | Card válido assinado, discoverable true | `profile-directory` atualizado; índice `#/people` inclui `mesh-card` |
| T2 | `editedAt` > 30d atrás | Ignorado / removido do diretório |
| T3 | `author` ≠ `routeId` | Rejeitado |
| T4 | Assinatura inválida | Rejeitado |
| T5 | UPDATE discoverable false | Card removido do diretório |
| T5b | Retirada sem conexão | Pendente; reenviada; confirmada só quando o servidor a devolve |
| T5c | Cartão antigo depois da retirada, inclusive após recarregar | Ignorado |
| T5d | Quem saiu tem posts | Some da busca; os posts continuam no feed |
| T6 | GOSSIP profile-card | `onGossipPost` **não** disparado |

Implementação: `tests/profile-card.test.js`, `tests/peers-profile-card.test.js`, `tests/sair-da-busca.test.js`, `relay/test_central_memory_saida_da_busca.py`.
