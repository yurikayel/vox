# Política 13+ com responsável 18+ vinculado — desenho 

> **Status:** rascunho (spec de produto e engenharia; implementação parcial, desligada por padrão) · **Owner:** mantenedor · **Revisado:** 2026-12-04. **Não é parecer jurídico.** Nada aqui afirma conformidade com lei alguma. Os pontos que dependem de advogado estão em §12.
> **Decisão do mantenedor (04/12/2026):** aceitar logins de 13+ desde que exista conta 18+ de responsável vinculada.
> **Relacionados no repo:** ADR-020 (piloto só 18+), `docs/specs/padroes-idade-sem-coleta-rev23.md` (rascunho anterior; esta spec o substitui no que diverge), `client/js/age-gate.js`, `docs/legal/COMPLIANCE-BR.md`.

## 0. Resumo e posição sobre o bloqueio do REV-23

O REV-23 dizia "zero código de menor antes do parecer (REV-12)". A decisão de 04/12 muda a política, mas **não** resolve a parte jurídica. Por isso a Etapa 2 entrega o código **desligado por padrão** (constante de build `MINORS_ENABLED = false`). Com ela desligada o app se comporta exatamente como o ADR-020 (só 18+). Ligar é uma linha, a ser dada só depois do parecer. Se o mantenedor quiser ligar já, é decisão dele e fica registrada no PR.

## 1. Princípios

1. **Sem coleta nova.** Não se coleta data de nascimento, documento, CPF, e-mail do responsável nem selfie. Guarda-se só a **faixa** autodeclarada e o vínculo assinado.
2. **A faixa nunca sai do aparelho** em cartão de perfil, post, DM, quadro de sinalização ou chamada ao relay. O vínculo só circula entre menor e responsável, por código/QR, e depois fica guardado localmente nos dois lados.
3. **Falha fechada.** Registro ausente, corrompido ou fora do enum = sem acesso à escrita.
4. **Proteção por padrão, não vigilância.** O responsável autoriza e revoga; não lê conteúdo.
5. **Honestidade.** Autodeclaração + vínculo de chave **não provam** idade nem parentesco (§11). A tela não promete isso.

## 2. Faixas e estados

Faixa autodeclarada (enum fechado): `"18+"`, `"13-17"`. Quem declara menos de 13 não entra (tela de recusa; nada é gravado além do bloqueio do formulário na sessão).

Estados de uma conta `13-17`:

| Estado | Condição | O que pode |
|---|---|---|
| `sem_responsavel` | faixa 13-17, nenhum vínculo válido | **Só leitura.** Sem postar, comentar, DM, mesas, Pix, Feira. Vê a tela "peça a um responsável". |
| `pendente` | pedido gerado, aguardando resposta | igual a `sem_responsavel`, com o código do pedido visível |
| `vinculado` | vínculo assinado válido, não expirado, não revogado | acesso com restrições da §5 |
| `expirado` | `expiresAt` vencido | volta a `sem_responsavel` (renovar pelo mesmo fluxo) |
| `revogado` | responsável revogou (aviso recebido ou conferido) | volta a `sem_responsavel` |
| `relogio_atrasado` | há vínculo, mas a data do aparelho está atrás do piso do relógio (§17) | só leitura até o relógio ser acertado ou o vínculo renovado |

## 3. Fluxo de cadastro

No passo **Pacto de convivência** ("Entrar na roda"), o checkbox único de 18+ vira uma escolha obrigatória de duas opções (só com `MINORS_ENABLED`):

- "Tenho 18 anos ou mais" → fluxo atual.
- "Tenho de 13 a 17 anos" → aceita o pacto, a faixa `13-17` é gravada, o estado nasce `sem_responsavel` e a tela mostra o passo de vínculo (§4). Os botões de escrita ficam bloqueados até `vinculado`.

Texto do pacto passa a dizer que menores só usam com responsável vinculado e que há recursos desligados para eles (§5). Quem já aceitou como 18+ não é perguntado de novo.

