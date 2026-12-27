/** @file Entrada (nome e 18+), importação de nome e foto do Perfil (Google / Meta / GitHub, ADR-032) e pacto. */

import * as render from "../render.js";
import * as share from "../share.js";
import * as localAccount from "../identity/index.js";
import * as oauthProfile from "../oauth-profile.js";
import {
  bindEmailEntryForm,
  clearGenesisResume,
  readGenesisResume,
  restoreFromForm,
  resumeGenesisAfterRender,
} from "./onboarding-email.js";
import * as meshProfile from "../mesh-profile.js";
import * as centralMemory from "../central-memory.js";
import { syncIdentity } from "./screens-network.js";
import { parseRoute } from "./route-parse.js";
import { route as redrawRoute } from "./navigation.js";
import * as ageGate from "../age-gate.js";
import {
  CANTINA_STORAGE_KEY,
  hasPassedCantinaGate,
  shouldShowCantinaGate,
} from "./cantina-gate.js";
import { forgetDraftsInTab } from "./inline-composer-state.js";
import { ensureOnboardingSideEffects, hideSkipForInvite, saveInviterContact, isOAuthClientConfigured, isTypingSomewhere, restoredToast } from "./onboarding-side-effects.js";
import { showHome } from "./screens-home.js";
import * as readFirst from "./read-first.js";
import { startStorageDurability } from "./storage-durability-flow.js";
import { startAccountExitBanner } from "./account-exit-banner.js";
import * as inviteArrival from "../invite-arrival.js";
import { showConnect } from "./screens-people.js";
import { forgetAllMesh } from "../vault/index.js";
import {
  adoptOwnCardName,
  withName,
  setOAuthEnrichError,
  warnIfAccountNotPersisted,
  setOAuthButtonBusy,
  runOAuthEnrichSignIn,
} from "./onboarding-oauth-ui.js";

export { ensureOnboardingSideEffects } from "./onboarding-side-effects.js";
export {
  ACCOUNT_NOT_PERSISTED_WARN,
  setOAuthEnrichError,
  warnIfAccountNotPersisted,
  setOAuthButtonBusy,
  reportOAuthEnrichFailure,
  runOAuthEnrichSignIn,
} from "./onboarding-oauth-ui.js";

/**
 * Esconde os botões de Google e Meta quando o `config/oauth.json` não traz o id do cliente.
 * Antes eles ficavam desativados e uma caixa vermelha de erro aparecia já no primeiro passo
 * do onboarding, antes de a pessoa escolher importar nada. Falta de configuração não é erro
 * de quem usa: o GitHub e o "Pular" continuam à mão.
 * @returns {void}
 */
function applyOAuthProviderAvailability() {
  oauthProfile.loadOAuthConfig().then((cfg) => {
    const ready = {
      "btn-oauth-google": isOAuthClientConfigured(cfg?.googleClientId),
      "btn-oauth-meta": isOAuthClientConfigured(cfg?.facebookAppId),
    };
    for (const [id, ok] of Object.entries(ready)) {
      const btn = document.getElementById(id);
      if (btn) btn.hidden = !ok;
    }
  });
}

/**
 * Sincroniza identidade, cartão da malha e diretório depois do onboarding.
 */
function syncIdentityAndDirectoryAfterOnboarding(restored = false) {
  if (!isPactComplete()) return void (syncAfterEntry = { restored }); // nome digitado, idade ainda não: nada sai do aparelho antes dos 18+
  syncAfterEntry = null;
  void syncIdentity();
  void meshProfile.syncMeshProfileCard();
  // Conta recuperada: o nome e o cartão podem chegar pela rede depois da entrada; redesenha a casca quando chegarem.
  if (restored) void centralMemory.joinOrStartSync().then((r) => (adoptOwnCardName() || r?.hydratedCount > 0 ? redrawWhenEntryDone() : undefined), () => {});
  else void centralMemory.syncWithCentralMemory();
}

/** Sincronização que esperou o fim da entrada (nome e idade); roda quando o pacto é aceito. */
let syncAfterEntry = null;

/** Verdadeiro entre o fim de uma recuperação de conta e o primeiro redesenho da casca (portão 18+ pode vir no meio). */
let restoredAwaitingRedraw = false;

