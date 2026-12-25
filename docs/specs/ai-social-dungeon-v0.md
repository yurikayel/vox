# AI Social Dungeon — Mesas P2P, Cota de 2 Comunidades Favoritas e Colunas de IA (v0)

> **Status:** parcial (bloco W-DRF/guardiões e narrador continuam **demonstração de laboratório sem IA e sem rede** ([ADR-033](../adr/033-ia-so-no-rpg-local-primeiro.md)); núcleos **Mesa Soberana E1 + E2 + E3 + E4** implementados com IndexedDB, dados, fichas clicáveis, backup `.voxrpg.zip`/Obsidian/cifrado, mapa `<canvas>` 2D em 8 camadas, tokens, Camada do Mestre Zero-Spoiler, sync P2P, iniciativa, condições com decremento, névoa, desenho/régua, AoE e portas/andares) · **Referenciais VTT e E5:** [mesa-referenciais-vtt-v0.md](./mesa-referenciais-vtt-v0.md) · **Owner:** mantenedor · **Revisado:** 2026-11-20
> Relacionados: [replicacao-por-grau-v0.md](./replicacao-por-grau-v0.md), [guardioes-v0.md](./guardioes-v0.md), `client/js/community-pillar-pool.js`, `client/js/rpg-sheet-and-lore.js`, `client/js/rpg-crypto-table.js`, `client/js/rpg-maritaca-router.js`, `client/js/dungeon/dungeon-controller.js`, `client/js/dungeon/dice-engine.js`, `client/js/dungeon/vtt-schema.js`, `client/js/dungeon/vtt-scene-schema.js`, `client/js/dungeon/vtt-tactics-schema.js`, `client/js/dungeon/vtt-geometry.js`, `client/js/dungeon/vtt-tactics-geometry.js`, `client/js/dungeon/vtt-reducer.js`, `client/js/dungeon/vtt-tactics-reducer.js`, `client/js/dungeon/obsidian-bridge.js`, `client/js/dungeon/vtt-portable.js`, `client/js/dungeon/vtt-store.js`, `client/js/dungeon/vtt-sync-codec.js`, `client/js/dungeon/vtt-sync.js`, `client/js/dungeon/canvas-renderer.js`, `client/js/dungeon/canvas-tactics-layers.js`, `client/js/dungeon/canvas-input.js`, `client/js/dungeon/dungeon-persistence.js`, `client/js/dungeon/dungeon-scene-actions.js`, `client/js/dungeon/dungeon-tactics-actions.js`, `client/js/dungeon/screen-table-tactics.js`, `client/js/labs/ai-social-dungeon-lab.js`.

## 0. O que existe hoje

Posicionamento vs mesas hospedadas de referência (road map E5): **[mesa-referenciais-vtt-v0.md](./mesa-referenciais-vtt-v0.md)** · anatomia de UI: **[mesa-ui-brainstorm-v0.md](./mesa-ui-brainstorm-v0.md)**.

