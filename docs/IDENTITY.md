# Identidade e criptografia

> **Status:** canônico · **Owner:** mantenedor / revisor · **Revisado:** 2026-11-17

Uma história única em fases — evita misturar promessas do README com o que o PWA Fase 1 entrega.

> **Estado atual (nov/2026):** identidade local `vx_*` (ECDSA P-256) criada no aparelho no onboarding; **por enquanto nada deve ser salvo usando Arweave** (todo conteúdo novo é assinado pela chave `vx_*` e replicado na rede de seguidores, ficando a carteira Arweave restrita a eventuais recursos futuros específicos); recuperação por cofre cifrado (ver *Cofre e recuperação* abaixo). As fases abaixo são o histórico de como isso chegou aqui.

## Fase 1 (histórico): leitura anônima

- Nenhuma chave gerada no app.
- Endereços exibidos são `owner.address` das transações Arweave (identificador público on-chain).
- Stub reservado em `client/js/app.js` para autoria na Fase 2.

## Fase 2 (histórica / reservada para recursos específicos no Arweave): autoria com Wallet Arweave JWK

> **Nota (13/11/2026):** pela diretriz vigente, **por enquanto nada deve ser salvo usando Arweave** — a autoria ativa do dia a dia usa a identidade local P-256 (`vx_*`) na rede de seguidores. Esta seção documenta o suporte JWK/RSA reservado para leitura e eventuais recursos específicos futuros no Arweave.

**Canônico quando houver transação no Arweave (tópico, resposta, comunidade, mod-action, cartório):**

- **Autoria on-chain canônica:** Wallet Arweave (formato RSA/JWK nativo do ecossistema), gerenciada localmente em `localStorage` via `wallet.js` e assinada diretamente pelo cliente.
- O endereço Arweave público (`owner.address`) identifica o autor de tópicos, respostas e comunidades.
- **Chave Ed25519 auxiliar:** Fica reservada como tag opcional (`Author-Key`) para Fase 2.1 — o upload de transações não é bloqueado por incompatibilidade Ed25519 vs RSA da carteira.
- Payload: corpo da transação (JSON UTF-8) + tags `App-Name: vox-brasil`; assinatura prova autoria criptográfica permanente.

**Passkeys (WebAuthn)** — fase posterior ou opcional:

- Uso previsto: **login conveniente** e proteção da chave privada no dispositivo (Secure Enclave / TPM), não substituir Ed25519 on-chain sem mapeamento explícito.
- Modelo híbrido possível: Passkey desbloqueia keystore local que contém Ed25519 exportável apenas com gesto do usuário.

Ordem recomendada de entrega:

1. Ed25519 puro no browser (devs e early adopters).
2. UX Passkey para não expor seed.
3. Perfil com chave pública anunciada em tag `Author-Key` (proposta Fase 2).

## Fase 4 (entregue): DMs E2E efêmeras fora do permaweb

