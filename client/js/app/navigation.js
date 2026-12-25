/**
 * @file Desvio do `route()` para quebrar ciclos de import entre telas e o roteador.
 */
/** @type {() => Promise<void>} */
let _route = async () => {};
/**
 * Registra a implementação real do roteamento (chamada uma vez em `route.js`).
 *
 * @param {() => Promise<void>} fn Função que aplica hash → tela.
 * @returns {void}
 */
export function setRoute(fn) {
  _route = fn;
}
/** @type {(draw: () => unknown, fields: string) => boolean} */
let _hold = () => false;
/**
 * Registra quem guarda um redesenho enquanto a pessoa digita (`init-network-sync.js`).
 *
 * @param {(draw: () => unknown, fields: string) => boolean} fn Devolve `true` se guardou `draw` para depois.
 * @returns {void}
 */
export function setRedrawHold(fn) {
  _hold = fn;
}
/**
 * Pede para guardar o redesenho da tela atual, se o foco está num dos campos.
 *
 * @param {() => unknown} draw Redesenho.
 * @param {string} fields Seletor dos campos que ele não pode interromper.
 * @returns {boolean} `true` se ficou para depois: não desenhe agora.
 */
export function holdRedraw(draw, fields) {
  return _hold(draw, fields);
}
/**
 * Redesenha a rota atual pelo roteamento registrado por {@link setRoute}. Com um post em digitação, fica para depois; trocar de
 * endereço não passa por aqui.
 *
 * @returns {Promise<void>}
 */
export async function route() {
  if (!holdRedraw(_route, "#form-inline-topic")) await _route();
}

/** Escopo da rota atual; mora aqui (e não em `route.js`) para as telas lerem sem importar o roteador. */
let _routeScope = null;
/**
 * Registra o escopo da rota que acabou de começar (chamada por `routeImpl` em `route.js`).
 *
 * @param {{ signal: AbortSignal }|null} scope Escopo da rota, ou `null` para limpar.
 * @returns {void}
 */
export function setRouteScope(scope) {
  _routeScope = scope;
}
/**
 * Escopo da rota **atual** no momento da chamada. Em telas async, capture antes do primeiro `await` e confira
 * `scope.signal.aborted` antes de desenhar: abortado quer dizer que a pessoa já foi para outra rota.
 *
 * @returns {{ signal: AbortSignal }|null}
 */
export function getRouteScope() {
  return _routeScope;
}

/**
 * Diz se a pessoa já saiu da rota a que esse escopo pertence (o escopo foi descartado quando a rota seguinte começou).
 * Tela async confere antes de desenhar depois de um `await`; sem escopo (fora do roteador) nunca é "saiu".
 *
 * @param {{ signal?: AbortSignal }|null|undefined} scope Escopo capturado por `getRouteScope()` antes do 1º `await`.
 * @returns {boolean}
 */
export function routeLeft(scope) {
  return Boolean(scope?.signal?.aborted);
}

/**
 * Áreas de tela montadas: várias rotas que dividem um recurso caro (uma conexão, um contexto gráfico) formam uma área,
 * e o que ela abriu só fecha quando a pessoa vai para uma rota de fora. Nome da área → funções de desmontagem.
 * @type {Map<string, Set<() => void>>}
 */
const _areas = new Map();
/** Áreas reivindicadas pela rota em curso (o conjunto devolvido por {@link beginAreaMount}). */
let _claimed = null;

/**
 * Registra o que fechar quando a pessoa sair da área e reivindica a área para a rota em curso: trocar entre rotas da
 * mesma área não desmonta nada. Registrar a mesma função de novo não a duplica.
 *
 * @param {string} area Nome da área (ex.: `"subversus"`).
 * @param {() => void} unmount Fecha o que a área abriu.
 * @returns {void}
 */
export function onAreaUnmount(area, unmount) {
  if (!_areas.has(area)) _areas.set(area, new Set());
  _areas.get(area).add(unmount);
  _claimed?.add(area);
}

/**
 * Começa a montagem de uma rota (chamada por `routeImpl` antes da tela): nenhuma área reivindicada ainda.
 *
 * @returns {Set<string>} Reivindicações desta rota; passe a {@link settleAreaMount} no fim.
 */
export function beginAreaMount() {
  _claimed = new Set();
  return _claimed;
}

/** Roda cada desmontagem da área; uma que falha não impede as outras. */
function runUnmounts(fns) {
  for (const fn of fns) {
    try { fn(); } catch { /* recurso já fechado */ }
  }
}

/**
 * Termina a montagem da rota: desmonta as áreas que ela não reivindicou. Rota que já foi substituída por outra mais
 * nova não desmonta nada (quem decide é a mais nova).
 *
 * @param {Set<string>} claim Reivindicações devolvidas por {@link beginAreaMount}.
 * @returns {string[]} Nomes das áreas desmontadas.
 */
export function settleAreaMount(claim) {
  if (!claim || claim !== _claimed) return [];
  _claimed = null;
  const left = [..._areas.keys()].filter((area) => !claim.has(area));
  for (const area of left) {
    const fns = _areas.get(area);
    _areas.delete(area);
    runUnmounts(fns);
  }
  return left;
}