## 4. Vincular o responsável sem servidor de contas

Objeto `guardian_age_link` (assinatura `sigv: 2`, mesma serialização canônica do resto do app), assinado pela **chave do responsável**:

```
{ type:"guardian_age_link", version:1, minorRouteId, guardianRouteId,
  issuedAt, expiresAt, nonce, pubKey, sig }
```

Passos:

1. **Pedido (aparelho do menor):** gera `nonce` aleatório de 16 bytes e mostra um **código de pedido** (texto copiável e QR) com `{ minorRouteId, nonce, createdAt }`. Nada civil.
2. **Aprovação (aparelho do responsável):** o responsável precisa ter conta com faixa `18+`. Lê/cola o pedido, vê na tela o nome de exibição e o id curto da conta do menor, confirma "assumo a responsabilidade por esta conta" e o app assina o vínculo. Mostra o **código de resposta** (texto/QR). O responsável guarda localmente a lista de contas vinculadas.
3. **Verificação (aparelho do menor):** cola/lê a resposta. Aceita só se: tipo/versão/sigv corretos; `minorRouteId` = conta local; `guardianRouteId` ≠ conta do menor; `guardianRouteId` bate com a `pubKey`; assinatura válida; `nonce` = o do pedido ativo; `expiresAt` no futuro (máx. 90 dias) e `consent` com a versão do texto de consentimento do responsável; o `guardianRouteId` não é ele mesmo um menor conhecido neste aparelho. Aprovado, grava o vínculo e vai a `vinculado`.
4. **Renovação:** o mesmo fluxo antes de vencer; vínculo novo substitui o antigo.
5. **Revogação:** (a) pelo responsável: gera um **aviso de revogação** assinado (`guardian_age_revoke`, mesmo `nonce`), que o menor cola (ou recebe por DM entre os dois); (b) pelo menor: "Desvincular" apaga o vínculo local e volta a `sem_responsavel`. A revogação do responsável **só tem efeito no aparelho do menor quando ele a recebe** — sem servidor não há como forçar (§11). Mitigação: a validade curta (90 dias) e o aviso de "vínculo vence em X dias".
6. **Recuperação:**
   - menor perdeu o aparelho/limpou o navegador: restaura a conta pelo backup normal; o vínculo vai **dentro do backup** (cifrado com o resto). Sem backup, é conta nova → novo pedido.
   - responsável perdeu a chave: o menor, ainda `vinculado`, continua até o vencimento; para renovar precisa de um responsável com chave. Quem recuperar a conta do responsável pela frase de recuperação pode renovar.
   - **Troca de responsável:** novo vínculo substitui; o antigo é considerado revogado no aparelho do menor.

## 5. O que o responsável vê e controla

**Pode:** aprovar, renovar e revogar o vínculo; ver a lista de contas vinculadas (nome de exibição, id curto, vence em); receber um aviso quando o menor desvincula.

**Não pode e o app não faz:** ler DMs (cifradas ponta a ponta; o responsável não tem a chave); ver posts do menor além do que é público; ver lista de contatos, localização ou histórico de uso; receber cópia das mensagens. Isso é deliberado: vigilância de DM cifrada exigiria quebrar a cifra ou duplicar chaves, e criaria um canal de abuso (responsável abusivo). O responsável **não é moderador do conteúdo**; denúncias seguem o fluxo normal.

## 6. Restrições para contas `13-17` (estado `vinculado`)