| Parte | Estado |
| :--- | :--- |
| As 4 telas (`#/dungeon…`, `#/labs/dungeon`) | Seção **Campanhas**, rolagem por fórmulas e fichas clicáveis funcionam de verdade neste aparelho (E1). Desde 2026-12-14 os blocos de demonstração saíram da tela de jogo: mesas de exemplo, 5 postos, slider de comunidades e detalhes W-DRF (Acampamento); crônica `@tag` de boatos e teste de gasto além do saldo (Ficha); narrador de roteiro fixo, co-mestre, cofre e inspetor de contexto (Escudo). As funções continuam nos módulos e nos testes. |
| Persistência local (`vox-vtt-db-v1`) | **De verdade (E1):** IndexedDB dedicado (`campaigns`, `snapshots`, `ops`, `blobs`) com compactação automática a cada 50 ops, medidor honesto de cota local (`storage-persistence.js`) e proteção contra limpeza solicitada na 1ª campanha. |
| Motor de dados (`dice-engine.js`) | **De verdade (E1):** parser tokenizado sem `eval`, suportando `kh/kl/dh/dl/!`, mods `+/-`, refs `@for`/`@des`/`@prof`, modos Normal/Vantagem/Desvantagem e comandos `/roll`, `/gmroll` e `/blindroll` com amostragem sem viés via `crypto.getRandomValues`. |
| Ficha CRDT clicável | **De verdade (E1):** alinhada a `attributes_lww.abilities` (`FOR`..`CAR` clicáveis), `sheet_meta.clickable_actions` e `projectCharacterPools`, gravando rolagens e deltas no log da campanha. |
| Calendário, inventário OR-Set, level-up, `.canvas`, dados 3D lazy | **De verdade (E4):** `vtt-calendar.js`, `vtt-inventory.js`, `vtt-levelup.js`, notas por pasta (`screen-notes.js`), import/export `mapas/*.canvas`, overlay `dice-3d.js` (sem WebGL obrigatório, respeita `prefers-reduced-motion`). |
| Backup portátil & Obsidian | **De verdade (E1+E4):** `.voxrpg.zip` (STORE zero deps, CRC32 + manifesto SHA-256 + pastas `fichas/`, `notas/`, `sessoes/` compatíveis com Vault Obsidian), ponte `.md`/YAML estrito (o segredo vai num bloco `> [!gm]` no fim do arquivo; `%%...%%` ainda é lido) e backup cifrado `.voxrpg.enc` via Senha Soberana (`vault/envelope.js`). |
| Narrador | **Roteiro fixo** (3 frases), sem IA. O selo na crônica diz "Roteiro". |
| Cofre de Shamir | De verdade: `sealLoreVaultSecret` / `unlockLoreVaultSecret`, abre só com o gatilho do jogo e 3 de 5 partes, com as 5 partes neste aparelho. Saiu do Escudo do Mestre; o aviso de cofre aberto ainda aparece na Mesa. |
| Commit-Reveal² entre jogadores, W-DRF, leases, DataChannels | Escritos e testados como funções puras; **não usados** (P2P entre aparelhos fica para a Entrega 2). |
| Roteador Maritaca | Só monta rota e payload; **não faz chamada de rede** e não tem tela. Usar exige as regras do ADR-033. |

## 1. Visão geral

O módulo de laboratório **AI Social Dungeon** (`#/labs/dungeon`) combina utilitários local-first para mesas de RPG P2P no Vox com sustentação comunitária de disco e clock ocioso, sem exigir servidor central nem dependências npm externas.

Os contratos normativos estão divididos em quatro módulos puros de cliente e uma tela de laboratório:

1. **`client/js/community-pillar-pool.js`**: alocação de até 2 comunidades favoritas (`MAX_FAVORITE_COMMUNITIES = 2`), escalonador *Weighted Dominant Resource Fairness* (W-DRF) entre GPU/clock e disco/banda, eleição das 5 Colunas de Sustentação priorizando nós ociosos fora da sessão ("Nó de Acampamento" do membro ausente), leases de `10000 ms` sobre `WANT`/`HAVE`, estabilidade de fila MoA e separação em dois DataChannels WebRTC (`vox-rpg-ctrl` ≤ 2048 bytes e `vox-rpg-bulk` em blocos de 64 KiB).
2. **`client/js/rpg-sheet-and-lore.js`**: ficha CRDT com `delta_ledger` comutativo e redutor determinístico com `clamp()` (detectando `INVARIANT_CONFLICT_OVERDRAFT`), grafo bilateral de lore com `@tag` de personagem (`PENDING_BILATERAL`, `BILATERAL_CANON`, `DM_NOTARIZED`, `DISPUTED_LORE`) e ranqueador híbrido RRF + vizinhança 1-hop do DAG + memória espacial por quadrado `(map_id, grid_x, grid_y)`.
3. **`client/js/rpg-crypto-table.js`**: rolagens verificáveis **Commit-Reveal²** (≤ 1 RTT) com duplo hash SHA-256 ($c_o = \mathcal{H}(s)$, $c_v = \mathcal{H}(c_o)$), recuperação anti-abort via `client/js/shamir-gf256.js` (3-de-4), amostragem sem viés modular (*Unbiased Rejection Sampling*) e cofres de lore secreta 3-de-5 (`THRESHOLD_VAULT`) desbloqueados por predicado determinístico de estado.
4. **`client/js/rpg-maritaca-router.js`**: roteador híbrido de custo/qualidade entre SLM local (`TIER_0_LOCAL`, R$ 0,00) e API BYOK **Maritaca AI** (`TIER_1_BUDGET_CLOUD` com `sabiazinho-4` / `S5` e `TIER_2_CLIMAX_CLOUD` com `sabia-3`, suportando sufixo `-br-sp` com multiplicador `1.3×` para residência nacional), além de validador estrito para JSON plano XGrammar (`mechanical_reasoning` em 1ª posição).