/**
 * Redesenha a rota atual depois de uma recuperação, para a barra e o perfil lerem a conta recuperada sem recarregar.
 * @returns {boolean} `true` se havia recuperação esperando e a rota foi redesenhada.
 */
function redrawIfRestored() {
  if (!restoredAwaitingRedraw) return false;
  restoredAwaitingRedraw = false;
  void redrawRoute();
  return true;
}

/**
 * Redesenho pedido pela sincronização: com o 18+ ainda pendente só deixa o pedido anotado (quem aceita o 18+ redesenha),
 * para não reabrir nem desmarcar o passo; com a entrada completa, redesenha agora.
 * @returns {void}
 */
function redrawWhenEntryDone() {
  if (!isPactComplete() || document.getElementById("oauth-enrich-overlay") || document.getElementById("pact-modal-overlay")) {
    restoredAwaitingRedraw = true;
    return;
  }
  restoredAwaitingRedraw = false;
  if (isTypingSomewhere()) return; // o nome tardio não pode apagar o que a pessoa está escrevendo
  void redrawRoute();
}

/**
 * Conclui a entrada: limpa a retomada, sincroniza e encerra a gênese.
 *
 * @param {HTMLElement} modalContainer Contêiner do modal.
 * @param {Function} onComplete Chamado ao concluir.
 * @param {object} result Resultado da entrada.
 * @param {string} [toastMsg=""] Aviso opcional.
 */
function completeEntryOnboarding(modalContainer, onComplete, result, toastMsg = "") {
  clearGenesisResume();
  oauthProfile.skipOAuthEnrichment();
  if (toastMsg) share.showToast(toastMsg);
  restoredAwaitingRedraw = Boolean(result?.restored);
  syncIdentityAndDirectoryAfterOnboarding(Boolean(result?.restored));
  endGenesis(modalContainer, onComplete, result);
}

/**
 * Liga o botão de entrar com um provedor OAuth.
 *
 * @param {{btnId: string, signInFn: Function, fallbackError: string, labelFn: Function, modalContainer: HTMLElement, onDone: Function}} options Botão, função de login, textos e destino.
 */
function bindOAuthProviderButton({ btnId, signInFn, fallbackError, labelFn, modalContainer, onDone }) {
  document.getElementById(btnId)?.addEventListener("click", async () => {
    const res = await runOAuthEnrichSignIn(document.getElementById(btnId), signInFn, { fallbackError });
    if (res.ok) completeEntryOnboarding(modalContainer, onDone, res, labelFn(res));
  });
}

/**
 * Entra só com nome ou apelido, sem e-mail nem senha.
 *
 * @param {string} rawName Nome digitado.
 * @param {HTMLElement} modalContainer Contêiner do modal.
 * @param {Function} onComplete Chamado ao concluir.
 * @returns {Promise<*>}
 */
async function finishNameOnlyEntry(rawName, modalContainer, onComplete) {
  if (!rawName) return setOAuthEnrichError("Digite um nome ou apelido para continuar.", "oauth-custom-name-input");
  setOAuthEnrichError("");
  try {
    await localAccount.ensureLocalAccount();
    warnIfAccountNotPersisted();
    localAccount.setDisplayName(rawName);
    completeEntryOnboarding(modalContainer, onComplete, { ok: true, customName: rawName }, `Boas-vindas, ${rawName}!`);
  } catch (err) {
    setOAuthEnrichError(err?.message || "Erro ao criar conta.");
  }
}

/**
 * Liga o formulário de nome e e-mail da entrada.
 *
 * @param {HTMLElement} modalContainer Contêiner do modal.
 * @param {Function} onComplete Chamado ao concluir.
 */
function bindCustomNameForm(modalContainer, onComplete) {
  const form = document.getElementById("form-oauth-custom-name");
  if (!form) return;
  const genesisResume = readGenesisResume();
  const entryResume = genesisResume?.step === "entry" ? genesisResume : null;
  bindEmailEntryForm(form, {
    finish: (result, toastMsg) => completeEntryOnboarding(modalContainer, onComplete, result, toastMsg),
    finishNameOnly: (rawName) => void finishNameOnlyEntry(rawName, modalContainer, onComplete),
    entryResume,
  });
}