| Área | Regra | Motivo |
|---|---|---|
| DMs | só de contatos já conhecidos/aprovados pelo menor; de desconhecido, descarte local silencioso sem recibo | contato indesejado |
| Remetente de DM | só vale envelope com remetente provado (v2 assinado). Envelope v1 antigo, em que o remetente é só declarado, é descartado na entrada sem gravar, reter nem avisar, e mensagem "não verificada" já guardada não aparece. Vale para a conta 13-17 em qualquer estado e para a conta do responsável com vínculo (`requiresSenderProof`, `client/js/dm-envelope-ledger.js`). A conta adulta comum mantém a janela de compatibilidade do v1 | adulto se passar por um contato (o responsável, o adolescente) dentro da conversa verdadeira |
| Mesas públicas / comunidades abertas | entrar só por convite direto; sem descoberta pública | exposição |
| Feira/ofertas | desligada (nem criar nem ver localização) | comércio e localização |
| Pix (cadastrar chave, gerar BR Code, Zap) | desligado | o app do banco mostra nome civil e parte do CPF do recebedor |
| Conteúdo marcado 18+ | oculto, sem opção de "mostrar mesmo assim" | proteção |
| Descoberta na rede local | padrão "invisível" | exposição |
| IP em WebRTC | preferir relay quando houver TURN; sem TURN, aviso honesto (não simular proteção) | privacidade de IP (fora do escopo da Etapa 2) |

Em `sem_responsavel`, `pendente`, `expirado`, `revogado`: só leitura (tudo acima fica bloqueado, mais postar/comentar/mesas).

## 7. Efeito em identidade, peerId, backup e relay

- **Identidade e routeId:** inalterados. O vínculo é um objeto **ao lado** da conta, não parte da chave nem do routeId. Nada muda no formato de chave, assinatura ou `PROFILE_CARD`.
- **peerId/WebRTC:** sem mudança. A faixa não entra em registro de sinalização.
- **Backup/restauração:** o registro de faixa+vínculo entra no pacote de backup da conta (cifrado como o resto). Restaurar um backup de menor traz o vínculo; se expirou, cai em `expirado`. Backup não pode **subir** a faixa (um `13-17` não vira `18+` ao restaurar).
- **Relay/servidor:** não recebe faixa, vínculo nem aviso de revogação em lugar algum. Relay e o PWA não ganham campo novo. (Mudança em `relay/`, `identity/`, `sw.js` está fora da Etapa 2 por ser Tier A; ver §14.)
- **Várias contas no aparelho:** o desenho é a faixa **por conta** (`routeId`). A Etapa 2 guarda **um registro por aparelho** (limite conhecido, pendente): num aparelho compartilhado vale a declaração mais recente.

## 8. Estados de erro e UX

| Situação | Mensagem (curta) | Ação |
|---|---|---|
| menor de 13 | "O Vox é para quem tem 13 anos ou mais." | sem avanço |
| sem responsável | "Peça a um responsável com 18 anos ou mais para aprovar sua conta." | mostra pedido, botão copiar |
| resposta com nonce errado/expirada/assinatura inválida | "Esse código de aprovação não vale para este pedido." (sem detalhar o motivo) | refazer |
| responsável também menor | "O responsável precisa ter declarado 18 anos ou mais." | — |
| vínculo vence em ≤14 dias | faixa de aviso | renovar |
| revogado | "Seu responsável encerrou o vínculo. Peça um novo." | volta ao passo de pedido |
| armazenamento recusado | mensagem já existente de "não foi possível salvar" | — |

Textos sem culpa, sem termo jurídico, sem ameaça. Acessibilidade: o seletor de faixa é grupo de rádio rotulado; os estados bloqueados têm texto, não só cor.

## 9. Dados mínimos (privacidade)

Guardados só no aparelho (e no backup cifrado da conta): faixa (`18+`/`13-17`), instante da declaração, e para menor o vínculo (routeIds, validade, nonce, assinatura). **Não** guardados: nascimento, nome civil, documento, contato do responsável. Nada é transmitido ao relay. Apagar a conta/aparelho apaga tudo isso. O responsável guarda a lista (routeId, nome de exibição que a conta do menor já publica, vencimento).

## 10. Compatibilidade com o G1

`vox-age-18-v1` (`{adult:true}`) continua lido como `18+`. O registro novo `vox-age-tier-v2` convive; quem tem só o antigo não é perguntado de novo. Gravar `13-17` não escreve o campo antigo (`adult` nunca fica `true` para menor).

