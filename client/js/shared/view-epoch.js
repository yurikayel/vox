/**
 * @file Qual desenho vale numa tela que pode ter mais de uma operação em voo na MESMA rota. O escopo da rota
 * (`getRouteScope`/`routeLeft`) só diz que a pessoa saiu da rota; ele não separa duas operações dentro dela, como duas abas
 * do perfil clicadas em sequência (a mais lenta terminava por último e desenhava por cima da mais nova).
 * @module shared/view-epoch
 */

/**
 * Cria um contador de época. Cada `next()` abre uma operação nova, que passa a ser a única que vale, e devolve a função
 * `isCurrent()` dela: `true` enquanto nenhuma outra operação começou depois. Depois de cada `await` que precede um desenho, a
 * tela confere `isCurrent()` e desiste se for `false`.
 *
 * @returns {{ next: () => (() => boolean) }} Contador; `next()` devolve o verificador da operação que acabou de começar.
 */
export function createViewEpoch() {
  let current = 0;
  return {
    next() {
      current += 1;
      const mine = current;
      return () => mine === current;
    },
  };
}
