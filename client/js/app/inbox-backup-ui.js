/** @file Seção "Backup no seu e-mail" em Sua rede e aviso de backup vencido; cada envio sai de um toque. */

import * as backup from "../identity/index.js";
import * as share from "../share.js";
import { escapeHtml } from "../render/util.js";

const LABEL = { semana: "da semana", mes: "do mês", completo: "completo" };
/**
 * Formata um instante como data em pt-BR, ou `nunca`.
 *
 * @param {number} ms Instante em ms (0 ou vazio vira `nunca`).
 * @returns {string}
 */
const fmt = (ms) => (ms ? new Date(ms).toLocaleDateString("pt-BR") : "nunca");

/**
 * Seção "Backup no seu e-mail" das configurações.
 * @returns {string} HTML da seção.
 */
export function renderInboxBackupSection() {
  const s = backup.getInboxBackupSettings();
  const intro = `<p class="desc">Envia backups cifrados para seu próprio e-mail (sem servidor). Restaure em Perfil → Restaurar Backup.</p>`;
  const body = s.ready
    ? `<label><input type="checkbox" id="inbox-backup-weekly" ${s.weekly ? "checked" : ""} /> Semanal: o que mudou na semana</label>
      <label><input type="checkbox" id="inbox-backup-monthly" ${s.monthly ? "checked" : ""} /> Mensal: o mês inteiro, repetido por segurança</label>
      <p class="meta">Último semanal: ${escapeHtml(fmt(s.lastWeekly))} · último mensal: ${escapeHtml(fmt(s.lastMonthly))}</p>
      <button type="button" class="agora-btn agora-btn--secondary" data-inbox-send="completo">Enviar backup completo agora</button>`
    : `<label for="inbox-backup-pass" class="field-label">Senha Soberana</label>
      <input type="password" id="inbox-backup-pass" class="form-control" autocomplete="current-password" placeholder="Senha Soberana (12 ou mais caracteres)" />
      <button type="button" class="agora-btn agora-btn--primary" id="btn-inbox-backup-enable">Ligar backups</button>`;
  return `<div class="card inbox-backup-settings" style="margin-top:1.25rem;"><h3>Backup no seu e-mail</h3>${intro}${body}</div>`;
}

/**
 * Entrega o arquivo de backup: compartilha pelo sistema quando possível, senão baixa.
 *
 * @param {{name: string, text: string}} options Nome e conteúdo do arquivo.
 * @returns {Promise<"email"|"arquivo">} Como saiu: compartilhado (envio confirmado) ou só baixado.
 */
async function sendFile({ name, text }) {
  const file = new File([text], name, { type: "text/plain" });
  if (navigator.canShare?.({ files: [file] })) {
    await navigator.share({ files: [file], title: "Backup da Vox", text: "Guarde este e-mail. Só a sua Senha Soberana abre o arquivo." });
    return "email";
  }
  share.downloadBlob(file, name);
  return "arquivo";
}

/**
 * Envia um backup já montado antes do toque (o compartilhar só aceita a chamada logo depois do gesto).
 * @param {"semana"|"mes"|"completo"} period Período.
 * @param {{name: string, text: string, to: number}} built Arquivo de `buildInboxBackup`.
 * @returns {Promise<boolean>} True se saiu.
 */
export async function sendInboxBackup(period, built) {
  try {
    const via = await sendFile(built);
    backup.markInboxBackupSent(period, built.to, via);
    share.showToast(via === "email"
      ? `Backup ${LABEL[period]} pronto. Confira se chegou no seu e-mail.`
      : `Backup ${LABEL[period]} baixado. Mande o arquivo para o seu e-mail ou guarde fora deste aparelho.`);
    return true;
  } catch (err) {
    if (err?.name !== "AbortError") share.showToast(`Backup não saiu: ${err.message}`, "error");
    return false;
  }
}

/**
 * Liga os eventos da seção depois que ela foi desenhada.
 * @param {() => void} rerender Redesenha a tela.
 */
export function bindInboxBackupSection(rerender) {
  document.getElementById("btn-inbox-backup-enable")?.addEventListener("click", async () => {
    try {
      await backup.enableInboxBackup(document.getElementById("inbox-backup-pass")?.value);
      share.showToast("Backups ligados. Mande o primeiro, completo, agora.");
      rerender();
    } catch (err) {
      share.showToast(err.message, "error");
    }
  });
  for (const [id, key] of [["inbox-backup-weekly", "weekly"], ["inbox-backup-monthly", "monthly"]]) {
    document.getElementById(id)?.addEventListener("change", (e) => backup.setInboxBackupCadence({ [key]: e.target.checked }));
  }
  const btn = document.querySelector("[data-inbox-send]");
  if (!btn) return;
  btn.disabled = true;
  void backup.buildInboxBackup("completo").then(
    (built) => {
      btn.disabled = false;
      btn.addEventListener("click", () => void sendInboxBackup("completo", built));
    },
    (err) => share.showToast(`Backup não ficou pronto: ${err?.message || "erro ao montar"}`, "error"),
  );
}

/** Mostra, ao abrir o app, o aviso do backup vencido (o mensal antes do semanal), já montado, um por toque. */
export async function showDueInboxBackup() {
  const period = backup.dueInboxBackups()[0];
  if (!period || document.querySelector(".inbox-backup-due")) return;
  const built = await backup.buildInboxBackup(period).catch((err) => {
    share.showToast(`Seu backup ${LABEL[period]} não ficou pronto: ${err?.message || "erro ao montar"}`, "error");
    return null;
  });
  if (!built || document.querySelector(".inbox-backup-due")) return;
  const bar = document.createElement("div");
  bar.className = "card inbox-backup-due";
  bar.setAttribute("role", "status");
  bar.innerHTML = `<p>Seu backup ${LABEL[period]} está pronto. Mande para o seu e-mail.</p>
    <button type="button" class="agora-btn agora-btn--primary" data-act="send">Enviar para meu e-mail</button>
    <button type="button" class="agora-btn agora-btn--secondary" data-act="later">Depois</button>`;
  bar.addEventListener("click", async (e) => {
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (!act) return;
    bar.remove();
    if (act === "send" && (await sendInboxBackup(period, built))) void showDueInboxBackup();
  });
  document.body.appendChild(bar);
}
