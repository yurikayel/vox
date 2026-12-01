/**
 * @file Liga a conta local ao dono das DMs: registra em `dm-owner.js` qual é a conta ativa e quais contas o aparelho tem. Quem
 * guarda e lê DM (módulos de base) não pode importar a conta (camadas, ciclo), então pergunta a `dm-owner.js`. Este módulo é
 * carregado pela porta da conta (`identity/index.js`); quem usa `local-account.js` direto, sem a porta, e precisa das DMs por
 * conta (testes), o importa.
 * @module identity/dm-owner-source
 */

import { registerDmOwnerSource } from "../dm-owner.js";
import { getCachedRouteIdSync, listVaultAccountsSync } from "./local-account.js";

registerDmOwnerSource({ activeId: getCachedRouteIdSync, accountIds: () => listVaultAccountsSync().map((a) => a.routeId) });
