/**
 * @file Telas do vínculo com responsável (13-17) e do acolhimento "Preciso de ajuda". HTML puro, sem rede.
 * Texto honesto: autodeclaração e vínculo de chave não provam idade nem parentesco; o responsável não lê DM.
 */
import { OFFICIAL_CHANNELS_PT } from "../report.js";

const DAY_MS = 24 * 3600 * 1000;
const TOUCH = "guardian-touch";

/**
 * Escapa texto para HTML.
 * @param {string} text Texto bruto.
 * @returns {string}
 */
function esc(text) {
  return String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/**
 * Botão de ação do fluxo (alvo de toque de 44 px, alcançável por teclado).
 * @param {string} action Valor de `data-guardian-action`.
 * @param {string} label Texto do botão.
 * @param {string} [extra=""] Classes extras.
 * @returns {string}
 */
function actionButton(action, label, extra = "") {
  return `<button type="button" class="btn ${TOUCH} ${extra}" data-guardian-action="${action}">${esc(label)}</button>`;
}

/**
 * Lista de canais oficiais de ajuda (links já usados na denúncia).
 * @returns {string}
 */
function channelsHtml() {
  const items = OFFICIAL_CHANNELS_PT.map((c) => `<li><a class="${TOUCH}" href="${c.href}" rel="noopener noreferrer">${esc(c.label)}</a></li>`);
  items.push(`<li><a class="${TOUCH}" href="tel:188">CVV 188 — apoio emocional, 24 horas, gratuito</a></li>`);
  items.push(`<li><a class="${TOUCH}" href="tel:192">192 — SAMU, em emergência de saúde</a></li>`);
  return `<ul class="guardian-channels">${items.join("")}</ul>`;
}

/**
 * Aviso ao adolescente: como denunciar, como desvincular, o que fazer se um adulto pedir algo estranho.
 * @returns {string}
 */
export function renderTeenNoticeHtml() {
  return `
    <section class="guardian-notice" aria-labelledby="guardian-notice-title">
      <h2 id="guardian-notice-title">Antes de vincular um responsável</h2>
      <ul>
        <li>Você informou sua faixa de idade, e isso não prova idade. O vínculo mostra só que um adulto com chave própria concordou em se responsabilizar: a Vox não confere idade nem parentesco.</li>
        <li>Seu responsável não lê suas mensagens (DM) nem entra nas suas mesas por causa do vínculo.</li>
        <li><strong>Como denunciar:</strong> use Denunciar em qualquer post, mensagem ou mesa. Casos graves vão direto aos canais oficiais abaixo.</li>
        <li><strong>Como desvincular:</strong> a qualquer momento, em "Sair do vínculo". Acontece na hora, só neste aparelho, e ninguém é avisado.</li>
        <li>Se um adulto pedir segredo, fotos, dinheiro ou um encontro, pare, não responda e fale com um canal abaixo ou com alguém de confiança.</li>
      </ul>
      ${channelsHtml()}
      <p><a class="${TOUCH}" href="#/ajuda-urgente">Preciso de ajuda</a></p>
    </section>`;
}

/**
 * Painel do vínculo na tela do adolescente, por estado do acesso.
 * @param {{state: string, now: number, link?: {expiresAt: number}|null, expiry?: {daysLeft: number, level: string}|null}} p Estado, instante, vínculo e aviso de validade.
 * @returns {string}
 */
export function renderMinorLinkHtml({ state, now, link = null, expiry = null }) {
  const linked = state === "vinculado";
  const days = linked ? Math.max(0, Math.ceil((Number(link?.expiresAt) - now) / DAY_MS)) : 0;
  const status = linked ? `<p>Responsável vinculado: vence em ${days} dias.</p>` : `<p>${esc(MINOR_STATUS[state] || MINOR_STATUS.sem_responsavel)}</p>`;
  const warn = expiry ? `<p role="status" class="guardian-expiry guardian-expiry--${expiry.level}">O vínculo vence em ${expiry.daysLeft} dias. Renove presencialmente com seu responsável.</p>` : "";
  const buttons = actionButton("request", linked ? "Renovar vínculo" : "Pedir vínculo", "btn-primary") + (linked ? actionButton("leave", "Sair do vínculo", "btn-outline") : "");
  return `<section class="guardian-minor" aria-labelledby="guardian-minor-title"><h2 id="guardian-minor-title">Responsável vinculado</h2>${status}${warn}<div class="guardian-actions">${buttons}<a class="btn btn-outline ${TOUCH}" href="#/ajuda-urgente">Preciso de ajuda</a></div><div id="guardian-flow-area" aria-live="polite"></div></section>`;
}

const MINOR_STATUS = Object.freeze({
  sem_responsavel: "Sem responsável: você pode ler, mas não escrever. O vínculo é só presencial, com um adulto que esteja com você agora.",
  pendente: "Pedido aberto (vale 5 minutos). Mostre o código ao seu responsável, pessoalmente.",
  expirado: "O vínculo venceu. Você pode ler. Peça um novo, pessoalmente.",
  revogado: "O vínculo foi encerrado. Você pode ler, pedir um novo ou escolher outro responsável.",
  bloqueado: "Não há faixa válida neste aparelho. Escolha sua idade no pacto.",
});

/**
 * Passo do responsável: o que o vínculo é e não é, e a confirmação presencial.
 * @param {{minorShortId: string}} p Id curto do adolescente que pediu.
 * @returns {string}
 */
export function renderGuardianApproveHtml({ minorShortId }) {
  return `
    <section class="guardian-approve" aria-labelledby="guardian-approve-title">
      <h2 id="guardian-approve-title">Aprovar vínculo de ${esc(minorShortId)}</h2>
      <ul>
        <li>Você concorda em se responsabilizar por esta conta. A Vox não confere idade nem parentesco.</li>
        <li>Você não lê as mensagens nem entra nas mesas da pessoa por causa do vínculo.</li>
        <li>O vínculo vale 90 dias e a renovação é presencial. Você pode encerrar quando quiser, e o encerramento só vale no aparelho dela quando o aviso chegar.</li>
        <li>O adolescente pode encerrar a qualquer momento sem aviso a você; a data de validade não prova que o vínculo continua.</li>
      </ul>
      <label class="${TOUCH}"><input type="checkbox" id="guardian-consent"> Estou com esta pessoa agora e sou responsável legal por ela.</label>
      ${actionButton("approve", "Aprovar vínculo", "btn-primary")}
      <div id="guardian-flow-area" aria-live="polite"></div>
    </section>`;
}

/**
 * Página estática "Preciso de ajuda": canais oficiais, sem coleta, sem rede e com "Sair rápido".
 * @returns {string}
 */
export function renderHelpPageHtml() {
  return `
    <section class="guardian-help" aria-labelledby="guardian-help-title">
      <h1 id="guardian-help-title">Preciso de ajuda</h1>
      <p>Se você não se sente seguro em casa ou em algum lugar, a ajuda está aqui. Ninguém é avisado de que você abriu esta página, e ela não guarda registro de visita.</p>
      ${channelsHtml()}
      ${actionButton("quick-exit", "Sair rápido", "btn-primary")}
    </section>`;
}