/**
 * Liga o formulário "Já tenho conta" (senha, palavras, código ou arquivos).
 *
 * @param {HTMLElement} modalContainer Contêiner do modal.
 * @param {Function} onComplete Chamado ao concluir.
 */
function bindSovereignPassphraseForm(modalContainer, onComplete) {
  const form = document.getElementById("form-oauth-restore-passphrase");
  if (!form) return;
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = document.getElementById("btn-oauth-restore-passphrase");
    setOAuthButtonBusy(btn, true);
    setOAuthEnrichError("");
    try {
      await restoreFromForm(modalContainer, (ok) => completeRestoredOnboarding(modalContainer, onComplete, ok));
    } catch (err) {
      setOAuthEnrichError(err?.message || "Erro ao decifrar cofre soberano.");
    } finally {
      setOAuthButtonBusy(btn, false);
    }
  });
}

/** Quando true, o pacto de boas-vindas é a última etapa do próprio onboarding (sem 2º modal). */
let genesisWithPact = false;

/**
 * Fim de um método de entrada: se o pacto ainda não foi aceito e este fluxo é o de primeiro
 * acesso, avança para a etapa "pacto" no mesmo modal; senão fecha e segue o callback.
 */
function endGenesis(modalContainer, onComplete, res) {
  const pactPending = genesisWithPact && !isPactComplete();
  if (pactPending && render.showGenesisStep(modalContainer, "pact")) {
    bindPactActions(modalContainer);
    return;
  }
  render.closeOAuthEnrich(modalContainer);
  if (onComplete) onComplete(res);
  redrawIfRestored();
}

/**
 * Conclui o onboarding depois de restaurar a conta.
 *
 * @param {HTMLElement} modalContainer Contêiner do modal.
 * @param {Function} onComplete Chamado ao concluir.
 * @param {{routeId: string, displayName?: string}} ok Resultado da restauração.
 */
function completeRestoredOnboarding(modalContainer, onComplete, ok) {
  completeEntryOnboarding(
    modalContainer,
    onComplete,
    { ok: true, restored: true, routeId: ok.routeId },
    restoredToast(ok.displayName),
  );
}

/**
 * Abre a entrada (primeiro acesso) ou, com `mode: "import"`, só a importação de nome e foto do Perfil (ADR-032).
 * @param {{ onComplete?: Function, withPact?: boolean, mode?: "entry" | "import" }} [opts]
 */
export function openOAuthEnrichModal({ onComplete, withPact = false, mode = "entry", nameOnly = false } = {}) {
  const modalContainer = document.getElementById("modal-container");
  if (!modalContainer) return;
  genesisWithPact = withPact;

  render.renderOAuthEnrich(modalContainer, { invite: inviteArrival.peekInviteArrival(), mode, requireName: Boolean(parseRoute().joinP2p), nameOnly }); // convite de mesa: nome e idade, sem "pular"
  modalContainer.querySelector(".genesis-panel--steps")?.addEventListener("click", (e) => {
    const go = e.target.closest("[data-genesis-go]");
    if (!go) return;
    setOAuthEnrichError("");
    render.showGenesisStep(modalContainer, go.dataset.genesisGo);
  });
  document.getElementById("btn-genesis-continuar")?.addEventListener("click", () => leaveEntryWithoutAccount(modalContainer));
  applyOAuthProviderAvailability();
  bindCustomNameForm(modalContainer, onComplete);
  bindSovereignPassphraseForm(modalContainer, onComplete);

  document.getElementById("btn-oauth-skip")?.addEventListener("click", () => {
    if (parseRoute().joinP2p) return;
    setOAuthEnrichError("");
    oauthProfile.skipOAuthEnrichment();
    syncIdentityAndDirectoryAfterOnboarding();
    endGenesis(modalContainer, onComplete, { skipped: true });
  });

  bindOAuthProviderButton({ btnId: "btn-oauth-google", signInFn: () => oauthProfile.signInWithGoogle(), fallbackError: "Google indisponível", labelFn: () => "Perfil enriquecido com Google.", modalContainer, onDone: onComplete });
  bindOAuthProviderButton({ btnId: "btn-oauth-meta", signInFn: () => oauthProfile.signInWithMeta(), fallbackError: "Meta indisponível", labelFn: () => "Perfil enriquecido com Meta.", modalContainer, onDone: onComplete });
  bindOAuthProviderButton({ btnId: "btn-oauth-github", signInFn: () => oauthProfile.signInWithGithub(), fallbackError: "GitHub indisponível", labelFn: (res) => `Perfil enriquecido com GitHub (@${res.profile?.handle || ""}).`, modalContainer, onDone: onComplete });

  resumeGenesisAfterRender(modalContainer, {
    onEmailKitFinish: (result, toastMsg) => completeEntryOnboarding(modalContainer, onComplete, result, toastMsg),
    onMeshRestored: async (ok) => completeRestoredOnboarding(modalContainer, onComplete, await withName(ok, "")),
  });
}