## 11. O que NÃO dá para garantir (e alternativas)

1. **Idade é autodeclarada.** Qualquer pessoa marca 18+ ou apaga o armazenamento e recomeça. Local-first sem cadastro não tem como verificar.
2. **Parentesco não é provado.** O vínculo prova que *outra chave*, cujo aparelho declarou 18+, aprovou. Um amigo adulto, ou o próprio menor com uma segunda conta declarada 18+, vira "responsável". Mitigação parcial: bloquear auto-aval por routeId; não bloqueia duas contas do mesmo aparelho. Não há como detectar.
3. **Revogação não é forçada.** Sem servidor, o aparelho do menor só soube se receber o aviso; o vínculo vale até vencer. Mitigação: validade curta, aviso por DM entre as duas contas.
4. **Limpar dados reinicia.** Mitiga-se com backup, não com garantia.
5. **Quem opera o relay/instância** pode ainda precisar de aferição que o cliente não oferece (§12).

Alternativas, a decidir com o advogado e o mantenedor: (a) manter 18+ na instância oficial e liberar 13+ só em instâncias/comunidades com steward responsável; (b) credencial verificável opcional via parceiro público (ADR-018, selo gov.br 18+) para o **responsável**, elevando a confiança do vínculo sem expor CPF ao Vox; (c) vínculo presencial obrigatório (QR cara a cara) em vez de colar código; (d) separar `13-15` e `16-17` com regras distintas (a Etapa 2 usa uma só faixa `13-17` com a regra mais restritiva).

## 12. Perguntas objetivas para um advogado (sem afirmar conformidade)

**LGPD (Lei 13.709/2018), art. 14 (dados de crianças e adolescentes)**
1. Faixa etária declarada + vínculo assinado (routeIds) são dados pessoais de adolescente? Qual base legal adequada para tratá-los nesse produto?
2. O art. 14 exige "consentimento específico de ao menos um dos pais ou responsável" para qual faixa de idade? O aceite do responsável via assinatura de chave (sem identificar civilmente) satisfaz, ou precisa de identificação e registro do consentimento?
3. Quem é o controlador quando os dados ficam só no aparelho e no backup cifrado do próprio titular? O mantenedor/operador do PWA oficial tem deveres?
4. É preciso informação específica ao responsável (aviso de privacidade) e onde ela deve estar?

**ECA Digital (Lei 15.211/2025) e decreto regulamentador**
5. O Vox é "serviço de provável acesso" por menores? O que muda se o produto se declara 13+?
6. A lei exige vínculo de contas de menores de 16 anos a responsável legal. Autodeclaração + vínculo de chave atende a "mecanismo de aferição de idade" e "supervisão parental"? Há exigência de verificação que o modelo local-first não cumpre?
7. Quais padrões "por padrão" (privacidade máxima, desligar perfilamento, sem recomendação algorítmica) valem aqui e as restrições da §6 bastam?
8. Há obrigação de ferramentas de supervisão parental específicas (tempo de uso, controles) que a §5 deliberadamente não oferece?
9. Obrigações de notificação, relatórios ou representante no país para um software livre sem servidor central? E para o operador pessoa física?

**COPPA (EUA) e outras jurisdições**
10. Havendo usuários nos EUA, o app é "dirigido a crianças" ou de "público geral" com conhecimento real? A idade mínima 13 evita COPPA nesse contexto? Basta bloquear <13 por autodeclaração?
11. Há risco por usuários na UE/Reino Unido (GDPR art. 8, Age Appropriate Design Code) e devemos geoblocar ou apenas declarar o escopo (Brasil)?

**Termos de uso e idade mínima**
12. Que cláusulas precisamos: idade mínima, responsabilidade do responsável, direito de revogação, o que o operador não garante?
13. A cláusula "o responsável responde pelo uso" é válida quando o vínculo não prova parentesco?
14. É válido permitir a um adolescente entre 13 e 17 aceitar o pacto sozinho enquanto o responsável aprova só o vínculo (e não os termos)?