---

## 2. Alocação de 2 Comunidades Favoritas & W-DRF (`community-pillar-pool.js`)

- Cada usuário pode marcar **no máximo 2 comunidades favoritas** (`MAX_FAVORITE_COMMUNITIES = 2`) com pesos percentuais $w_1 + w_2 \le 100\%$ aplicados sobre o teto de disco de `supporter-mode.js` (`clampDiskMb` e `dailyCapForDisk`).
- O escalonador **W-DRF** calcula, para cada comunidade favorita $c$, o uso normalizado de computação ($u_{\text{gpu},c}$) e de armazenamento/I/O ($u_{\text{io},c}$), determinando a fatia dominante ponderada:

$$S_c = \frac{\max(u_{\text{gpu}, c},\; u_{\text{io}, c})}{w_c / 100}$$

- A próxima tarefa (inferência de coluna SLM ou sincronização RAG) vai para a comunidade com menor $S_c$, evitando que sincronizações pesadas de uma comunidade esfomeiem uma sessão ao vivo da outra.
- **Guardas de elegibilidade do nó (`isPillarNodeEligible`):** exige Wi-Fi ativo, bateria carregando ou ≥ 50%, ausência de `deviceLost` WebGPU, ausência de `thermalThrottle` e duty-cycle abaixo do teto (`maxDutyCyclePct = 25%`).
- **Eleição das 5 Colunas (`assignPillarLeases`):**
  - `STAGE1_JUDGE_RULES` (Peer 1 — validação de regras e diffs JSON)
  - `STAGE1_LORE_RAG` (Peer 2 — índice híbrido RRF e memória espacial)
  - `STAGE1_NPC_ACTOR` (Peer 3 — reação tática de NPC sob visão parcial)
  - `STAGE1_ACT_DIRECTOR` (Peer 4 — ritmo narrativo / *Abstract Acts*)
  - `STAGE2_LEAD_NARRATOR` (Peer 5 — síntese final no nó de maior capacidade; ter chave de serviço externo **não** dá prioridade, ADR-033)
- **Prioridade ao "Nó de Acampamento":** membros ociosos que favoritaram a comunidade e estão fora da mesa ativa (`isIdleCampfireNode: true`, ex.: jogador que faltou à sessão com o PC na tomada) têm precedência para assumir as colunas do Estágio 1, poupando bateria dos jogadores ativos.
- **Failover `< 1 RTT` e Recibo do Acampamento:** `reassignFailedPillarLease` substitui imediatamente leases de nós que perdem GPU/rede usando backups elegíveis, enquanto `issueCampfireContributionReceipt` audita turnos, chunks RAG e tempo de GPU cedidos pelo membro ausente.
- **Estabilidade de fila MoA (`checkMoaQueueStability`):** verifica $((k + 1)M + 1)\lambda < 1/\alpha$ (com $M = 1$ camada propositora, $k \le 4$ colunas e timeout `STAGE1_TIMEOUT_MS = 1400`).

---