/**
 * Avança para pacto ou reabre modal de entrada conforme estado local.
 *
 * @returns {void}
 */
export function checkOAuthEnrichStep() {
  if (document.getElementById("oauth-name-only") && parseRoute().name !== "dungeon") render.closeOAuthEnrich(document.getElementById("modal-container")); // o pedido do nome é do convite
  hideSkipForInvite(Boolean(parseRoute().joinP2p)); // "Pular" só fora do convite de mesa
  if (oauthProfile.hasCompletedOAuthStep()) {
    checkPactModal();
    return;
  }
  if (localStorage.getItem("vox-pact-accepted") === "true") {
    oauthProfile.skipOAuthEnrichment();
    checkPactModal();
    return;
  }
  if (document.getElementById("oauth-enrich-overlay")) return;
  openOAuthEnrichModal({ onComplete: () => checkPactModal(), withPact: true });
}

/**
 * Orquestra portão de entrada, read-first e enriquecimento OAuth na troca de rota.
 *
 * @returns {void}
 */
export function checkCantinaGate() {
  const route = parseRoute();

  if (!shouldShowCantinaGate(route.name)) {
    if (hasPassedCantinaGate()) {
      readFirst.removeReadFirstBanner();
      checkOAuthEnrichStep();
    } else if (readFirst.isReadFirstRoute(route.name)) {
      startReadFirst();
    }
    return;
  }
  openEntry();
}

/** PM-54: leitura liberada, faixa "Entrar na Vox" e portão na primeira ação que escreve. */
function startReadFirst() {
  installEntryGuards();
  readFirst.mountReadFirstBanner(document, openEntry);
}

/**
 * Escrever exige ter passado pela entrada E concluído o pacto com 18+ (ADR-020).
 *
 * @returns {boolean}
 */
export function hasFullEntry() {
  return hasPassedCantinaGate() && isPactComplete() && ageGate.ageRestrictions().canWrite;
}

/**
 * Por que a entrada ainda não libera quem chegou por um convite de mesa: `""` (pode conectar), `"entrada"` (falta nome ou
 * o pacto com a confirmação de idade) ou `"idade"` (entrou, mas a faixa de idade não deixa escrever).
 *
 * @returns {"" | "entrada" | "nome" | "idade"} `"nome"`: entrada completa, mas sem nome escolhido (usou "Pular" antes).
 */
export function entryHold() {
  if (hasFullEntry()) return localAccount.getDisplayName().trim() ? "" : "nome";
  return hasPassedCantinaGate() && isPactComplete() ? "idade" : "entrada";
}

/** Convite de mesa sem nome escolhido: abre só o pedido do nome; salvo o nome, a rota é redesenhada e a mesa conecta. */
export function askInviteName() {
  if (!document.getElementById("oauth-enrich-overlay")) openOAuthEnrichModal({ onComplete: () => void redrawRoute(), nameOnly: true });
}

/** Guardas de escrita desde o boot: valem antes de a 1ª rota rodar e para quem ainda não confirmou 18+. */
export function installEntryGuards() {
  readFirst.installReadFirstGuards({ doc: document, hasEntered: hasFullEntry, openEntry });
}

/** Abre a entrada (nome e 18+) direto, sem a tela de portão que vinha antes. Idempotente: quem já entrou cai no passo que falta (pacto). */
function openEntry() {
  localStorage.setItem(CANTINA_STORAGE_KEY, "true");
  readFirst.removeReadFirstBanner();
  if (isPactComplete() && ageGate.accessState() !== "adulto") return void showGuardianWait();
  checkOAuthEnrichStep();
}