**Conteúdo e moderação**
15. Mesas/comunidades criadas por adultos com conteúdo 18+: quem responde se um menor vinculado for exposto apesar do filtro?
16. O que fazer com denúncia envolvendo menor (motivo `crianca` já existente): obrigação de comunicação a autoridade para o operador?

## 13. Riscos

| Risco | Impacto | Mitigação |
|---|---|---|
| Idade falsa / responsável falso | exposição de menor | restrições da §6 mesmo para vinculado; honestidade na tela; parecer |
| Responsável abusivo | controle sobre o menor | responsável não lê nada; menor pode desvincular |
| Vazamento do pedido/vínculo | associação menor↔responsável | só routeIds; nunca vai ao relay; cifrado no backup |
| Expectativa de "supervisão" | falsa sensação de segurança | texto explícito do que o responsável **não** vê |
| Ligar sem parecer | exposição jurídica do operador | flag desligada por padrão |
| Bypass por limpar dados | menor recomeça como 18+ | não evitável; documentado |

## 14. O que a primeira implementação cobre

Dentro (fora de Tier A): modelo de faixa em `age-gate.js` + migração; módulo `guardian-link.js` (pedido, aprovação, verificação, revogação, expiração) usando `signPayload`/`verifyPayload` **sem alterá-los**; módulo de restrições (`age-restrictions.js`); portões em Pix (`brcode.js`), Feira (`listing.js`) e DM de desconhecido; seletor de faixa e estado "menor sem responsável" no Pacto; testes; docs de produto/segurança/privacidade; CHANGELOG. Tudo atrás de `MINORS_ENABLED = false`.

Fora (documentado como pendente): fluxo visual completo de QR/aprovação do responsável, painel do responsável, inclusão no backup, `iceTransportPolicy: "relay"`, mudanças em `identity/`, `relay/`, `sw.js`, `vtt-sync.js`, `crypto-dm.js` (Tier A, exigem mutação PM-112 e CODEOWNERS).

## 15. Atualização 05/12/2026: fluxo de vínculo e proteções

- O responsável aprova no perfil (painel "Responsável por adolescente"): cola o pedido, marca o **consentimento específico e em destaque** (versão `CONSENT_VERSION`, assinada junto com o vínculo), recebe o código de resposta; vê os vinculados e encerra o vínculo (gera o aviso de revogação). O adolescente cola a resposta na tela de espera; vê no perfil que o responsável **não lê** as mensagens e pode desvincular.
- Validade do vínculo: 90 dias. O pedido vale **5 minutos**, é presencial e de uso único (corrigido em 08/12/2026, ver §17; este item dizia 7 dias).
- Pendente: vínculo só presencial por QR (hoje é código de texto com aviso "só aprove quem conhece pessoalmente"); aviso de desvínculo ao responsável (decisão de produto, risco em violência doméstica); registro de consentimento com o texto completo no aparelho do responsável.

## 16. Proteções por padrão (atualização de 06/12)

- Menor de 18 anos nunca é descobrível (diretório, malha, cartão, nota de perfil) e não vê contagem de curtidas, vinculado ou não.
- Declarar menos de 13 anos recusa a entrada e não grava nada no aparelho (a opção e o aviso já vêm do fluxo do vínculo).
- Contratos em teste: faixa, vínculo e revogação não aparecem no relay nem nos módulos de rede; só módulos revisados importam o portão de idade; não há caixa de recompensa no cliente.

## 17. Endurecimento antes do piloto (dezembro de 2026)

Correções de engenharia feitas com a faixa ainda desligada. Nenhuma delas prova idade ou parentesco (§11 continua valendo).