- **Princípio:** "Seus dados são seus" significa também o direito soberano de **não** ter conversas privadas eternizadas em um ledger imutável.
- **Proibição estrita on-chain:** **Não** existe `Type: dm` gravado no Arweave. Conversas privadas nunca são enviadas ao permaweb.
- **Chaves de DM:** Par assimétrico **ECDH P-256** gerado via WebCrypto (`crypto.subtle`) e mantido exclusivamente no navegador/aparelho do usuário (`crypto-dm.js`), desacoplado da carteira RSA/JWK Arweave de autoria pública.
- **Identidade pública de DM:** Apenas a chave pública `Dm-Pub` (formato JWK) pode ser anunciada no perfil através de uma transação `Type: profile-key` com a tag `Dm-Pub`. Trata-se unicamente da chave pública de cifra, sem qualquer conteúdo de mensagem.
- **Criptografia por envelope:** Para cada mensagem, o remetente gera um par de chaves ECDH efêmero e deriva uma chave AES-GCM-256 com autenticação do cabeçalho como dados associados (AAD) do AES-GCM. O destinatário abre com sua chave privada local.
- **Envelope v2 assinado (autoria da DM):** todo envio novo é v2. O cabeçalho (`v`, `kem`, `sigAlg`, `id`, `ts`, `to`) entra no AAD do AES-GCM. Dentro do texto cifrado vão o texto, o `from`, a chave pública ECDSA P-256 da conta e a assinatura (a mesma chave e o mesmo ECDSA/SHA-256 dos posts) sobre cabeçalho, `from`, hash do texto e chave efêmera. O relay não vê o remetente (`from` em claro fica vazio). O receptor só confia no `from` depois de verificar: a rota `from` tem de derivar da chave anexada (`vx_` + SHA-256, a mesma regra de `verifyPayload`) e a assinatura tem de bater; falha descarta o envelope e não grava nada. Como a assinatura cobre o `to`, reenviar a outra conta não valida. `kem` e `sigAlg` são o ponto de troca para um esquema híbrido pós-quântico; valor desconhecido é recusado. Sem `from` o envelope é anônimo (caixas temporárias de guardiões e da malha, backup para si).
- **Envelope v1 antigo:** abre como "não verificada" (marca na bolha) e o texto vira mensagem no fio. Parte de guardião, cópia do cofre da malha e aviso de contato valem também em v1, porque cada um traz assinatura própria no conteúdo (autor e destinatário), conferida pelo fluxo que o recebe; o `id` aplicado é anotado e o reenvio não repete o efeito. Reação e confirmação de leitura sem prova são descartadas. Denúncia, papel, caso e qualquer outro conteúdo que mexe em estado não são aplicados, e o envelope **fica retido na caixa do relay** (não é apagado em silêncio): até 72 h depois de visto pela primeira vez e no máximo 32 ao mesmo tempo (`holdDmEnvelope`, `client/js/dm-envelope-ledger.js`), com um aviso para a pessoa pedir o reenvio de um app atualizado. A cópia do relay só é apagada depois que o aparelho tratou o envelope (`client/js/app/screens-dm-inbox.js`). Janela de 30 dias (`DM_V1_WINDOW_MS`) contada de `DM_V2_RELEASE_MS` (`client/js/dm-envelope-v2.js`, referência 06/12/2026); o limite é `DM_UNVERIFIED_ACCEPT_UNTIL_MS` e depois dele o v1 é descartado. Quem corta o release atualiza `DM_V2_RELEASE_MS` no PR de corte; se o release atrasar sem essa atualização, a janela real encolhe (e acaba antes de 30 dias de uso). O v1 é guardado sob (remetente declarado, id), então não ocupa o id de uma mensagem v2. **Cliente antigo:** um app sem a v2 que receba um envelope v2 lança "Envelope DM inválido" e perde a mensagem; por isso o relay (que passa a aceitar `v` 2) sobe antes do app. Limitação: remetente identificado por endereço de carteira (que não deriva da chave de assinatura) não consegue enviar DM v2; o envio falha em vez de sair sem prova.
- **Transporte efêmero:**
  - *Online:* Entrega direta via WebRTC DataChannel dedicado (`vox-dm-v0`) ponto-a-ponta.
  - *Offline:* Envelope cifrado entregue ao inbox efêmero do relay comunitário (`/inbox/:toAddress`) com **TTL de 72 horas** e expiração automática, podendo ser apagado pelo destinatário imediatamente após a leitura.
  - *Armazenamento histórico:* Estritamente local em IndexedDB (`cache-node.js`, store `dm-threads`), sem sincronização com nuvens corporativas.
  - *Cada DM tem uma conta dona* (`owner`, o `vx_…` da conta ativa quando a mensagem foi guardada). Com mais de uma conta no aparelho, a lista, a conversa e o backup leem só as da conta ativa; o "lido até" (`vox-dm-read-ts-v1:<conta>`) e a mensagem de boas-vindas também são de cada conta. O `from` e o `to` não bastam para saber de quem é a DM: com carteira conectada eles valem o endereço dela, que é do aparelho. O id da mensagem continua único no aparelho todo (`getAllDmMessagesOnDevice`, só para conferir repetição).
  - *DMs antigas, sem dono:* com uma só conta no aparelho, são dela. Com várias, vão para a conta que a mensagem cita (`from` ou `to`) quando é uma só; as demais ficam guardadas e ocultas para todas as contas (`owner: "?"`), sem apagar, em vez de mostrar a conversa de uma pessoa a outra.