/**
 * Abre a entrada já numa das portas, para quem escolheu na vitrine da Praça (`app/home-vitrine.js`).
 * @param {"entry"|"have"} step Porta: criar conta (`entry`) ou já tenho conta (`have`).
 * @returns {boolean} `false` se a entrada não abriu nesse passo (aparelho em outro ponto do pacto).
 */
export function openEntryAt(step) {
  openEntry();
  return render.showGenesisStep(document.getElementById("modal-container"), step);
}

/**
 * "Continuar sem conta": fecha a entrada sem criar nada e devolve a pessoa à leitura. Desfaz só a marca de que a entrada
 * foi aberta (senão ela reabriria a cada troca de tela); pacto, idade, chaves e contas ficam como estão.
 * Numa tela que exige conta, leva à Praça.
 * @param {HTMLElement} modalContainer Contêiner do modal.
 * @returns {void}
 */
function leaveEntryWithoutAccount(modalContainer) {
  setOAuthEnrichError("");
  if (!isPactComplete()) localStorage.removeItem(CANTINA_STORAGE_KEY);
  restoredAwaitingRedraw = false; // saiu sem aceitar o 18+: o pedido de redesenho não vale para a próxima entrada
  render.closeOAuthEnrich(modalContainer);
  const route = parseRoute();
  if (route.joinP2p) share.showToast("Você não entrou na mesa. O convite continua valendo: abra o link de novo quando quiser entrar."); // o convite não foi usado: o aviso diz como voltar
  if (readFirst.isReadFirstRoute(route.name)) checkCantinaGate();
  else location.hash = "#/";
}

/** Pacto aceito E maioridade confirmada (ADR-020). Quem aceitou antes do aviso de 18+ vê o pacto uma vez mais. */
function isPactComplete() {
  return localStorage.getItem("vox-pact-accepted") === "true" && ageGate.hasDeclaredAge();
}

/** Adolescente sem responsável válido: mostra o pedido de aprovação em vez de abrir a escrita. */
function showGuardianWait() {
  const box = document.getElementById("modal-container");
  if (box) box.innerHTML = render.renderGuardianWaitHtml(ageGate.accessState());
}

/** Grava o pacto e os 18+. Se o navegador recusar gravar (cheio, modo privado), avisa em vez de travar. */
function acceptPact() {
  try {
    if (!ageGate.declareTier(ageGate.selectedTier(document) || ageGate.TIER_ADULT)) return false;
    localStorage.setItem("vox-pact-accepted", "true");
    return true;
  } catch {
    share.showToast("Não foi possível salvar neste navegador. Libere espaço ou saia do modo privado.", "error");
    return false;
  }
}

/**
 * "Apagar conta local": as chaves da conta, o cofre na malha e todo dado pessoal do aparelho (lista em `local-wipe.js`).
 * O localStorage e o sessionStorage saem na hora; a promessa termina quando os bancos IndexedDB também saíram
 * ou o navegador provou que não saem (outra aba segurando): `complete` só é true se tudo foi apagado de fato.
 * @returns {Promise<{ complete: boolean, pending: string[] }>} `pending` lista os bancos que ficaram
 */
export async function wipeLocalDevice() {
  forgetDraftsInTab();
  localAccount.announceDeviceWipe(); // as outras abas saem do app antes de a conta sumir, em vez de regravá-la
  const accountGone = localAccount.wipeLocalAccount();
  forgetAllMesh();
  localAccount.dropAllPersonalStorage();
  await accountGone;
  const pending = await localAccount.dropDatabases();
  return { complete: pending.length === 0, pending };
}

/**
 * Texto do aviso depois de "Apagar conta local", sem prometer o que não aconteceu.
 * @param {{ complete: boolean, pending: string[] }} outcome resultado de `wipeLocalDevice`
 * @returns {{ message: string, kind: "info" | "error" }}
 */
export function describeWipeOutcome(outcome) {
  if (outcome?.complete) return { message: "Chaves deste navegador apagadas.", kind: "info" };
  return {
    message:
      "Apagamos o que deu, mas parte das chaves ainda está neste navegador: outra aba da Vox está usando. " +
      "Feche as outras abas e apague de novo.",
    kind: "error",
  };
}

