/**
 * @file Fachada do desenho do Perfil e da carteira (re-exporta módulos focados), usada pelas telas sob demanda do Perfil.
 *
 * Perfis em grade, carteira Arweave e consulta Pix. As telas de compor importam `profile-compose-topic.js` e
 * `profile-compose-wizards.js` direto, e nada daqui passa por `render.js`: tudo isto fica fora do boot (PM-01).
 *
 * @module render/profile
 */
export {
  renderProfileGridNotFound,
} from "./profile-header.js";

export { profileBarTab } from "./profile-header.js";

/* As conquistas estão fora da tela até contarem ajuda feita no celular; o módulo segue no precache e volta por aqui. */
export { renderProfileVoxelsTab } from "./profile-voxels.js";

export {
  normalizeProfileTab,
  renderProfile,
  renderProfileTabContent,
} from "./profile-tabs.js";

export {
  renderPixLookup,
  renderHandleConflict,
  renderWallet,
} from "./profile-wallet.js";