## Fase 5 (entregue): Handles amigáveis e resolução de nomes (@handle)

- **Identidade social ≠ Identidade legal:** O `@handle` é um alias mnemônico comunitário dentro do protocolo `vox-brasil`, registrado via transação `Type: handle` com a tag `Handle: <slug>`. Ele não confere propriedade marcaria no Registro.br nem substitui o nome civil do titular.
- **Resolução sem autoridade central:**
  - O cliente resolve o endereço Arweave mais recente associado ao slug.
  - Se múltiplas contas reivindicarem o mesmo slug, o PWA sinaliza **ambiguidade/conflito** e apresenta ambos os perfis, sem que nenhum mantenedor tenha poder de veto ou confisco.
- **ArNS (Fase 5.1):** A resolução de nomes ArNS (.ar) é documentada como evolução futura, evitando custos de leilão e dependências externas no cliente essencial.

## Cofre e recuperação (ADR-014)

- **Cofre multi-identidade** (`vox-accounts-vault-v1`): alternância entre contas locais no mesmo aparelho.
- **Export `.voxid`:** credenciais em envelope cifrado com senha (PBKDF2 + AES-GCM-256).
- **Recuperação por cofre (v2, PM-90):** o cliente cifra a identidade com a **Senha Soberana** (`#/backup`): PBKDF2-SHA256 com 600 mil iterações, sal aleatório por cofre e AES-GCM-256. A memória central (`/memory/vault/`) guarda só o envelope cifrado. **Login com Google ou Meta não abre o cofre:** só enriquece o perfil. Cofres v1 são revogados na abertura do app. Detalhes: [ADR-025](./adr/025-cofre-v2-so-a-senha-abre.md), que substitui o [ADR-014](./adr/014-zero-knowledge-vault-recuperacao-soberana.md).
  - **Limite:** quem opera o servidor de memória pode tentar adivinhar a senha, pagando 600 mil iterações por tentativa. Use uma frase de 4 ou mais palavras.