- **A faixa 13-17 não sobe por declaração.** Conta que já declarou 13-17 não vira 18+ ao aceitar o pacto de novo: `declareTier("18+")` é recusado e nada é gravado, com `MINORS_ENABLED` ligado ou desligado. O vínculo, o pedido aberto e as restrições ficam como estavam. Declarar 13-17 outra vez também não apaga o vínculo. Quem escolheu a faixa errada, ou fez 18 anos, recomeça apagando a conta deste aparelho; a passagem assistida aos 18 anos segue sem desenho (§12).
- **As listas do responsável são de cada conta.** Os adolescentes vinculados e os vínculos emitidos ficam em `vox-guardian-wards-v1:<routeId>` e `vox-guardian-issued-v1:<routeId>` (`client/js/age-guardian-store.js`), não mais numa chave única por aparelho. Outra conta do mesmo aparelho não lê a lista, não a altera e não encerra vínculo alheio; sem conta ativa nada é lido nem gravado. Tirar a conta do aparelho apaga as listas dela. Migração: cada vinculado da lista antiga vai para a conta que assinou o vínculo (dado do próprio item); a lista antiga de emitidos não guardava quem emitiu e é descartada, nunca entregue à conta ativa. O isolamento é lógico, como o das campanhas ([THREAT-MODEL.md](../THREAT-MODEL.md)): quem controla o aparelho lê o armazenamento do navegador.
- **O prazo do vínculo não depende só do relógio do aparelho.** Sem servidor não existe hora confiável; o que o aparelho consegue garantir é um piso. O piso é o maior entre (a) a data de emissão do vínculo, assinada pelo responsável, que o adolescente não consegue forjar, e (b) a última hora que a conta já viu com vínculo (`seenAt`, guardada no registro da conta, no máximo uma vez por minuto, e que nunca anda para trás). Se o relógio estiver mais de 10 minutos atrás do piso, o estado é `relogio_atrasado`: só leitura, com um texto que pede para acertar a data. Um vínculo com emissão no futuro do aparelho é recusado no aceite. Aceitar um vínculo novo refaz a marca a partir da emissão assinada; é a saída de quem ficou com a marca adiantada por um relógio errado.
  - **Limite honesto.** Isso impede esticar o prazo voltando a data depois de usar a Vox. Não impede: manter o relógio do aparelho parado ou atrasado dentro da folga a cada uso (os 90 dias passam a contar só o tempo em que a Vox viu o relógio andar); editar ou apagar o armazenamento do navegador (§11, itens 1 e 4); usar outro aparelho ou perfil de navegador. Um relógio que ficou adiantado por engano deixa a conta só em leitura até a data real alcançar a marca ou o vínculo ser renovado.
  - **O que apertaria mais, e não foi feito:** usar como âncora a hora do cabeçalho `Date` do próprio site, numa busca que o app já faz. Dá uma hora que o adolescente não controla, mas toca módulo de rede e depende de estar online; fica para decisão separada.
  - **Telas:** o texto de `relogio_atrasado` existe na tela do vínculo (`client/js/render/guardian-link.js`). A tela de espera do pacto e o aviso da mesa ainda mostram o texto genérico de "sem responsável" nesse estado.
- **O pedido de vínculo vale 5 minutos, presencial e de uso único.** O §15 dizia 7 dias, que era o prazo do fluxo de código de texto; o código em uso sempre conferiu 5 minutos na assinatura do responsável e no aceite do adolescente (`REQUEST_TTL_MS` e `isRequestFresh` em `client/js/age-gate.js`). A constante de 7 dias de `client/js/age-guardian.js`, que não tinha efeito, foi retirada: há um prazo só. O prazo curto é o lado seguro, porque um pedido que dura dias pode ser repassado por mensagem a um adulto que o adolescente não conhece. "Uso único" quer dizer: o aceite consome o pedido no aparelho do adolescente, e um pedido novo troca o código; o aparelho do responsável não guarda os códigos já aprovados. Os 5 minutos são o padrão provisório; a confirmação é da revisão ECA Digital/LGPD (§12).