## 3. Ficha CRDT, Lore DAG Bilateral & RAG Híbrido (`rpg-sheet-and-lore.js`)

- Recursos consumíveis (`hp_current`, `hp_temp`, `currency_gp`, `spell_slot_l1..l3`, `xp`) nunca sofrem sobrescrita absoluta concorrente: cada mudança anexa uma operação assinada ao `delta_ledger` ordenada deterministicamente por `(lamport_clock, op_id)`:

$$V_{\text{effective}}(t) = \text{clamp}\Big(V_{\text{base}} + \sum_{k=1}^{t} \Delta_k,\; B_{\text{min}},\; B_{\text{max}}\Big)$$

- O `op_id` gerado é aleatório (`crypto.randomUUID()`), nunca derivado do tamanho do ledger ou da hora: dois jogadores no mesmo instante geravam o mesmo id e a junção dos ledgers descartava uma jogada como repetida. A idempotência vale para a **mesma** operação reenviada.
- Na demonstração, cada pessoa tem uma atestação por card de lore: confirmar de novo ou passar a contestar troca a anterior, sem somar testemunha.
- Se mutações concorrentes offline levarem a soma não truncada abaixo de $B_{\text{min}}$, as operações permanecem auditáveis no ledger e `overdraftConflicts` sinaliza `INVARIANT_CONFLICT_OVERDRAFT`.
- Menções `@char_id` em diários criam arestas inicialmente em `PENDING_BILATERAL`, transitando por atestação assinada para `BILATERAL_CANON` (`ACCEPT_CANON`), `DM_NOTARIZED` (`DM_NOTARIZE`) ou `DISPUTED_LORE` (`DISPUTE_CLAIM` com `dispute_fork_event_id`).
- **Ponte `TurnResolution → Sheet` e Empacotador 4-Tiers:** `applyTurnResolutionToSheet` grava mutações de `state_mutations` no `delta_ledger`, sincroniza condições e aplica `spatial_updates`; `packFourTierTurnContext` empacota o orçamento de 3.000 tokens combinando filtro Zero-Spoiler (Tier 1), memória espacial `(map_id, grid_x, grid_y)` (Tier 2), projeção `clamp()` da ficha (Tier 3) e fatos canônicos vs boatos `DISPUTED_LORE` (Tier 4).
- O ranqueamento de contexto filtra primeiro por `allowedPubkey` (Zero-Spoiler) e calcula:

$$\text{Score}_{\text{Vox}}(d) = \frac{1}{60 + \text{rank}_{\text{BM25}}(d)} + \frac{1}{60 + \text{rank}_{\text{vec}}(d)} + \gamma_{\text{graph}} \cdot \mathbb{I}(d \in \mathcal{N}_1) \cdot \tau(d)$$

onde $\tau(\text{BILATERAL\_CANON}) = \tau(\text{DM\_NOTARIZED}) = 1.0$, $\tau(\text{DISPUTED\_LORE}) = 0.5$ e $\tau(\text{PENDING\_BILATERAL}) = 0.35$.

---

## 4. Dados Commit-Reveal² & Cofres Shamir (`rpg-crypto-table.js`)

- Cada slot pré-comprometido gera $c_o = \text{SHA-256}(s)$ e $c_v = \text{SHA-256}(c_o)$, fatiando $s$ via `shamir-gf256.js` (padrão 3-de-4). Se um jogador cair ao ver uma rolagem desfavorável, o quórum reconstrói $s$ e valida $\text{SHA-256}(s) = c_o$.
- O digest final $\Omega_o = \text{SHA-256}(s_1 \parallel \dots \parallel s_n)$ é convertido para o dado solicitado (`d4`, `d6`, `d8`, `d10`, `d12`, `d20`, `d100`) por *Unbiased Rejection Sampling* em janelas de 32 bits, descartando valores $\ge \lfloor 2^{32} / D \rfloor \times D$.
- Cofres de lore (`THRESHOLD_VAULT`) exigem simultaneamente satisfação de um predicado determinístico de estado (`mapId`, `gridX`, `gridY`, `minRollTotal`, `requiredFlag`) e quórum Shamir (padrão 3-de-5) para reconstrução do segredo.
- **Particionamento epistêmico de prompts:** `buildBlindedPillarPrompt` cega o contexto enviado a cada Coluna de Sustentação para evitar que inspeção local de DevTools vaze segredos fora do papel atribuído.