- **Sync entre aparelhos:** rota `#/sync?b=…` por link ou QR Code. O link leva só o cofre cifrado; a Senha Soberana (12+ caracteres) é digitada no outro aparelho (PM-92).
- **Servidor da memória central:** só muda por escolha da pessoa. Link, par ou servidor apenas sugerem, e o app pergunta mostrando o domínio (PM-91).
- **Backup no seu e-mail (2026-11-12):** semanal e mensal, ligados em **Sua rede** (`#/settings`) com a Senha Soberana uma única vez. O app prepara um arquivo `.txt` cifrado e a pessoa o manda para o próprio e-mail pelo compartilhar do sistema (ou baixa, onde o navegador não compartilha arquivo). Não há servidor: o Vox não guarda nem conhece o endereço, e e-mail não é chave nem login. Detalhes abaixo.
- **Dados sociais por conta** (`client/js/social.js`; a agenda, em `contacts.js`, e os avisos de "quem adicionou você", em `contact-notify.js`, usam as mesmas funções): contatos, avisos, curtidas, salvos, estrelas, acompanhados, fixados, apresentação, GitHub, curtidas em comentários e contagem de compartilhamentos ficam em `<chave>:<routeId>`. Só `readAccountData` e `writeAccountData` tocam essas chaves. O aviso fica com a conta a que foi endereçado.
  - *O que já existia sem conta* (chave sem sufixo) é da primeira conta ativa. `claimUnownedData()` roda ao abrir o app e a cada troca de conta, e grava uma vez em `vox-unowned-data-owner-v1` a dona e as outras contas que já estavam no aparelho. Nada é copiado: a dona lê a chave antiga até a primeira gravação criar a dela, e a chave antiga não muda mais. Antes de um dia apagar as chaves antigas, é preciso copiar para a dona o que ela ainda não regravou.
  - *Contas bloqueadas* (`moderation.js`): a lista era do aparelho e passou a ser de cada conta. Como não se sabe qual conta bloqueou, `readBlocked` dá uma cópia da lista antiga a toda conta que já existe e só então apaga a antiga; conta criada depois começa vazia. Se a chave antiga reaparece (aba ainda na versão anterior), o conteúdo se junta à conta que estava ativa (`<chave>:contas` guarda a última ativa vista e as contas que existiam). Numa mensagem vale a lista da conta destinatária. Silenciados e quarentena seguem do aparelho.
  - *Sem conta ativa:* lê e grava na chave antiga, que passa à primeira conta criada. Se ela já tem dona, usa `<chave>:sem-conta`, que não passa a conta nenhuma.
  - *Remover uma conta pelo Perfil* apaga as chaves dela (`dropAccountData`); a pergunta diz o que sai junto. Se ela era a dona dos dados antigos, eles passam a outra conta que já existia quando foram entregues (a ativa, de preferência), juntos com os dela; nunca a uma criada depois. Sem nenhuma, a chave antiga fica guardada sem que conta alguma a leia; só "Apagar conta local" a apaga.
  - *Voltar a uma conta depois de usar a Vox sem nome:* os dados da conta sem nome só se juntam aos da conta que entrou se ela for provisória, isto é, se nasceu neste aparelho e não tem sinal de dona. Sinais de dona: nome, login vinculado ou Pix; saída registrada (`markAccountExit`); chave travada pela Senha Soberana; post ou conversa no aparelho; outra conta na lista deste aparelho, mesmo que seja a que está voltando; ou aparelho em que já se entrou ou trocou de conta (toda volta e toda troca gravam `vox-discoverable-mesh-v1`; criar conta não grava). Ninguém é obrigado a dizer o nome ao voltar, então a falta dele não prova nada.
  - *Na dúvida, nada se junta:* os dados ficam na conta sem nome, a tela avisa e a dona os reencontra ao voltar a ela. Um dado que não veio se recupera; um que foi para outra pessoa, não.
  - Toda volta (senha, palavras, `.voxid`, backups do e-mail, guardiões, `#/sync` e cópia recebida da rede) passa por `restoreKeepingData` (`email-kit.js`). O login social não passa: só junta se o cofre tirar a provisória da lista (`cleanupSupersededIdentity`). Quando ele a tira, as chaves dela saem depois da junção; se ela continua na lista, fica com a cópia dela. Trocar de conta pelo Perfil não junta nada. Apresentação e GitHub não se juntam: vale o da conta que entrou, e o da provisória fica guardado.
- **Rascunho do post** (`client/js/app/inline-composer-state.js`): o texto em escrita fica em `vox-post-drafts-v1:<routeId>`, sempre da conta que abriu o compositor, mesmo que a ativa mude antes de gravar. Trocar de conta tira o texto da tela; remover a conta apaga os rascunhos dela. Não se junta ao de outra conta, nem na volta de quem usava a Vox sem nome. Sem conta, nada é gravado. Apagar os dados do aparelho esquece, no começo, o texto que cada aba ainda ia gravar, e nada se grava para uma conta que já saiu dele.
- **Wipe local:** `wipeLocalAccount()` em `client/js/identity/local-account.js` apaga as chaves da conta; "Apagar conta local" (`wipeLocalDevice()` em `client/js/app/onboarding.js`) vai além e apaga todo dado pessoal do aparelho: toda chave `vox*` de localStorage e sessionStorage fora da lista de preferências neutras e caches (`local-wipe.js`) e os bancos IndexedDB `vox-cache-db`, `vox-keystore` e `vox-store-db`. Ameaça T29 em [THREAT-MODEL](./THREAT-MODEL.md).

