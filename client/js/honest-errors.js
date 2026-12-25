/**
 * @file Erros honestos (LAN-21): textos claros por tipo de falha de envio ou sinalização.
 *
 * Classifica erros de upload e sinalização e expõe mensagens que dizem o que falhou e o que fazer.
 */

const MESSAGES = Object.freeze({
  quota:
    "A cota grátis de publicação permanente desta carteira acabou. Você pode publicar só entre aparelhos (a publicação some em alguns dias) ou pedir a quem cuida da comunidade para compartilhar créditos.",
  payment:
    "O serviço de publicação permanente pediu pagamento. Seu post não foi enviado; tente de novo mais tarde ou publique só entre aparelhos.",
  rateLimit: "Muitas tentativas seguidas. Espere um minuto e tente de novo.",
  offline: "Sem conexão com a internet. Seu conteúdo não foi enviado; tente quando a conexão voltar.",
  timeout: "O serviço demorou demais para responder. Nada foi publicado; tente de novo.",
  gatewaysDown:
    "O arquivo permanente não respondeu agora. Mostrando só o que está guardado neste aparelho ou veio de outros aparelhos.",
  signalingDown:
    "Não conseguimos falar com outros aparelhos agora. Você continua lendo e escrevendo; a troca volta sozinha quando a conexão voltar.",
  signalingBack: "A conexão com outros aparelhos voltou.",
  dmNoRelay:
    "Sem caminho para entregar agora: a mensagem fica na caixa de saída deste aparelho. Com a Vox aberta, ele tenta de novo sozinho por até 7 dias; ela chega quando você e a outra pessoa estiverem conectadas ao mesmo tempo.",
});

/** Erros crus do navegador que o usuário comum não entende → texto claro. */
const RAW_ERROR_RULES = [
  [/dynamically imported module|importing a module script/i, "Esta parte precisa de conexão na primeira vez. Confira a internet e tente de novo; se repetir, recarregue a página."],
  [/failed to fetch|networkerror|load failed|network request failed/i, "offline"],
  [/quotaexceeded|storage.*(full|quota)/i, "Sem espaço neste aparelho. Libere espaço (apague arquivos ou mídias antigas) e tente de novo."],
  [/notallowederror|permission denied|permissão negada/i, "O navegador não deu permissão. Libere o acesso nas configurações do site e tente de novo."],
  [/syntaxerror|unexpected token|operationerror|rangeerror|invalidstateerror|dataerror|datacloneerror/i, "Não foi possível concluir isso agora. Tente de novo; se repetir, recarregue a página."],
  [/\[object object\]|\bundefined\b|\bis not a function\b|cannot read prop/i, "Algo deu errado por aqui. Tente de novo; se repetir, recarregue a página."],
];

/**
 * Troca mensagens técnicas cruas (ex.: "Failed to fetch") por texto claro, mantendo o prefixo.
 * Mensagens já escritas para pessoas passam sem mudança.
 * @param {string} message Texto do aviso, possivelmente `Prefixo: erro cru`.
 * @returns {string}
 */
export function friendlyErrorText(message) {
  const text = String(message ?? "");
  const rule = RAW_ERROR_RULES.find(([re]) => re.test(text));
  if (!rule) return text;
  const clear = MESSAGES[rule[1]] || rule[1];
  const prefix = text.match(/^(Erro[^:]*):/);
  return prefix ? `${prefix[1]}: ${clear}` : clear;
}

/**
 * Mensagem em português para um estado de erro conhecido.
 * @param {string} kind Chave do estado (`quota`, `offline`, `signalingDown`, etc.).
 * @returns {string}
 */
export function honestMessage(kind) {
  return MESSAGES[kind] || "";
}

const STATUS_KINDS = Object.freeze({ 402: "payment", 429: "rateLimit", 410: "quota" });

const MESSAGE_RULES = [
  [/insufficient|saldo|balance|quota|cota|free.?tier/i, "quota"],
  [/timed? ?out|timeout/i, "timeout"],
];

/**
 * Extrai o código HTTP do erro ou da mensagem.
 * @param {object} err Erro
 * @param {string} msg Mensagem
 * @returns {number} Código HTTP, ou 0.
 */
function statusOf(err, msg) {
  return Number(err?.status) || Number((msg.match(/HTTP (\d{3})/) || [])[1]) || 0;
}

/**
 * Classifica um erro de envio (fetch, HTTP, Turbo, L1) num estado conhecido.
 * @param {unknown} err Erro original ou mensagem.
 * @returns {string} Chave do estado ou string vazia se desconhecido.
 */
export function classifyUploadError(err) {
  const msg = String(err?.message || err || "");
  const byStatus = STATUS_KINDS[statusOf(err, msg)];
  if (byStatus) return byStatus;
  if (err?.name === "TimeoutError") return "timeout";
  const rule = MESSAGE_RULES.find(([re]) => re.test(msg));
  if (rule) return rule[1];
  if (err?.name === "TypeError" && /fetch|network/i.test(msg)) return "offline";
  return "";
}

/**
 * Substitui o erro por um `Error` com texto honesto quando a causa é conhecida.
 * @param {unknown} err Erro original.
 * @param {string} [fallbackPrefix=""] Prefixo se o erro não for classificável.
 * @returns {Error}
 */
export function toHonestError(err, fallbackPrefix = "") {
  const kind = classifyUploadError(err);
  if (!kind) return err instanceof Error ? err : new Error(`${fallbackPrefix}${String(err)}`);
  const e = new Error(honestMessage(kind));
  e.kind = kind;
  e.cause = err;
  return e;
}

/**
 * LAN-21 — a sinalização só está "caída" quando o WebSocket já desistiu dos nós da lista
 * e nenhum relay Nostr está aberto nem abrindo. Enquanto um dos dois caminhos funciona, não há aviso.
 */