---

## 5. Roteador Maritaca AI & Contratos JSON (`rpg-maritaca-router.js`)

- Calcula $C_{\text{turn}} \in [0, 1]$ e seleciona:
  - `TIER_0_LOCAL` ($C_{\text{turn}} < 0.35$ ou sem chave BYOK): SLM local a R$ 0,00.
  - `TIER_1_BUDGET_CLOUD` ($0.35 \le C_{\text{turn}} < 0.75$): `sabiazinho-4` (R$ 1,00 / R$ 4,00 por 1M) ou `S5`.
  - `TIER_2_CLIMAX_CLOUD` ($C_{\text{turn}} \ge 0.75$): `sabia-3` (R$ 5,00 / R$ 10,00 por 1M).
  - Residência nacional `-br-sp`: adiciona sufixo `-br-sp` e aplica multiplicador `1.3×`.
- **Fan-In MoA, Co-Mestre Silencioso e Adaptador HTTP:** `aggregateMoaStage1Proposals` consolida propostas paralelas em até `1400 ms` aceitando degradação graciosa ($k-1$); `buildOverhearingCoDmSuggestion` extrai cartões laterais silenciosos de regras/atmosfera (*Overhearing Agents* + *CALYPSO*); `buildInferenceHttpRequest` prepara o payload JSON Schema compatível com daemon local `127.0.0.1:11434` e API Maritaca AI.

### Os 3 JSON Schemas canônicos

#### 5.1. `VoxCRDTCharacterSheet`

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://vox.local/schemas/crdt-character-sheet.v1.json",
  "title": "VoxCRDTCharacterSheet",
  "type": "object",
  "required": [
    "schema_version",
    "character_id",
    "campaign_id",
    "owner_pubkey_p256",
    "attributes_lww",
    "pools_base",
    "delta_ledger",
    "inventory_orset",
    "spatial_state"
  ],
  "properties": {
    "schema_version": { "type": "string", "const": "1.0.0" },
    "character_id": { "type": "string" },
    "campaign_id": { "type": "string" },
    "owner_pubkey_p256": { "type": "string" },
    "attributes_lww": { "type": "object" },
    "pools_base": { "type": "object" },
    "delta_ledger": { "type": "array" },
    "inventory_orset": { "type": "object" },
    "spatial_state": { "type": "object" }
  }
}
```

#### 5.2. `VoxLoreDAGNode`

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://vox.local/schemas/cross-tagged-lore-event.v1.json",
  "title": "VoxLoreDAGNode",
  "type": "object",
  "required": [
    "event_id",
    "campaign_id",
    "session_number",
    "turn_serial",
    "parent_event_ids",
    "timestamp_ms",
    "author_char_id",
    "author_pubkey_p256",
    "visibility",
    "content_body",
    "spatial_anchor",
    "cross_character_edges",
    "author_ecdsa_sig"
  ],
  "properties": {
    "event_id": { "type": "string" },
    "campaign_id": { "type": "string" },
    "session_number": { "type": "integer" },
    "turn_serial": { "type": "integer" },
    "parent_event_ids": { "type": "array" },
    "timestamp_ms": { "type": "integer" },
    "author_char_id": { "type": "string" },
    "author_pubkey_p256": { "type": "string" },
    "visibility": { "type": "object" },
    "content_body": { "type": "string" },
    "spatial_anchor": { "type": "object" },
    "cross_character_edges": { "type": "array" },
    "author_ecdsa_sig": { "type": "string" }
  }
}
```

