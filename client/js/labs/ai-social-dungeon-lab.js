/**
 * @file Ponto de entrada de laboratório para o AI Social Dungeon (`#/labs/dungeon` e `#/dungeon`).
 * Delega a renderização e interatividade para as 4 telas segregadas em `client/js/dungeon/`.
 * @module labs/ai-social-dungeon-lab
 */
import { renderDungeonView, wireDungeonView } from "../dungeon/dungeon-controller.js";
export { setVttAccountResolver, setVttHostKeyVault } from "../dungeon/vtt-store.js";
import { getDungeonSession } from "../dungeon/dungeon-state.js";
import { leaveDungeonArea as releaseDungeonBitmaps } from "../dungeon/dungeon-scene-actions.js";
import { pauseHostSync } from "../dungeon/vtt-host-wire.js";
export { getDungeonSession };

/**
 * Sair do subVersus (a rota nova é de fora da área): fecha os bitmaps decodificados do mapa e dos retratos e, na aba
 * anfitriã, fecha a sincronia com o aviso de saída (`HOST_AWAY`); a volta religa a mesma sala. A aba de jogador segue
 * na mesa: o que ela fizer sem o Mestre fica guardado até ele voltar.
 * @returns {void}
 */
export function leaveDungeonArea() {
  releaseDungeonBitmaps();
  pauseHostSync(getDungeonSession());
}

/**
 * Renderiza a tela inicial do Acampamento AI Social Dungeon (`renderDungeonLab` preservado p/ compatibilidade).
 *
 * @param {object} [opts={}] Opções opcionais (`screen`, `tableId`, `charId`, `state`).
 * @returns {string} HTML completo da tela isolada `.dungeon-sanctum`.
 */
export function renderDungeonLab(opts = {}) {
  return renderDungeonView(opts);
}

/**
 * Conecta eventos de interação da UI do AI Social Dungeon no elemento contêiner.
 *
 * @param {HTMLElement} rootEl Nó DOM onde o HTML foi inserido.
 * @param {object} [opts={}] Parâmetros da sub-tela montada.
 * @returns {(() => void)|undefined} Desmonta a tela (chamar ao sair da rota); `undefined` se nada foi montado.
 */
export function wireDungeonLab(rootEl, opts = {}) {
  return wireDungeonView(rootEl, opts);
}