/**
 * Indica sinalização caída: WebSocket desistiu e não há relay Nostr ativo nem pendente.
 * @param {object} [options={}] Estado atual dos canais.
 * @param {boolean} [options.wsOpen=false] WebSocket aberto.
 * @param {boolean} [options.wsGaveUp=false] WebSocket esgotou tentativas de reconexão.
 * @param {number} [options.nostrOpen=0] Relays Nostr conectados.
 * @param {number} [options.nostrPending=0] Relays Nostr em abertura.
 * @returns {boolean}
 */
export function isSignalingDown({ wsOpen = false, wsGaveUp = false, nostrOpen = 0, nostrPending = 0 } = {}) {
  return !wsOpen && wsGaveUp && nostrOpen <= 0 && nostrPending <= 0;
}

/** Atraso em ms antes de declarar sinalização caída (evita aviso piscando). @type {number} */
export const SIGNALING_DOWN_GRACE_MS = 5000;

const SIGNALING_IDLE = Object.freeze({ wsOpen: false, wsGaveUp: false, nostrOpen: 0, nostrPending: 0 });

/** Bandeira que só sobe depois de `graceMs` (se `check()` ainda valer) e desce na hora. */
function createGraceFlag(graceMs, onChange) {
  let value = false;
  let timer = null;
  /**
   * Cancela o aviso agendado.
   */
  function cancel() {
    clearTimeout(timer);
    timer = null;
  }
  /**
   * Muda o valor da bandeira e avisa quem acompanha.
   * @param {boolean} next Novo valor
   */
  function settle(next) {
    if (next === value) return;
    value = next;
    onChange(next);
  }
  /**
   * Agenda a subida da bandeira se a condição continuar valendo.
   * @param {Function} check Confere se a condição persiste
   */
  function raiseLater(check) {
    if (value || timer) return;
    timer = setTimeout(() => {
      timer = null;
      if (check()) settle(true);
    }, graceMs);
    timer?.unref?.();
  }
  return {
    get: () => value,
    raiseLater,
    lower: () => (cancel(), settle(false)),
    reset: () => (cancel(), (value = false)),
  };
}

/**
 * Estado da sinalização com carência: só avisa "caída" se a queda durar `graceMs`
 * (o reconecta do WebSocket e a abertura dos relays Nostr não fazem o aviso piscar).
 * `onChange(down)` dispara só nas viradas; `reset()` volta ao início sem disparar.
 */
/**
 * Monitora sinalização com carência: só avisa após `graceMs` de queda contínua.
 * @param {object} [options={}]
 * @param {number} [options.graceMs=SIGNALING_DOWN_GRACE_MS] Carência em ms.
 * @param {(down: boolean) => void} [options.onChange] Chamado nas viradas de estado.
 * @returns {{ update: (patch?: object) => void, reset: () => void, isDown: () => boolean }}
 */
export function createSignalingHealth({ graceMs = SIGNALING_DOWN_GRACE_MS, onChange = () => {} } = {}) {
  const state = { ...SIGNALING_IDLE };
  const flag = createGraceFlag(graceMs, onChange);
  /**
   * Atualiza o estado do sinalizador e sobe ou desce a bandeira.
   * @param {object} [patch={}] Campos novos
   */
  function update(patch = {}) {
    Object.assign(state, patch);
    if (isSignalingDown(state)) flag.raiseLater(() => isSignalingDown(state));
    else flag.lower();
  }
  /**
   * Volta o sinalizador ao estado ocioso.
   */
  function reset() {
    Object.assign(state, SIGNALING_IDLE);
    flag.reset();
  }
  return { update, reset, isDown: flag.get };
}

const TOAST_LIVE_REGION_STYLE =
  "position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0";

/** Id da região `aria-live="polite"` para toasts informativos. @type {string} */
export const TOAST_STATUS_REGION_ID = "vox-toast-status";

/** Id da região assertiva (`role="alert"`) para toasts de erro. @type {string} */
export const TOAST_ALERT_REGION_ID = "vox-toast-alert";

/**
 * Erros vão para região assertiva; demais tipos usam `polite`.
 * @param {string} [type] Tipo do toast (`info`, `warning`, `error`, …).
 * @returns {boolean}
 */
export function isToastTypeAssertive(type) {
  return type === "error";
}

/**
 * HTML das regiões vivas estáveis de toast (injetadas no shell; texto atualizado por `showToast` em `share.js`).
 * @returns {string}
 */
export function renderToastLiveRegionsHtml() {
  const hidden = `style="${TOAST_LIVE_REGION_STYLE}" aria-atomic="true"`;
  return `<div id="${TOAST_STATUS_REGION_ID}" role="status" aria-live="polite" ${hidden}></div><div id="${TOAST_ALERT_REGION_ID}" role="alert" ${hidden}></div>`;
}

/**
 * Devolve a região viva do toast (a do shell ou criada sob demanda antes do shell montar).
 * @param {Document} doc Documento alvo.
 * @param {string} [type] Tipo do toast.
 * @returns {HTMLElement}
 */
export function resolveToastLiveRegion(doc, type) {
  const isError = isToastTypeAssertive(type);
  const id = isError ? TOAST_ALERT_REGION_ID : TOAST_STATUS_REGION_ID;
  const found = doc.getElementById?.(id);
  if (found) return found;
  const region = doc.createElement("div");
  region.id = id;
  region.setAttribute("role", isError ? "alert" : "status");
  if (!isError) region.setAttribute("aria-live", "polite");
  region.setAttribute("aria-atomic", "true");
  region.style.cssText = TOAST_LIVE_REGION_STYLE;
  doc.body.appendChild(region);
  return region;
}