/** Conta acabou de nascer: pede ao navegador para não apagar e avisa que ela ainda não tem saída (ADR-032). */
function protectNewAccount() {
  if (syncAfterEntry || localAccount.getDisplayName() || localAccount.getProfileEnrichment()?.displayName) {
    syncIdentityAndDirectoryAfterOnboarding(syncAfterEntry?.restored); // o que esperou a idade segue agora (conta recuperada sem nome inclusive), também depois de uma recarga
  }
  void startStorageDurability({ hasAccount: hasFullEntry }).catch(() => {});
  void startAccountExitBanner({ hasAccount: hasFullEntry }).catch(() => {});
}

/**
 * Conclui a aceitação do pacto: fecha o modal e segue para boas-vindas e convite.
 *
 * @param {HTMLElement} modalContainer Contêiner do modal.
 */
async function finishPactAcceptance(modalContainer) {
  const returning = localStorage.getItem("vox-pact-accepted") === "true";
  if (!acceptPact()) return;
  render.closePactModal(modalContainer);
  protectNewAccount();
  if (returning) return void (redrawIfRestored() || redrawCommunity()); // só faltava confirmar os 18+: sem boas-vindas nem convite de novo
  const user = await localAccount.getRouteId().catch(() => "");
  await ensureOnboardingSideEffects(user);
  share.showToast("Bem-vindo à Vox! 🔗🟢");
  if (landOnInviter(user)) return void (restoredAwaitingRedraw = false);
  if (redrawIfRestored()) return;
  const cur = parseRoute();
  if (cur.name === "home") showHome(cur.feed);
  else redrawCommunity();
}

/** Quem entrou a partir de uma comunidade deixa de ser visitante (a capa muda) e quem chegou por um convite de mesa conecta agora. */
function redrawCommunity() {
  if (["community", "dungeon"].includes(parseRoute().name)) void redrawRoute();
}

/** Chegou por convite: quem chamou vira contato e a pessoa cai na tela dele, com o cartão do vínculo. */
function landOnInviter(user) {
  const arrival = saveInviterContact(user);
  if (!arrival) return false;
  if (parseRoute().joinP2p) return false; // o convite de mesa aberto vale primeiro: o contato fica criado e a pessoa segue na mesa
  const target = inviteArrival.inviteArrivalHash(arrival);
  if (location.hash === target) void showConnect(arrival.inviter, arrival.token);
  else location.hash = target;
  return true;
}

/**
 * Abre o modal de pacto quando ainda falta aceite ou confirmação de maioridade.
 *
 * @returns {void}
 */
export function checkPactModal() {
  // Já aberto: não redesenhar a cada troca de rota (desmarcaria a caixa de 18+).
  if (isPactComplete() || document.getElementById("pact-modal-overlay")) return;
  const modalContainer = document.getElementById("modal-container");
  if (!modalContainer) return;

  render.renderPactModal(modalContainer);
  bindPactActions(modalContainer);
}

/** Liga "Entrar na roda" / "Ajustar rede depois" (modal avulso ou etapa final do onboarding). */
function bindPactActions(modalContainer) {
  const accept = document.getElementById("btn-pact-accept");
  if (!accept || accept.dataset.bound === "1") return;
  accept.dataset.bound = "1";
  const settings = document.getElementById("btn-pact-settings");
  const ageBox = ageGate.bindAdultCheck(document, [accept, settings]);
  /**
   * Diz se a pessoa marcou a confirmação de 18 anos ou mais.
   *
   * @returns {boolean}
   */
  const confirmed = () => ageGate.selectedTier(document) !== null || Boolean(ageBox?.checked);
  accept.addEventListener("click", () => {
    if (confirmed()) void finishPactAcceptance(modalContainer);
  });
  settings?.addEventListener("click", () => {
    if (!confirmed() || !acceptPact()) return;
    render.closePactModal(modalContainer);
    protectNewAccount();
    void localAccount.getRouteId().then((u) => { saveInviterContact(u); return ensureOnboardingSideEffects(u); }).catch(() => {});
    if (parseRoute().joinP2p) share.showToast("O convite da mesa continua valendo: use Voltar do navegador para conectar."); // o convite vive no endereço anterior do histórico
    location.hash = "#/settings/network";
  });
}