#### 5.3. `VoxAIDMTurnResolution`

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://vox.local/schemas/ai-dm-turn-resolution.v1.json",
  "title": "VoxAIDMTurnResolution",
  "type": "object",
  "required": [
    "mechanical_reasoning",
    "action_legality",
    "rejection_explanation_ptbr",
    "dice_check_request",
    "state_mutations",
    "spatial_updates",
    "lore_tags_emitted",
    "whisper_handout",
    "narrative_prose_ptbr",
    "turn_control"
  ],
  "properties": {
    "mechanical_reasoning": { "type": "string", "maxLength": 280 },
    "action_legality": {
      "type": "string",
      "enum": ["LEGAL_RESOLVED", "REQUIRES_DICE_ROLL", "REJECTED_RULE_VIOLATION", "REJECTED_THEME_VIOLATION"]
    },
    "rejection_explanation_ptbr": { "type": ["string", "null"] },
    "dice_check_request": { "type": ["object", "null"] },
    "state_mutations": { "type": "array" },
    "spatial_updates": { "type": "array" },
    "lore_tags_emitted": { "type": "array" },
    "whisper_handout": { "type": ["object", "null"] },
    "narrative_prose_ptbr": { "type": "string" },
    "turn_control": {
      "type": "string",
      "enum": ["AWAIT_PLAYER_INPUT", "AWAIT_COMMIT_REVEAL_ROLL", "ADVANCE_INITIATIVE_TURN", "COMBAT_ENDED"]
    }
  }
}
```

---

## 6. Interface Segregada — Círculo Mágico e 4 Telas (`client/js/dungeon/*`)

Para separar visualmente ficção colaborativa P2P de debates e votações cívicas da Ágora, as rotas `#/dungeon*` (e `#/labs/dungeon`) montam a moldura isolada `.dungeon-sanctum` direto em `#app-root`, ocultando a barra lateral de feeds e exibindo barra fixa de retorno (`← Sair da Mesa · Voltar ao Vox`) + selo `MODO FICÇÃO · MESA DE RPG P2P (ISOLADO DO FEED CÍVICO)`.

| Tela | Rota | Foco Visual & Baixa Carga Cognitiva |
| :--- | :--- | :--- |
| **1. Acampamento** | `#/dungeon` | Campanhas deste aparelho (criar, abrir, excluir, backup), notas, grupo e fogueira SVG offline com o atalho para a Mesa. O atalho "Entrar na Mesa" só aparece com campanha aberta e leva à mesa dela; sem campanha, o botão principal é "Criar Campanha". |
| **2. A Mesa de Jogo** | `#/dungeon/mesa/:id` | Vinheta da Cripta SVG, crônica epigráfica, bandeja D20 (sorteio local; Commit-Reveal² fica para mesa com outros aparelhos), chips de ação rápida e grade tática 5×5 interativa. |
| **3. Grimório da Ficha** | `#/dungeon/ficha/:charId` | Emblema SVG local, medidores CRDT (`clamp` anti-overdraft), mochila rápida, histórico e notas públicas. |
| **4. Escudo do Mestre** | `#/dungeon/mestre/:id` | Aviso de que o escudo fica neste aparelho, primeira mesa, convite, relógio, salvaguardas, rolagens do Mestre, notas e segredos do Mestre. |

Todos os ícones e ilustrações vetoriais residem offline em `client/js/dungeon/rpg-illustrations.js`, sem dependências de CDNs externas ou telemetria de rede.

---

## 7. Mesa Soberana — Entrega 1 (Núcleo Local-First)

A Entrega 1 acrescenta 7 módulos lazy-loaded em `client/js/dungeon/` (fora do precache cívico — zero bytes adicionados ao shell):

- **`dice-engine.js`**: parser tokenizado de fórmulas (`2d20kh1+@for+@prof`, `4d6dl1`, `1d6!`, `/roll`, `/gmroll`, `/blindroll`, rótulos `#`) e modos `normal`/`advantage`/`disadvantage`, usando `sampleUnbiasedDieFromDigest` + `crypto.getRandomValues`.
- **`vtt-schema.js` e `vtt-reducer.js`**: contratos `CampaignDoc`, `DiceRollEntry`, `NoteDoc`, `VttOp`, extensão opcional `sheet_meta.clickable_actions` sobre `VoxCRDTCharacterSheet`, redutor puro idempotente por `(lamport, opId)` e projeção Zero-Spoiler (`projectStateForPlayer`).
- **`obsidian-bridge.js`**: conversão bidirecional de fichas e notas `.md` com frontmatter YAML estrito (sem `eval`), separação de segredos do Mestre (`%%...%%` e `> [!gm]`; na dúvida sobre que sinal fecha qual, do primeiro `%%` ao fim fica com o Mestre; o detector é `splitGmSecrets`, de `dungeon-form-values.js`), segredo exportado num bloco `> [!gm]` no fim com `segredo: bloco` no cabeçalho, `visibilidade` da nota no cabeçalho (só `shared` volta para a mesa; sem ela, só o Mestre vê), `.canvas` importado só para o Mestre com o segredo dos cartões separado, extração de `[[wikilinks]]` e exportação da crônica em Markdown.
- **`vtt-portable.js`**: empacotamento `.voxrpg.zip` (ZIP método STORE sem dependências npm, validação CRC32 + `manifest.json` SHA-256 + proteção contra path traversal e limites de tamanho) em layout compatível com Vault Obsidian, além de backup cifrado opcional `.voxrpg.enc` via Senha Soberana (`client/js/vault/envelope.js`).
- **`vtt-store.js` e `dungeon-persistence.js`**: banco IndexedDB dedicado (`vox-vtt-db-v1`) com backend em memória injetável para testes, fila serializada por campanha (anti-race), compactação de `ops` para `snapshots` a cada 50 operações, deduplicação de `blobs` por SHA-256 e medidor honesto de cota local (sem prometer nuvem ilimitada).

---

## 8. Mesa Soberana — Entrega 2 (Mapa 2D, Tokens, Camada do Mestre & Sync P2P)

A Entrega 2 acrescenta 7 módulos lazy-loaded em `client/js/dungeon/` (ainda **0 bytes** no precache cívico):

- **`vtt-scene-schema.js` e `vtt-geometry.js`**: contratos de `SceneDoc`, `FloorDoc` e `TokenDoc` (`layer: "player"|"gm"`, `hpVisible: "exact"|"bar"|"status"`), câmera pan/zoom com âncora fixa, grade quadrada e hexagonal (`odd-r`), cálculo de distâncias (`5e`, `5e-alt`, euclidiana e hex) e `hitTestTokens` fail-closed.
- **`canvas-renderer.js` e `canvas-input.js`**: renderização `<canvas>` 2D sob demanda (0% CPU em repouso), suporte desktop + touch mobile (`touch-action: none`, pan, arraste com snap na grade, pinça de 2 dedos e zoom na roda do mouse) e exibição translúcida da Camada do Mestre apenas para o papel `gm`.
- **`vtt-sync-codec.js` e `vtt-sync.js`**: convites com `roomKey` no fragmento `#k=`, assinatura ECDSA P-256 (`INV-7`) com vinculação `actor === routeId(pubKeyJwk)`, autorização por papel no redutor (`isAuthorizedVttOp`), projeção Zero-Spoiler antes da serialização (`SNAPSHOT_FILTERED` e `COMMIT_OP`) e transferência de mapas/avatares em chunks de 16 KiB (`WANT_BLOB`/`BLOB_CHUNK`) com conferência SHA-256 e bloqueio de blobs ocultos.
- **`dungeon-scene-actions.js`**: fachada conectando upload deduplicado de mapas, criação/movimentação/revelação de tokens, alternância de grade e ativação do par GM local via `BroadcastChannel`.

---

## 9. Mesa Soberana — Entrega 3 (Tático & Combate)

A Entrega 3 acrescenta 6 módulos lazy-loaded em `client/js/dungeon/` (ainda **0 bytes** no precache cívico):

- **`vtt-tactics-schema.js` e `vtt-tactics-geometry.js`**: catálogo de 12 condições (`CONDITION_CATALOG`) com duração em rodadas, contratos de portas (`closed`/`open`/`locked`/`secret`), desenhos livres (simplificados via Ramer-Douglas-Peucker `simplifyPolyline`), 4 gabaritos de Área de Efeito (`circle`, `cone`, `cube`, `line`) com `tokensInsideAoe`, `hitTestDoors` fail-closed e `isPointRevealedByFog`.
- **`vtt-tactics-reducer.js`**: operações táticas de iniciativa (ordenando por rolagem, ocultando combatentes da Camada GM e decrementando `durationRounds` ao passar o turno), névoa de guerra manual, desenhos, AoE, portas (jogador só alterna `closed`/`open`; GM destranca e revela `secret`) e andares (`elevation_z`, preservando PV/condições ao mover tokens entre pisos).
- **`canvas-tactics-layers.js`**: renderização das 8 camadas no `<canvas>` 2D (desenhos, AoE com realce nos alvos atingidos, portas codificadas por cor, badges de condições nos tokens, névoa `evenodd` opaca p/ jogadores e 48% p/ GM, e régua de distância em células/metros).
- **`dungeon-tactics-actions.js` e `screen-table-tactics.js`**: barra tática de ferramentas, seletor de andares, painel de iniciativa Zero-Spoiler e botões rápidos de condições integrados à Tela 2.
- **Dano, cura e condições do token (`dungeon-tactics-actions.js`, `token-ficha.js`, `screen-table-panels.js`):** o Mestre digita quanto de Vida e aperta "Aplicar dano" ou "Curar" no token selecionado; os PV param em 0 e no máximo, e valor vazio, zero ou negativo não muda nada. Token ligado a uma ficha muda os PV da ficha (`SHEET_DELTA`), que é o número que o mapa mostra. As condições são uma lista só: se a ficha ligada tem a lista do sistema (hoje a 5e), marcar no token grava na ficha (`system_choices.conditions`) e o mapa desenha o que a ficha tem; o token guarda só as condições que o sistema não lista. Condição marcada pelo painel fica até alguém tirar (sem `durationRounds`); o decremento por turno só vale para condição gravada com duração. O `SHEET_DELTA` do Mestre leva a diferença entre os PV finais e a soma do `delta_ledger` ainda não presa nos limites (`projectCharacterPools().raw`), para a ficha ficar com o número do aviso mesmo quando o histórico passou do máximo ou de 0.
- **Ficha gravada por cima (`sheetAfterUpsert`, em `vtt-sheet-auth.js`):** o `SHEET_UPSERT` do jogador junta ao `delta_ledger` enviado as entradas que a ficha atual já tem (por `op_id`), e todo `SHEET_UPSERT` mantém as condições da lista do sistema da ficha atual, que só `SHEET_CONDITION_SET` muda. Assim o dano, a cura e a condição do Mestre não somem quando o celular do dono grava a ficha inteira a partir de uma cópia anterior, chegue a op do Mestre antes ou depois. O `SHEET_UPSERT` do Mestre continua substituindo o histórico (a importação do Obsidian regrava os PV de propósito).
- **Delta de token ligado a ficha alheia (`vtt-sync-filter.js`, `vtt-sheet-projection.js`):** o `TOKEN_UPSERT` que vai a um jogador que não é dono da ficha ligada leva o PV e as condições da ficha (`foreignSheetTokenView`), a mesma projeção do snapshot (`withForeignSheetOnToken`). O token cru do Mestre não guarda cópia delas, então mudar só a cor do token, ou pôr no mapa o token de uma ficha que já tem condição, não apaga a condição nem volta os PV na tela dos outros jogadores até o próximo snapshot. O dono recebe o token sem a cópia e lê a própria ficha.
