# Modelo e criptografia

> **Status:** canônico · **Owner:** mantenedor · **Revisado:** 2026-12-06

[← Raiz](../../README.md) · [← Segurança e legal](./README.md)

- **Identidade:** chave ECDSA P-256 (WebCrypto) criada no aparelho, guardada num cofre aberto pela senha.
- **Assinaturas:** posts e votos são assinados; isso prova quem escreveu, não que a pessoa é "uma só".
- **DMs:** cifradas de ponta a ponta com chave efêmera (ECDH) e AES-GCM-256.
- **Rede:** o que circula pode ser replicado por quem segue; publicar é ato seu.
- **Idade:** autodeclaração e vínculo de chave não provam idade nem parentesco, e o app não coleta data de nascimento, documento nem selfie.
- **Sem alcance comprado nem ranking opaco.**

Fontes: [IDENTITY.md](../IDENTITY.md) · [THREAT-MODEL.md](../THREAT-MODEL.md) · [SECURITY.md](../../SECURITY.md) (como reportar uma falha, sem abrir issue pública).