### Backup no seu e-mail (`client/js/inbox-backup.js`, `client/js/app/inbox-backup-ui.js`)

- **Ligar:** a Senha cifra num só envelope do cofre v2 (600 mil iterações) as chaves da conta (com a de DM) e a metade secreta de um par ECDH P-256 de backup. Como todo backup com senha, isso trava as chaves do aparelho (PM-93), e por isso a Senha dos backups não muda depois: com as chaves travadas, só ela as exporta.
- **Cada arquivo** (`type: "vox-inbox-backup"`) leva esse envelope e o conteúdo do período cifrado para a metade pública do par (mesmo envelope das DMs, `crypto-dm.seal`). Enviar não pede a Senha; abrir pede.
- **Conteúdo:** perfil (nome, enriquecimento, Pix), contatos inteiros, texto das DMs da conta que faz o backup (não as de outra conta do aparelho; ao restaurar, elas ficam na conta restaurada) e os próprios posts assinados do período, contando a última mudança: post editado no período entra com a versão atual, e post apagado entra como lápide. Mídia não vai: fotos de DM ficam de fora e a mídia dos posts segue pela referência do Arweave.
- **Quando:** o semanal vence 7 dias depois do último envio e leva o que mudou desde ele; o mensal vence no primeiro uso de um mês novo e leva o mês inteiro, repetindo de propósito as semanas. Ao abrir o app, o backup vencido é montado antes e só então o aviso aparece: o compartilhar do sistema só aceita a chamada logo depois do toque, e montar um histórico longo passaria desse tempo. Um envio por toque. "Enviar backup completo agora" leva tudo desde o começo. Cada um pode ser desligado em Sua rede.
- **Voltar:** Perfil → Restaurar Backup aceita vários arquivos de uma vez; são aplicados do mais antigo ao mais novo, com a Senha pedida uma vez. Os backups seguem ligados no aparelho novo.
- **Limites:** sem servidor, o lembrete só aparece quando o app é aberto. O envio conta como feito quando a pessoa escolhe o app de e-mail; se ela descartar o rascunho, aquela semana fica só no mensal, que a repete de propósito. Quem entra no seu e-mail pode tentar adivinhar a Senha fora do app (600 mil iterações por tentativa): use uma frase de 4 ou mais palavras. Revisão externa de cripto antes de divulgar ao público (LAN-18).

## Boas práticas

- **Objetivo** (cumprido para identidade e DM depois do backup, ver PM-93): chaves privadas nunca saem do aparelho em claro, e relays opcionais só recebem texto cifrado (cofre, DMs). Fora do aparelho, isso vale desde o cofre v2 (PM-90). Dentro dele, desde o SW v7.63 as chaves ficam cifradas por uma chave do aparelho não exportável e só abrem na hora de assinar, abrir DM ou exportar backup. Desde o SW v7.64, depois do backup com a Senha Soberana, identidade e DM viram chaves não exportáveis e a única cópia exportável é a cifrada pela senha ([ADR-026](./adr/026-chaves-em-repouso-trava-depois-do-backup.md)).
- Backup: frase ou export cifrado — responsabilidade do usuário.
- Rotação: nova chave + transação de “sucessor” no perfil (Fase 2).

## Referências no repositório

- Tags e tipos: [README.md](../README.md), [ARCHITECTURE.md](../ARCHITECTURE.md)
- Posicionamento soberano vs infra global: [POSITIONING.md](./product/POSITIONING.md)
