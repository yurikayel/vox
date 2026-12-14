/**
 * @file Liga a Mesa à conta ativa: quem é a conta (as campanhas ficam por conta), onde mora a chave privada do Mestre e
 * o descarte da sessão ao trocar de conta. `dungeon/` não importa `identity/`; quem injeta é a camada app, e isto vale
 * para qualquer porta de entrada da Mesa (a tela da Mesa e o link direto `#/ficha/ver`). Só efeitos, uma vez por aba,
 * na avaliação do módulo; carregado pela tela da Mesa e por `import()` na ficha do link.
 *
 * @module app/vtt-account-wiring
 */
import { getDungeonSession } from "../dungeon/dungeon-state.js";
import { setVttAccountResolver, setVttHostKeyVault } from "../dungeon/vtt-store.js";
import { getCachedRouteIdSync, onActiveAccountChange, tableHostKeys } from "../identity/index.js";

onActiveAccountChange(() => getDungeonSession()); // trocar de conta descarta já a sessão da Mesa (e o aviso lido), em qualquer rota
setVttAccountResolver(getCachedRouteIdSync); // a Mesa guarda as campanhas por conta
setVttHostKeyVault(tableHostKeys); // a chave privada do Mestre fica no cofre de chaves da conta, não na linha da campanha
